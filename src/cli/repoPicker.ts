import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { selectMenu, selectMultiple } from './menu.js';
import { output } from './output.js';

export interface PickedContext {
  workingDir: string;
  contextRepos: string[];
}

async function askLine(prompt: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(prompt);
  } finally {
    rl.close();
  }
}

function isGitRepo(dir: string): boolean {
  return existsSync(join(dir, '.git'));
}

function findRepos(scanDir: string): string[] {
  try {
    return readdirSync(scanDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && isGitRepo(join(scanDir, d.name)))
      .map((d) => join(scanDir, d.name));
  } catch {
    return [];
  }
}

/**
 * Asked once per `ai-sm run` session, before any workflow is chosen. Scans a folder for
 * git repos and, if more than one is picked, asks which one is primary — that one becomes
 * `workingDir` (where branches/commits/pushes actually happen), the rest become
 * `contextRepos` (mentioned to claude as read-only context, never written to).
 *
 * If `defaultScanDir` is itself a git repo, it's used immediately with no further
 * questions — today's single-repo zero-friction path stays exactly as it was.
 */
export async function pickWorkingDirAndContext(defaultScanDir = '.'): Promise<PickedContext> {
  const scanDir = (await askLine(`Folder to scan for repos [${defaultScanDir}]: `)).trim() || defaultScanDir;

  if (isGitRepo(scanDir)) {
    return { workingDir: scanDir, contextRepos: [] };
  }

  const candidates = findRepos(scanDir);

  if (candidates.length === 0) {
    output.warn(`No git repos found under "${scanDir}" — enter a working directory directly.`);
    const manual = (await askLine('Working directory: ')).trim();
    return { workingDir: manual || '.', contextRepos: [] };
  }

  if (candidates.length === 1) {
    return { workingDir: candidates[0], contextRepos: [] };
  }

  const items = candidates.map((c) => ({ label: c, value: c }));
  const selected = await selectMultiple('Select repos for context:', items);

  if (selected.length === 1) {
    return { workingDir: selected[0], contextRepos: [] };
  }

  const primary = await selectMenu(
    'Which repo is primary? (branches/commits/pushes happen there — the rest stay read-only context)',
    selected.map((s) => ({ label: s, value: s }))
  );
  return { workingDir: primary, contextRepos: selected.filter((s) => s !== primary) };
}
