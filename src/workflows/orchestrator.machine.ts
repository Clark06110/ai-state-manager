import { createInterface } from 'node:readline/promises';
import { setup, assign, fromPromise, type Observer, type InspectionEvent } from 'xstate';
import { workflowRegistry, deriveNextInput } from './index.js';
import { startWorkflow } from '../runner/WorkflowRunner.js';
import { SnapshotStore } from '../runner/SnapshotStore.js';
import { output } from '../cli/output.js';
import { selectMenu } from '../cli/menu.js';
import { pickWorkingDirAndContext, type PickedContext } from '../cli/repoPicker.js';

// No events needed — all navigation happens via terminal prompts.
type OrchestratorEvent = { type: 'never' };

interface OrchestratorContext {
  workingDir: string;
  contextRepos: string[];
  currentWorkflowName: string | null;
  currentInput: Record<string, unknown>;
  completedRuns: Array<{ runId: string; workflow: string }>;
  lastRunContext: unknown;
  nextWorkflowName: string | null;
  inspect: Observer<InspectionEvent> | undefined;
  error: string | null;
}

async function askLine(prompt: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(prompt);
  } finally {
    rl.close();
  }
}

export const orchestratorMachine = setup({
  types: {
    context: {} as OrchestratorContext,
    events: {} as OrchestratorEvent,
    input: {} as { inspect?: Observer<InspectionEvent> },
  },
  actors: {
    // State: selectingContext — asked once per session, before any workflow is chosen
    pickContextActor: fromPromise<PickedContext, void>(async () => pickWorkingDirAndContext('.')),

    // State: idle — interactive arrow-key menu to pick a workflow
    selectWorkflowActor: fromPromise<string, void>(async () => {
      const items = Object.entries(workflowRegistry)
        .filter(([, e]) => e !== undefined)
        .map(([name, e]) => ({
          label: e!.next ? `${name}  →  ${e!.next}` : name,
          hint: e!.description,
          value: name,
        }));
      return selectMenu('Choose a workflow:', items);
    }),

    // State: collecting — ask for missing input fields
    collectInputsActor: fromPromise<
      Record<string, unknown>,
      { workflowName: string; derived: Record<string, unknown> }
    >(async ({ input }) => {
      const entry = workflowRegistry[input.workflowName];
      if (!entry) throw new Error(`Unknown workflow: ${input.workflowName}`);
      const result: Record<string, unknown> = { ...input.derived };
      for (const field of entry.inputFields) {
        const already = result[field.key];
        if (already !== undefined && String(already).trim() !== '') continue;
        if (field.options) {
          // Predefined options → arrow-key menu (rule: no raw text for structured choices)
          result[field.key] = await selectMenu(field.prompt, field.options);
        } else {
          const label = field.default ? `${field.prompt} [${field.default}]: ` : `${field.prompt}: `;
          const value = await askLine(label);
          result[field.key] = value.trim() || field.default || '';
        }
      }
      return result;
    }),

    // State: running — execute the workflow
    executeWorkflowActor: fromPromise<
      { runId: string; finalContext: unknown },
      { workflowName: string; workflowInput: Record<string, unknown>; inspect: Observer<InspectionEvent> | undefined }
    >(async ({ input }) => {
      const entry = workflowRegistry[input.workflowName];
      if (!entry) throw new Error(`Unknown workflow: ${input.workflowName}`);
      output.info(`Starting "${input.workflowName}"...`);
      const runId = await startWorkflow(entry.machine, input.workflowName, input.workflowInput, input.inspect);
      const finalContext = new SnapshotStore(runId).loadSnapshot()?.context;
      output.success(`"${input.workflowName}" done — run ID: ${runId}`);
      return { runId, finalContext };
    }),

    // State: awaiting_action — arrow-key menu for what to do next
    chooseNextActor: fromPromise<
      { action: 'chain' | 'select' | 'done'; workflowName?: string },
      { nextWorkflowName: string | null }
    >(async ({ input }) => {
      // Drain any stdin bytes buffered from the previous humanActor interaction.
      if (process.stdin.readableLength > 0) process.stdin.read();

      const nextChoices = Object.entries(workflowRegistry)
        .filter(([, e]) => e !== undefined)
        .map(([name, e]) => ({
          label: e!.next ? `${name}  →  ${e!.next}` : name,
          hint: e!.description,
          value: name,
        }));

      const chainLabel = input.nextWorkflowName
        ? `Chain into "${input.nextWorkflowName}"`
        : null;

      const items = [
        ...(chainLabel
          ? [{ label: chainLabel, hint: 'continue the pipeline', value: '__chain__' }]
          : []),
        { label: 'Pick another workflow', hint: 'restart from any step', value: '__select__' },
        { label: 'Quit session', hint: '', value: '__done__' },
      ];

      const choice = await selectMenu('What\'s next?', items);

      if (choice === '__chain__') return { action: 'chain' };
      if (choice === '__done__')  return { action: 'done' };

      // __select__ — show the full workflow picker
      const workflowName = await selectMenu('Choose a workflow:', nextChoices);
      return { action: 'select', workflowName };
    }),
  },
}).createMachine({
  id: 'orchestrator',
  initial: 'selectingContext',
  context: ({ input }) => ({
    workingDir: '',
    contextRepos: [],
    currentWorkflowName: null,
    currentInput: {},
    completedRuns: [],
    lastRunContext: null,
    nextWorkflowName: null,
    inspect: input.inspect,
    error: null,
  }),
  states: {
    selectingContext: {
      invoke: {
        src: 'pickContextActor',
        onDone: {
          target: 'idle',
          actions: assign({
            workingDir: ({ event }) => event.output.workingDir,
            contextRepos: ({ event }) => event.output.contextRepos,
          }),
        },
        onError: {
          target: 'failed',
          actions: assign({ error: ({ event }) => String(event.error) }),
        },
      },
    },

    idle: {
      invoke: {
        src: 'selectWorkflowActor',
        onDone: {
          target: 'collecting',
          actions: assign({
            currentWorkflowName: ({ event }) => event.output,
            currentInput: ({ context }) => ({ workingDir: context.workingDir, contextRepos: context.contextRepos }),
          }),
        },
        onError: {
          target: 'failed',
          actions: assign({ error: ({ event }) => String(event.error) }),
        },
      },
    },

    collecting: {
      meta: { color: '#FFA500' },
      invoke: {
        src: 'collectInputsActor',
        input: ({ context }) => ({
          workflowName: context.currentWorkflowName!,
          derived: context.currentInput,
        }),
        onDone: {
          target: 'running',
          actions: assign({ currentInput: ({ event }) => event.output }),
        },
        onError: {
          target: 'failed',
          actions: assign({ error: ({ event }) => String(event.error) }),
        },
      },
    },

    running: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'executeWorkflowActor',
        input: ({ context }) => ({
          workflowName: context.currentWorkflowName!,
          workflowInput: context.currentInput,
          inspect: context.inspect,
        }),
        onDone: {
          target: 'awaiting_action',
          actions: assign({
            completedRuns: ({ context, event }) => [
              ...context.completedRuns,
              { runId: event.output.runId, workflow: context.currentWorkflowName! },
            ],
            lastRunContext: ({ event }) => event.output.finalContext,
            nextWorkflowName: ({ context }) =>
              workflowRegistry[context.currentWorkflowName!]?.next ?? null,
          }),
        },
        onError: {
          target: 'failed',
          actions: assign({ error: ({ event }) => String(event.error) }),
        },
      },
    },

    awaiting_action: {
      meta: { color: '#FFA500' },
      invoke: {
        src: 'chooseNextActor',
        input: ({ context }) => ({ nextWorkflowName: context.nextWorkflowName }),
        onDone: [
          {
            guard: ({ event }) => event.output.action === 'chain',
            target: 'collecting',
            actions: assign({
              currentWorkflowName: ({ context }) => context.nextWorkflowName,
              currentInput: ({ context }) =>
                deriveNextInput(context.currentWorkflowName!, context.lastRunContext),
            }),
          },
          {
            guard: ({ event }) => event.output.action === 'select',
            target: 'collecting',
            actions: assign({
              currentWorkflowName: ({ event }) => event.output.workflowName ?? null,
              currentInput: ({ context }) => ({ workingDir: context.workingDir, contextRepos: context.contextRepos }),
            }),
          },
          {
            target: 'done',
          },
        ],
        onError: {
          target: 'failed',
          actions: assign({ error: ({ event }) => String(event.error) }),
        },
      },
    },

    done: {
      type: 'final',
      entry: () => {
        output.line();
        output.success('Session complete.');
        output.line();
      },
    },

    failed: {
      type: 'final',
      entry: ({ context }) =>
        output.error(`Orchestrator failed: ${context.error ?? 'unknown error'}`),
    },
  },
});
