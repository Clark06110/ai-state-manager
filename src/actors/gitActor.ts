import { execSync } from 'node:child_process';
import { fromPromise } from 'xstate';

export interface CreateBranchInput {
  branchName: string;
  cwd: string;
  baseBranch: string;
  remote?: string;
}

export interface CommitAndPushInput {
  message: string;
  cwd: string;
  remote?: string;
}

export interface MergeIntoBranchInput {
  sourceBranch: string;
  targetBranch: string;
  cwd: string;
  remote?: string;
}

export interface GetDiffInput {
  cwd: string;
}

export interface PushBranchInput {
  branchName: string;
  cwd: string;
  remote?: string;
}

function run(cmd: string, cwd: string): string {
  return execSync(cmd, { cwd, stdio: 'pipe', encoding: 'utf8' });
}

export const createBranchActor = fromPromise<void, CreateBranchInput>(async ({ input }) => {
  const { branchName, cwd, baseBranch, remote = 'origin' } = input;
  // Fetch so remote-only branches (e.g. feature branch created by decompose) are reachable.
  try { run(`git fetch ${remote}`, cwd); } catch { /* offline fallback */ }
  run(`git checkout ${baseBranch}`, cwd);
  run(`git checkout -b ${branchName}`, cwd);
});

/**
 * Merges sourceBranch into targetBranch with a no-ff merge commit, pushes targetBranch,
 * then deletes the local sourceBranch. Called after each issue is committed+pushed.
 */
export const mergeIntoBranchActor = fromPromise<void, MergeIntoBranchInput>(async ({ input }) => {
  const { sourceBranch, targetBranch, cwd, remote = 'origin' } = input;
  run(`git fetch ${remote}`, cwd);
  run(`git checkout ${targetBranch}`, cwd);
  run(`git merge ${sourceBranch} --no-ff -m ${JSON.stringify(`Merge ${sourceBranch} into ${targetBranch}`)}`, cwd);
  run(`git push ${remote} ${targetBranch}`, cwd);
  run(`git branch -d ${sourceBranch}`, cwd);
});

/** Publishes a freshly created local branch to the remote (required before opening a GitLab MR from it). */
export const pushBranchActor = fromPromise<void, PushBranchInput>(async ({ input }) => {
  const { branchName, cwd, remote = 'origin' } = input;
  run(`git push -u ${remote} ${branchName}`, cwd);
});

export const commitAndPushActor = fromPromise<void, CommitAndPushInput>(async ({ input }) => {
  const { message, cwd, remote = 'origin' } = input;
  const branch = run('git rev-parse --abbrev-ref HEAD', cwd).trim();
  run('git add .', cwd);
  run(`git commit -m ${JSON.stringify(message)}`, cwd);
  run(`git push ${remote} ${branch}`, cwd);
});

export const getDiffActor = fromPromise<string, GetDiffInput>(async ({ input }) => {
  try { run('git add -N .', input.cwd); } catch { /* no new files to mark */ }
  return run('git diff HEAD', input.cwd);
});
