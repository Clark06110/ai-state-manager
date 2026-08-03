import { existsSync } from 'node:fs';
import { setup, assign, fromPromise } from 'xstate';
import { ensureSkillsActor } from '../actors/skillProvisionActor.js';
import { interactiveClaudeActor } from '../actors/interactiveClaudeActor.js';
import { humanActor } from '../actors/humanActor.js';
import { selectMenu } from '../cli/menu.js';
import { output } from '../cli/output.js';
import { failOnError } from './machineHelpers.js';
import { getContextPath, getAdrDir } from './docPaths.js';
import { validateWorkingDir } from '../utils/validation.js';

export interface GrillContext {
  runId: string;
  workflowName: 'grill';
  workingDir: string;
  contextRepos: string[];
  projectName: string;
  contextPath: string;
  adrDir: string;
  composedPrompt: string;
  error: string | null;
}

/** Builds the exact prompt sent to claude, appending context repos and the user's free-text extra instructions if any. */
function buildPrompt(context: GrillContext, extra: string): string {
  let base = `/grill ${context.projectName}\n\nWrite Context.md to ${context.contextPath} and any ADR to ${context.adrDir}/NNNN-slug.md.`;
  if (context.contextRepos.length > 0) {
    base += `\n\nAdditional repos available for context only (read-only — do not modify or commit anything there): ${context.contextRepos.join(', ')}`;
  }
  return extra.trim() ? `${base}\n\n${extra.trim()}` : base;
}

type MachineEvent = { type: 'ABORT' };

export const grillMachine = setup({
  types: {
    context: {} as GrillContext,
    events: {} as MachineEvent,
    input: {} as { runId: string; projectName: string; workingDir?: string; contextRepos?: string[] },
  },
  actors: {
    ensureSkillsActor,
    interactiveClaudeActor,
    humanActor,
    validateInputActor: fromPromise<void, { workingDir: string }>(
      async ({ input }) => validateWorkingDir(input.workingDir)
    ),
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
  initial: 'validatingInput',
  context: ({ input }) => {
    const workingDir = input.workingDir ?? process.cwd();
    return {
      runId: input.runId,
      workflowName: 'grill',
      workingDir,
      contextRepos: input.contextRepos ?? [],
      projectName: input.projectName,
      contextPath: (input as any).contextPath ?? getContextPath(workingDir),
      adrDir: (input as any).adrDir ?? getAdrDir(workingDir),
      composedPrompt: '',
      error: null,
    };
  },
  states: {
    validatingInput: {
      invoke: {
        src: 'validateInputActor',
        input: ({ context }) => ({ workingDir: context.workingDir }),
        onDone: 'ensuringSkills',
        onError: failOnError<GrillContext>(),
      },
    },
    ensuringSkills: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'ensureSkillsActor',
        input: ({ context }) => ({ workingDir: context.workingDir }),
        onDone: 'composingPrompt',
        onError: failOnError<GrillContext>(),
      },
    },
    composingPrompt: {
      meta: { color: '#FFA500' },
      invoke: {
        src: 'humanActor',
        input: () => ({
          prompt: 'Extra instructions to append to /grill (leave empty and end with "." to skip, otherwise end your text with a line containing only "."):',
          multiline: true,
        }),
        onDone: {
          target: 'runningGrill',
          actions: [
            assign({ composedPrompt: ({ context, event }) => buildPrompt(context, event.output) }),
            ({ context }) => {
              output.line();
              output.info('Prompt sent to claude:');
              output.ai(context.composedPrompt);
              output.line();
            },
          ],
        },
        onError: failOnError<GrillContext>(),
      },
    },
    runningGrill: {
      meta: { color: '#FFA500' },
      invoke: {
        src: 'interactiveClaudeActor',
        input: ({ context }) => ({
          prompt: context.composedPrompt,
          cwd: context.workingDir,
        }),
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
