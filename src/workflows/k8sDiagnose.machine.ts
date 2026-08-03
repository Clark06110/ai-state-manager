import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { setup, assign, fromPromise } from 'xstate';
import { ensureSkillsActor } from '../actors/skillProvisionActor.js';
import { interactiveClaudeActor } from '../actors/interactiveClaudeActor.js';
import { humanActor } from '../actors/humanActor.js';
import { selectMenu } from '../cli/menu.js';
import { output } from '../cli/output.js';
import { failOnError } from './machineHelpers.js';
import { getK8sDiagnosisDir } from './docPaths.js';

export interface K8sDiagnoseContext {
  runId: string;
  workflowName: 'k8s-diagnose';
  workingDir: string;
  diagnosisDir: string;
  existingFiles: string[];
  composedPrompt: string;
  reportFile: string | null;
  error: string | null;
}

type MachineEvent = { type: 'ABORT' };

function listMdFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.md'));
}

/** Builds the exact prompt sent to claude, appending the user's free-text extra instructions if any. */
function buildPrompt(context: K8sDiagnoseContext, extra: string): string {
  const base = `/k8s-diagnose\n\nWrite the report to ${context.diagnosisDir}/<slug>.md (create the directory if needed).`;
  return extra.trim() ? `${base}\n\n${extra.trim()}` : base;
}

export const k8sDiagnoseMachine = setup({
  types: {
    context: {} as K8sDiagnoseContext,
    events: {} as MachineEvent,
    input: {} as { runId: string; workingDir?: string },
  },
  actors: {
    ensureSkillsActor,
    interactiveClaudeActor,
    humanActor,
    checkArtifactActor: fromPromise<string[], { dir: string; before: string[] }>(
      async ({ input }) => listMdFiles(input.dir).filter((f) => !input.before.includes(f))
    ),
    retryChoiceActor: fromPromise<string, void>(async () =>
      selectMenu('No new report was found under docs/k8s-diagnosis/ after the /k8s-diagnose session — it may have ended early.', [
        { label: 'Retry', hint: 'resumes from any partial state', value: 'retry' },
        { label: 'Abort', value: 'abort' },
      ])
    ),
  },
}).createMachine({
  id: 'k8sDiagnose',
  initial: 'ensuringSkills',
  context: ({ input }) => {
    const workingDir = input.workingDir ?? process.cwd();
    const diagnosisDir = getK8sDiagnosisDir(workingDir);
    return {
      runId: input.runId,
      workflowName: 'k8s-diagnose',
      workingDir,
      diagnosisDir,
      existingFiles: listMdFiles(diagnosisDir),
      composedPrompt: '',
      reportFile: null,
      error: null,
    };
  },
  states: {
    ensuringSkills: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'ensureSkillsActor',
        input: ({ context }) => ({ workingDir: context.workingDir }),
        onDone: 'composingPrompt',
        onError: failOnError<K8sDiagnoseContext>(),
      },
    },
    composingPrompt: {
      meta: { color: '#FFA500' },
      invoke: {
        src: 'humanActor',
        input: () => ({
          prompt: 'Extra instructions for /k8s-diagnose — e.g. a specific context/namespace to target (leave empty and end with "." to let it ask you, otherwise end your text with a line containing only "."):',
          multiline: true,
        }),
        onDone: {
          target: 'runningDiagnosis',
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
        onError: failOnError<K8sDiagnoseContext>(),
      },
    },
    runningDiagnosis: {
      meta: { color: '#FFA500' },
      invoke: {
        src: 'interactiveClaudeActor',
        input: ({ context }) => ({ prompt: context.composedPrompt, cwd: context.workingDir }),
        onDone: 'checkingArtifacts',
        onError: failOnError<K8sDiagnoseContext>(),
      },
    },
    checkingArtifacts: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'checkArtifactActor',
        input: ({ context }) => ({ dir: context.diagnosisDir, before: context.existingFiles }),
        onDone: [
          {
            guard: ({ event }) => event.output.length > 0,
            target: 'done',
            actions: assign({
              reportFile: ({ event, context }) => join(context.diagnosisDir, event.output[0]),
            }),
          },
          { target: 'awaitingRetryChoice' },
        ],
        onError: failOnError<K8sDiagnoseContext>(),
      },
    },
    awaitingRetryChoice: {
      meta: { color: '#FFA500' },
      invoke: {
        src: 'retryChoiceActor',
        onDone: [
          {
            guard: ({ event }) => event.output === 'retry',
            target: 'runningDiagnosis',
          },
          {
            target: 'failed',
            actions: assign({ error: () => 'Aborted: no diagnosis report was produced.' }),
          },
        ],
      },
    },
    done: {
      type: 'final',
      entry: ({ context }) => output.success(`Diagnosis report: ${context.reportFile}`),
    },
    failed: { type: 'final' },
  },
  on: {
    ABORT: '.failed',
  },
});
