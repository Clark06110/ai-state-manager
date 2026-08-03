import { SnapshotStore, type RunMetadata } from '../../runner/SnapshotStore.js';
import { RunRegistry } from '../../runner/RunRegistry.js';
import { output } from '../output.js';
import type { WorkflowContext } from '../../workflows/types.js';

export async function statusCommand(runId?: string): Promise<void> {
  const registry = new RunRegistry();
  const entry: RunMetadata | undefined = runId ? registry.get(runId) : registry.latest();

  if (!entry) {
    output.warn(runId ? `No run found for ID: ${runId}` : 'No runs found.');
    return;
  }

  const store = new SnapshotStore(entry.runId);
  const meta = store.loadMetadata();
  const snapshot = store.loadSnapshot();

  output.line();
  output.kv('Run ID:', entry.runId);
  output.kv('Workflow:', entry.workflowName);
  output.kv('Status:', meta?.status ?? 'unknown');
  output.kv('State:', snapshot ? String(snapshot.value) : 'unknown');
  output.kv('Started:', meta?.startedAt ?? '?');
  output.kv('Updated:', meta?.updatedAt ?? '?');

  if (snapshot) {
    const ctx = snapshot.context as WorkflowContext | undefined;

    // Show error if run failed
    if (meta?.status === 'failed' && ctx?.error) {
      output.line();
      output.error(ctx.error);
      output.info('To resume or retry, run: npx ai-sm resume ' + entry.runId);
    }

    const steps = Object.entries(ctx?.stepOutputs ?? {});
    if (steps.length > 0) {
      output.line();
      console.log('Step outputs:');
      for (const [step, out] of steps) {
        const preview = out.stdout.length > 120 ? out.stdout.slice(0, 120) + '...' : out.stdout;
        output.kv(`  ${step}:`, preview.replace(/\n/g, ' '));
      }
    }
  }

  output.line();
}
