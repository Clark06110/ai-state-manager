import https from 'node:https';
import http from 'node:http';
import { createInterface } from 'node:readline/promises';
import { fromPromise } from 'xstate';
import { output } from '../cli/output.js';

// Bypasses corporate TLS interception for outbound checks (same issue as glab/Node env).
const TLS_AGENT = new https.Agent({ rejectUnauthorized: false });

interface ApiResult {
  status: number;
  ok: boolean;
  errorMsg: string;
}

function gitlabGet(url: string, token?: string): Promise<ApiResult> {
  return new Promise((resolve) => {
    const isHttps = url.startsWith('https:');
    const mod = isHttps ? https : http;
    const options: https.RequestOptions = {
      headers: token ? { 'PRIVATE-TOKEN': token } : {},
      ...(isHttps ? { agent: TLS_AGENT } : {}),
    };
    const req = mod.get(url, options, (res) => {
      res.resume();
      const status = res.statusCode ?? 0;
      resolve({ status, ok: status > 0 && status < 400, errorMsg: '' });
    });
    req.on('error', (err) => resolve({ status: 0, ok: false, errorMsg: err.message }));
    req.setTimeout(8000, () => {
      req.destroy();
      resolve({ status: 0, ok: false, errorMsg: 'timeout after 8s' });
    });
  });
}

async function ask(question: string): Promise<string> {
  process.stdin.resume();
  while (process.stdin.readableLength > 0) process.stdin.read();
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    output.human(question);
    return (await rl.question('> ')).trim();
  } finally {
    rl.close();
  }
}

export interface GitLabSetupInput {
  remoteUrl: string;
  gitlabToken?: string;
}

export interface GitLabSetupResult {
  /** Validated PAT to pass to glab / API calls. */
  token: string;
  /** Canonical URL without .git, potentially corrected by the user. */
  remoteUrl: string;
}

/**
 * Runs three progressive checks before any GitLab operation:
 *   [1/3] API reachability (TLS + network)
 *   [2/3] Token authentication (/api/v4/user)
 *   [3/3] Project access (/api/v4/projects/:path)
 *
 * On each failure, prompts the user for what's missing and retries from the
 * failing step. Throws only when the user explicitly cancels (empty input).
 */
export const gitlabSetupActor = fromPromise<GitLabSetupResult, GitLabSetupInput>(
  async ({ input }) => {
    let remoteUrl = input.remoteUrl.replace(/\.git$/, '');
    let token = input.gitlabToken || process.env.GITLAB_TOKEN || '';

    // eslint-disable-next-line no-constant-condition
    while (true) {
      // Parse URL ─────────────────────────────────────────────────────────────
      let parsed: URL;
      try {
        parsed = new URL(remoteUrl);
      } catch {
        const ans = await ask(`"${remoteUrl}" is not a valid URL.\nEnter the correct GitLab project URL (empty to cancel):`);
        if (!ans) throw new Error('GitLab setup cancelled.');
        remoteUrl = ans.replace(/\.git$/, '');
        continue;
      }

      const baseUrl = `${parsed.protocol}//${parsed.host}`;
      const repoPath = parsed.pathname.replace(/^\//, '');

      // ── Check 1: API reachability (TLS + network) ──────────────────────────
      output.info(`[1/3] Reaching ${parsed.host}...`);
      const reach = await gitlabGet(`${baseUrl}/api/v4/version`);
      if (!reach.ok) {
        output.error(`Cannot reach ${baseUrl}/api/v4/version — ${reach.errorMsg || `HTTP ${reach.status}`}`);
        const ans = await ask('Enter the correct GitLab instance URL (empty to cancel):');
        if (!ans) throw new Error(`Cannot reach ${parsed.host}.`);
        remoteUrl = ans.replace(/\.git$/, '');
        continue;
      }
      output.success(`Instance reachable`);

      // ── Check 2: Token authentication ──────────────────────────────────────
      if (!token) {
        token = await ask('No GitLab token found.\nEnter your Personal Access Token (scope: api, empty to cancel):');
        if (!token) throw new Error('GitLab token required.');
        continue;
      }

      output.info(`[2/3] Checking token...`);
      const auth = await gitlabGet(`${baseUrl}/api/v4/user`, token);
      if (auth.status === 401) {
        output.error('Token invalid or expired (401).');
        token = await ask('Enter a valid GitLab PAT (scope: api, empty to cancel):');
        if (!token) throw new Error('GitLab token required.');
        continue;
      }
      if (!auth.ok) {
        output.error(`Auth check failed — HTTP ${auth.status}`);
        token = await ask('Enter a valid GitLab PAT (scope: api, empty to cancel):');
        if (!token) throw new Error('GitLab auth failed.');
        continue;
      }
      output.success(`Token authenticated`);

      // ── Check 3: Project access ─────────────────────────────────────────────
      output.info(`[3/3] Checking access to ${repoPath}...`);
      const proj = await gitlabGet(`${baseUrl}/api/v4/projects/${encodeURIComponent(repoPath)}`, token);
      if (proj.status === 404) {
        output.error(`Project "${repoPath}" not found.`);
        const ans = await ask('Enter the correct GitLab project URL (empty to cancel):');
        if (!ans) throw new Error(`Project not found: ${repoPath}`);
        remoteUrl = ans.replace(/\.git$/, '');
        continue;
      }
      if (proj.status === 403) {
        output.error(`Access denied to "${repoPath}" (403).`);
        token = await ask('Enter a PAT with access to this project (scope: api, empty to cancel):');
        if (!token) throw new Error('Access denied.');
        continue;
      }
      if (!proj.ok) {
        output.error(`Project check failed — HTTP ${proj.status}`);
        const ans = await ask('Enter the correct GitLab project URL (empty to cancel):');
        if (!ans) throw new Error('GitLab project check failed.');
        remoteUrl = ans.replace(/\.git$/, '');
        continue;
      }
      output.success(`Project access confirmed`);

      return { token, remoteUrl };
    }
  }
);
