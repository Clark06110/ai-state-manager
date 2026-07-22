import { execFileSync, execSync } from 'node:child_process';
import { fromPromise } from 'xstate';

export interface CreateMergeRequestInput {
  cwd: string;
  sourceBranch: string;
  targetBranch: string;
  title: string;
  description?: string;
  gitlabToken?: string;
}

export interface CreateMergeRequestResult {
  mrIid: number;
  mrUrl: string;
}

export interface MergeRequestStatusInput {
  cwd: string;
  mrIid: number;
  gitlabToken?: string;
}

export interface MergeRequestStatusResult {
  state: string;
  merged: boolean;
}

export interface CreateAndMergeInput extends CreateMergeRequestInput {
  pollIntervalMs?: number;
  timeoutMs?: number;
}

export interface CreateAndMergeResult {
  mrIid: number;
  mrUrl: string;
}

function glabEnv(gitlabToken?: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GIT_SSL_NO_VERIFY: '1',
    ...(gitlabToken ? { GITLAB_TOKEN: gitlabToken } : {}),
  };
}

// Runs from `cwd` (an existing git checkout) so glab auto-detects host/project from `git remote`.
async function createMergeRequest(input: CreateMergeRequestInput): Promise<CreateMergeRequestResult> {
  const args = [
    'mr', 'create',
    '-s', input.sourceBranch,
    '-b', input.targetBranch,
    '-t', input.title,
    '-d', input.description ?? '',
    '--remove-source-branch',
    '-y',
  ];
  const stdout = execFileSync('glab', args, { cwd: input.cwd, encoding: 'utf8', env: glabEnv(input.gitlabToken) });
  const match = stdout.match(/https?:\/\/\S+\/merge_requests\/(\d+)/);
  if (!match) throw new Error(`Could not parse MR iid from glab output:\n${stdout}`);
  return { mrIid: Number(match[1]), mrUrl: match[0] };
}

async function getMergeRequestStatus(input: MergeRequestStatusInput): Promise<MergeRequestStatusResult> {
  const stdout = execFileSync('glab', ['mr', 'view', String(input.mrIid), '--output', 'json'], {
    cwd: input.cwd,
    encoding: 'utf8',
    env: glabEnv(input.gitlabToken),
  });
  const parsed = JSON.parse(stdout) as { state: string; merged_at?: string | null };
  return { state: parsed.state, merged: parsed.state === 'merged' || Boolean(parsed.merged_at) };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Static check (no network call): does `cwd`'s `origin` remote look like GitLab, and is a
 * token available? No preflight reachability/auth validation — if either turns out to be
 * wrong, the actual `glab mr create`/`merge` call surfaces that error when it happens,
 * rather than a separate retry loop up front.
 */
export const detectGitlabRemoteActor = fromPromise<boolean, { cwd: string }>(
  async ({ input }) => {
    try {
      const remoteUrl = execSync('git remote get-url origin', { cwd: input.cwd, encoding: 'utf8' }).trim();
      const looksLikeGitlab = /gitlab/i.test(remoteUrl) && !/github\.com/i.test(remoteUrl);
      return looksLikeGitlab && Boolean(process.env.GITLAB_TOKEN);
    } catch {
      return false;
    }
  }
);

export const createMergeRequestActor = fromPromise<CreateMergeRequestResult, CreateMergeRequestInput>(
  ({ input }) => createMergeRequest(input)
);

export const mergeRequestStatusActor = fromPromise<MergeRequestStatusResult, MergeRequestStatusInput>(
  ({ input }) => getMergeRequestStatus(input)
);

/**
 * Opens a Merge Request and requests merge via `glab mr merge --auto-merge` (merges
 * immediately, or "when pipeline succeeds" if a pipeline is running — verify this flag
 * against the pinned glab 1.107.0's `--help` before relying on it in production), then
 * polls until GitLab reports it merged. Throws on timeout so the caller can hand control
 * back to a human (e.g. a stuck or long-running CI pipeline).
 */
export const createAndMergeMergeRequestActor = fromPromise<CreateAndMergeResult, CreateAndMergeInput>(
  async ({ input }) => {
    const { mrIid, mrUrl } = await createMergeRequest(input);
    execFileSync('glab', ['mr', 'merge', String(mrIid), '--auto-merge', '--yes'], {
      cwd: input.cwd,
      encoding: 'utf8',
      env: glabEnv(input.gitlabToken),
    });

    const timeoutMs = input.timeoutMs ?? 15 * 60_000;
    const pollIntervalMs = input.pollIntervalMs ?? 10_000;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const status = await getMergeRequestStatus({ cwd: input.cwd, mrIid, gitlabToken: input.gitlabToken });
      if (status.merged) return { mrIid, mrUrl };
      await sleep(pollIntervalMs);
    }
    throw new Error(`MR !${mrIid} (${mrUrl}) did not merge within ${timeoutMs}ms — check GitLab, the pipeline may still be running.`);
  }
);
