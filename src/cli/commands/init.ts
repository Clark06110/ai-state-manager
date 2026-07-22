import { resolve } from 'node:path';
import { provisionSkills } from '../../actors/skillProvisionActor.js';
import { output } from '../output.js';

export async function initCommand(workingDir: string | undefined, options: { force?: boolean }): Promise<void> {
  const dir = resolve(workingDir ?? '.');
  const { copied } = provisionSkills(dir, { force: options.force });
  if (copied.length === 0) {
    output.info('Skills already present — nothing to do (use --force to overwrite).');
    return;
  }
  output.success(`Provisioned skills in ${dir}/.claude/skills/: ${copied.join(', ')}`);
}
