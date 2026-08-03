import { RunRegistry } from '../../runner/RunRegistry.js';
import type { RunMetadata } from '../../runner/SnapshotStore.js';
import { output } from '../output.js';

const VALID_STATUSES = ['running', 'paused', 'done', 'failed'] as const;
type Status = (typeof VALID_STATUSES)[number];

export async function listCommand(options: { status?: string }): Promise<void> {
  const registry = new RunRegistry();

  if (options.status && !(VALID_STATUSES as readonly string[]).includes(options.status)) {
    output.error(`Invalid status. Use: ${VALID_STATUSES.join(', ')}`);
    process.exit(1);
  }

  const statusFilter = options.status as Status | undefined;
  const runs: RunMetadata[] = registry.list(statusFilter);

  if (runs.length === 0) {
    output.warn(statusFilter ? `No runs with status "${statusFilter}".` : 'No runs found.');
    return;
  }

  output.line();
  console.log(`${runs.length} run(s):`);
  output.line();

  for (const run of runs) {
    const status = run.status === 'done' ? `${run.status} ✓` : run.status === 'failed' ? `${run.status} ✗` : run.status;
    console.log(`  ${run.runId.padEnd(30)} ${run.workflowName.padEnd(15)} ${status.padEnd(10)} ${run.updatedAt}`);
  }

  output.line();

  // Show shortcut for latest failed
  const latestFailed = runs.find(r => r.status === 'failed');
  if (latestFailed) {
    output.info(`Latest failed: npx ai-sm resume ${latestFailed.runId}`);
  }
}
