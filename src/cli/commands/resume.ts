import { SnapshotStore } from '../../runner/SnapshotStore.js';
import { workflowRegistry } from '../../workflows/index.js';
import { resumeWorkflow } from '../../runner/WorkflowRunner.js';
import { output } from '../output.js';

export async function resumeCommand(runId: string): Promise<void> {
  const store = new SnapshotStore(runId);
  const meta = store.loadMetadata();

  if (!meta) {
    output.error(`No run found for ID: ${runId}`);
    process.exit(1);
  }

  const entry = workflowRegistry[meta.workflowName];
  if (!entry) {
    output.error(`Unknown workflow "${meta.workflowName}" — was it removed from the registry?`);
    process.exit(1);
  }

  output.info(`Resuming "${meta.workflowName}" (${runId})...`);
  await resumeWorkflow(entry.machine, runId, meta.workflowName);
  output.success('Workflow completed.');
}
