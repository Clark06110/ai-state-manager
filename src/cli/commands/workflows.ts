import { workflowRegistry } from '../../workflows/index.js';
import { output } from '../output.js';

export async function workflowsCommand(): Promise<void> {
  output.line();
  console.log('Available workflows:');
  output.line();

  for (const [name, entry] of Object.entries(workflowRegistry)) {
    if (!entry) continue;
    output.kv(name, entry.description);
    if (entry.next) output.kv('  chains into:', entry.next);
  }

  output.line();
}
