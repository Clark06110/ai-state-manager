import { existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromPromise } from 'xstate';

const SKILL_NAMES = ['grill', 'to-prd-issues', 'tdd'] as const;

function templatesDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  // src/actors/ (dev, tsx) or dist/actors/ (built) → repo/app root → templates/skills
  return resolve(here, '../../templates/skills');
}

export interface ProvisionSkillsResult {
  copied: string[];
}

/**
 * Copies the bundled SKILL.md templates (/grill, /to-prd-issues, /tdd) into
 * `<workingDir>/.claude/skills/<name>/SKILL.md`. Idempotent: never overwrites an
 * existing (possibly user-customized) skill unless `force` is set.
 */
export function provisionSkills(workingDir: string, opts: { force?: boolean } = {}): ProvisionSkillsResult {
  const src = templatesDir();
  const copied: string[] = [];
  for (const name of SKILL_NAMES) {
    const srcFile = join(src, name, 'SKILL.md');
    const destDir = join(workingDir, '.claude', 'skills', name);
    const destFile = join(destDir, 'SKILL.md');
    if (!existsSync(srcFile)) {
      throw new Error(`Missing bundled skill template: ${srcFile}`);
    }
    if (existsSync(destFile) && !opts.force) continue;
    mkdirSync(destDir, { recursive: true });
    copyFileSync(srcFile, destFile);
    copied.push(name);
  }
  return { copied };
}

export const ensureSkillsActor = fromPromise<ProvisionSkillsResult, { workingDir: string }>(
  async ({ input }) => provisionSkills(input.workingDir)
);
