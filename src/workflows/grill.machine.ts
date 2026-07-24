import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setup, assign, fromPromise } from 'xstate';
import { ensureSkillsActor } from '../actors/skillProvisionActor.js';
import { interactiveClaudeActor } from '../actors/interactiveClaudeActor.js';
import { selectMenu } from '../cli/menu.js';
import { failOnError } from './machineHelpers.js';

export interface GrillContext {
  runId: string;
  workflowName: 'grill';
  workingDir: string;
  projectName: string;
  contextPath: string;
  error: string | null;
}

type MachineEvent = { type: 'ABORT' };

export const grillMachine = setup({
  types: {
    context: {} as GrillContext,
    events: {} as MachineEvent,
    input: {} as { runId: string; projectName: string; workingDir?: string },
  },
  actors: {
    ensureSkillsActor,
    interactiveClaudeActor,
    checkArtifactActor: fromPromise<boolean, { path: string }>(
      async ({ input }) => existsSync(input.path)
    ),
    retryChoiceActor: fromPromise<string, void>(async () =>
      selectMenu('No Context.md was found after the /grill session — it may have ended early.', [
        { label: 'Retry', hint: 'resumes from any partial state', value: 'retry' },
        { label: 'Abort', value: 'abort' },
      ])
    ),
  },
}).createMachine({
  id: 'grill',
  initial: 'ensuringSkills',
  context: ({ input }) => {
    const workingDir = input.workingDir ?? process.cwd();
    return {
      runId: input.runId,
      workflowName: 'grill',
      workingDir,
      projectName: input.projectName,
      contextPath: join(workingDir, 'Context.md'),
      error: null,
    };
  },
  states: {
    ensuringSkills: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'ensureSkillsActor',
        input: ({ context }) => ({ workingDir: context.workingDir }),
        onDone: 'runningGrill',
        onError: failOnError<GrillContext>(),
      },
    },
    runningGrill: {
      meta: { color: '#FFA500' },
      invoke: {
        src: 'interactiveClaudeActor',
        input: ({ context }) => ({ prompt: `/grill ${context.projectName}`, cwd: context.workingDir }),
        onDone: 'checkingArtifacts',
        onError: failOnError<GrillContext>(),
      },
    },
    checkingArtifacts: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'checkArtifactActor',
        input: ({ context }) => ({ path: context.contextPath }),
        onDone: [
          { guard: ({ event }) => event.output === true, target: 'done' },
          { target: 'awaitingRetryChoice' },
        ],
        onError: failOnError<GrillContext>(),
      },
    },
    awaitingRetryChoice: {
      meta: { color: '#FFA500' },
      invoke: {
        src: 'retryChoiceActor',
        onDone: [
          {
            guard: ({ event }) => event.output === 'retry',
            target: 'runningGrill',
          },
          {
            target: 'failed',
            actions: assign({ error: () => 'Aborted: Context.md was never produced.' }),
          },
        ],
      },
    },
    done: { type: 'final' },
    failed: { type: 'final' },
  },
  on: {
    ABORT: '.failed',
  },
});
