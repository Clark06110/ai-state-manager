import { createActor, type AnyStateMachine, type AnyMachineSnapshot, type InspectionEvent, type Observer } from 'xstate';
import { SnapshotStore, type RunMetadata } from './SnapshotStore.js';
import { RunRegistry } from './RunRegistry.js';

type InspectOption = Observer<InspectionEvent> | ((event: InspectionEvent) => void);

function deriveStatus(snapshot: AnyMachineSnapshot): RunMetadata['status'] {
  if (snapshot.status === 'error' || snapshot.status === 'stopped') return 'failed';
  if (snapshot.status === 'done') {
    return typeof snapshot.value === 'string' && snapshot.value === 'failed' ? 'failed' : 'done';
  }
  return 'running';
}

function isTerminal(snapshot: AnyMachineSnapshot): boolean {
  return snapshot.status !== 'active';
}

async function runActor(
  machine: AnyStateMachine,
  options: { input?: Record<string, unknown>; snapshot?: AnyMachineSnapshot },
  runId: string,
  workflowName: string,
  startedAt: string,
  inspect?: InspectOption
): Promise<void> {
  const store = new SnapshotStore(runId);
  const registry = new RunRegistry();

  const actorOptions = options.snapshot
    ? { snapshot: options.snapshot, inspect }
    : { input: { runId, ...options.input }, inspect };

  const actor = createActor(machine, actorOptions);

  await new Promise<void>((resolve) => {
    const sub = actor.subscribe((snapshot) => {
      const updatedAt = new Date().toISOString();
      const status = deriveStatus(snapshot);

      store.saveSnapshot(snapshot);
      store.saveMetadata({ runId, workflowName, startedAt, updatedAt, status });
      registry.update(runId, { updatedAt, status });

      if (isTerminal(snapshot)) {
        sub.unsubscribe();
        resolve();
      }
    });

    actor.start();
  });
}

export async function startWorkflow(
  machine: AnyStateMachine,
  workflowName: string,
  input: Record<string, unknown>,
  inspect?: InspectOption
): Promise<string> {
  const runId = `${workflowName}-${Date.now()}`;
  const startedAt = new Date().toISOString();
  const registry = new RunRegistry();

  registry.register({ runId, workflowName, startedAt, updatedAt: startedAt, status: 'running' });
  await runActor(machine, { input }, runId, workflowName, startedAt, inspect);

  return runId;
}

export async function resumeWorkflow(
  machine: AnyStateMachine,
  runId: string,
  workflowName: string
): Promise<void> {
  const store = new SnapshotStore(runId);
  const snapshot = store.loadSnapshot();
  const meta = store.loadMetadata();

  if (!snapshot) throw new Error(`No snapshot found for run: ${runId}`);

  const startedAt = meta?.startedAt ?? new Date().toISOString();
  const registry = new RunRegistry();
  registry.update(runId, { status: 'running', updatedAt: new Date().toISOString() });

  const actor = createActor(machine, { snapshot });
  const updatedStore = new SnapshotStore(runId);

  await new Promise<void>((resolve) => {
    const sub = actor.subscribe((s) => {
      const updatedAt = new Date().toISOString();
      const status = deriveStatus(s);

      updatedStore.saveSnapshot(s);
      updatedStore.saveMetadata({ runId, workflowName, startedAt, updatedAt, status });
      registry.update(runId, { updatedAt, status });

      if (isTerminal(s)) {
        sub.unsubscribe();
        resolve();
      }
    });

    actor.start();
    actor.send({ type: 'RESUME' });
  });
}
