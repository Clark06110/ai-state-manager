import { execFileSync } from 'node:child_process';
import { fromPromise } from 'xstate';

export type RemoteProvider = 'github' | 'gitlab';

export function detectProvider(url: string): RemoteProvider | null {
  if (/github\.com/i.test(url)) return 'github';
  if (/gitlab/i.test(url)) return 'gitlab';
  return null;
}

function extractUrl(stdout: string): string {
  const match = stdout.match(/https?:\/\/\S+/);
  return match ? match[0] : stdout.trim();
}

export interface RemoteIssueInput {
  id: string;
  title: string;
  content: string;
}

export interface CreatedRemoteIssue {
  id: string;
  title: string;
  url: string;
}

export interface CreateRemoteIssuesInput {
  remoteUrl: string;
  projectName: string;
  baseBranch: string;
  /** Already created and pushed by the caller (see gitActor.createBranchActor/pushBranchActor) — issues link back to it, but this actor never creates branches itself. */
  prdBranch: string;
  issues: RemoteIssueInput[];
  gitlabToken?: string;
}

export interface CreateRemoteIssuesResult {
  issues: CreatedRemoteIssue[];
  parentIssueUrl: string;
}

// ── GitLab via glab CLI ───────────────────────────────────────────────────────

function glabApi(
  endpoint: string,
  method: string,
  fields: Record<string, string>,
  env: NodeJS.ProcessEnv
): Record<string, unknown> {
  const args = [
    'api', endpoint,
    '--method', method,
    ...Object.entries(fields).flatMap(([k, v]) => ['-f', `${k}=${v}`]),
  ];
  const stdout = execFileSync('glab', args, { encoding: 'utf8', env });
  return JSON.parse(stdout) as Record<string, unknown>;
}

async function createGitLabIssues(input: CreateRemoteIssuesInput): Promise<CreateRemoteIssuesResult> {
  const normalized = input.remoteUrl.replace(/\.git$/, '');
  const url = new URL(normalized);
  const repoPath = url.pathname.replace(/^\//, '');
  const encodedPath = encodeURIComponent(repoPath);

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_SSL_NO_VERIFY: '1',
    GITLAB_HOST: url.host,
    ...(input.gitlabToken ? { GITLAB_TOKEN: input.gitlabToken } : {}),
  };

  // ── 1. Parent issue ───────────────────────────────────────────────────────
  const subList = input.issues.map(i => `- [ ] [${i.id}] ${i.title}`).join('\n');
  const parentRaw = glabApi(`projects/${encodedPath}/issues`, 'POST', {
    title: input.projectName,
    description: `## Sub-issues\n\n${subList}\n\nBranch: \`${input.prdBranch}\``,
    labels: 'feature',
  }, env);
  const parentIid = parentRaw.iid as number;
  const parentId  = parentRaw.id  as number;
  const parentIssueUrl = parentRaw.web_url as string;

  // ── 2. Sub-issues ─────────────────────────────────────────────────────────
  const created: CreatedRemoteIssue[] = [];
  for (const issue of input.issues) {
    const title = `[${issue.id}] ${issue.title}`;
    const description = `Part of #${parentIid}\n\n${issue.content}`;
    let raw: Record<string, unknown>;
    try {
      raw = glabApi(`projects/${encodedPath}/issues`, 'POST', {
        title,
        description,
        parent_id: String(parentId),
        labels: 'sub-task',
      }, env);
    } catch {
      raw = glabApi(`projects/${encodedPath}/issues`, 'POST', {
        title,
        description,
        labels: 'sub-task',
      }, env);
    }
    created.push({ id: issue.id, title: issue.title, url: raw.web_url as string });
  }

  return { issues: created, parentIssueUrl };
}

// ── GitHub helper ─────────────────────────────────────────────────────────────

async function createGitHubIssues(input: CreateRemoteIssuesInput): Promise<CreateRemoteIssuesResult> {
  const repoArg = input.remoteUrl.replace(/\.git$/, '');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...(input.gitlabToken ? { GH_TOKEN: input.gitlabToken } : {}),
  };

  const created: CreatedRemoteIssue[] = [];
  for (const issue of input.issues) {
    const stdout = execFileSync('gh', [
      'issue', 'create',
      '--repo', repoArg,
      '--title', `[${issue.id}] ${issue.title}`,
      '--body', `${issue.content}\n\nBranch: \`${input.prdBranch}\``,
    ], { encoding: 'utf8', env });
    created.push({ id: issue.id, title: issue.title, url: extractUrl(stdout) });
  }

  return { issues: created, parentIssueUrl: '' };
}

// ── Actor ─────────────────────────────────────────────────────────────────────

export const createRemoteIssuesActor = fromPromise<CreateRemoteIssuesResult, CreateRemoteIssuesInput>(
  async ({ input }) => {
    const provider = detectProvider(input.remoteUrl);
    if (!provider) {
      throw new Error(
        `Unsupported remote host: "${input.remoteUrl}". Only github.com and GitLab are supported.`
      );
    }
    return provider === 'gitlab'
      ? createGitLabIssues(input)
      : createGitHubIssues(input);
  }
);
