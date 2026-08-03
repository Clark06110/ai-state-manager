import { existsSync, mkdirSync, copyFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromPromise } from 'xstate';

const SKILL_NAMES = ['grill', 'to-prd-issues', 'tdd', 'k8s-diagnose'] as const;

function templatesDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  // src/actors/ (dev, tsx) or dist/actors/ (built) → repo/app root → templates/skills
  return resolve(here, '../../templates/skills');
}

/**
 * Copies `src` to `dest` unless `dest` already exists — never overwrites a possibly
 * user-customized file. Idempotent per file (not per skill), so a skill that was already
 * scaffolded still picks up newly added annex files (e.g. ADR-FORMAT.md, PATHS.md).
 */
function copyFileIfMissing(src: string, dest: string): boolean {
  if (existsSync(dest)) return false;
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
  return true;
}

export interface ProvisionSkillsResult {
  copied: string[];
}

/**
 * Copies the bundled skill templates (/grill, /to-prd-issues, /tdd, /k8s-diagnose — every file
 * in each skill's directory, plus shared files: PATHS.md and AVAILABLE-TOOLS.md) into
 * `<workingDir>/.claude/skills/`. Idempotent per file: never overwrites an existing (possibly
 * user-customized) file unless `force` is set.
 */
export function provisionSkills(workingDir: string, opts: { force?: boolean } = {}): ProvisionSkillsResult {
  const src = templatesDir();
  const copied: string[] = [];

  // Copy shared files (PATHS.md, AVAILABLE-TOOLS.md)
  const sharedFiles = ['PATHS.md', 'AVAILABLE-TOOLS.md'];
  for (const sharedFile of sharedFiles) {
    const sharedSrc = join(src, sharedFile);
    if (existsSync(sharedSrc)) {
      const sharedDest = join(workingDir, '.claude', 'skills', sharedFile);
      if (opts.force || !existsSync(sharedDest)) {
        mkdirSync(dirname(sharedDest), { recursive: true });
        copyFileSync(sharedSrc, sharedDest);
      }
    }
  }

  for (const name of SKILL_NAMES) {
    const srcDir = join(src, name);
    if (!existsSync(srcDir)) {
      throw new Error(`Missing bundled skill template directory: ${srcDir}`);
    }
    const destDir = join(workingDir, '.claude', 'skills', name);
    let copiedAny = false;
    for (const file of readdirSync(srcDir)) {
      const srcFile = join(srcDir, file);
      if (!statSync(srcFile).isFile()) continue;
      const destFile = join(destDir, file);
      if (opts.force) {
        mkdirSync(destDir, { recursive: true });
        copyFileSync(srcFile, destFile);
        copiedAny = true;
      } else if (copyFileIfMissing(srcFile, destFile)) {
        copiedAny = true;
      }
    }
    if (copiedAny) copied.push(name);
  }
  return { copied };
}

export const ensureSkillsActor = fromPromise<ProvisionSkillsResult, { workingDir: string }>(
  async ({ input }) => provisionSkills(input.workingDir)
);
