import { writeFileSync } from 'node:fs';
import { setup, assign, fromPromise } from 'xstate';
import { spawnClaude } from '../actors/claudeActor.js';
import type { WorkflowContext, StepOutput } from './types.js';

type MachineEvent =
  | { type: 'PAUSE' }
  | { type: 'RESUME'; input?: string }
  | { type: 'ABORT' };

interface CodeReviewContext extends WorkflowContext {
  reportPath: string;
}

export const codeReviewMachine = setup({
  types: {
    context: {} as CodeReviewContext,
    events: {} as MachineEvent,
    input: {} as { runId: string; target: string },
  },
  actors: {
    analyzeCode: fromPromise<StepOutput, { prompt: string }>(
      ({ input }) => spawnClaude(['--print', input.prompt])
    ),
    suggestFixes: fromPromise<StepOutput, { prompt: string }>(
      ({ input }) => spawnClaude(['--print', input.prompt])
    ),
    writeReportActor: fromPromise<void, { path: string; analysis: string; suggestions: string; target: string }>(
      async ({ input }) => {
        const content = [
          '# Code Review Report\n',
          `**Target:** \`${input.target}\`\n`,
          '---\n',
          '## Analysis\n',
          input.analysis,
          '\n---\n',
          '## Suggested Fixes\n',
          input.suggestions,
        ].join('\n');
        writeFileSync(input.path, content, 'utf8');
      }
    ),
  },
}).createMachine({
  id: 'codeReview',
  initial: 'analyzing',
  context: ({ input }) => ({
    runId: input.runId,
    workflowName: 'code-review',
    stepOutputs: {},
    currentInput: input.target,
    reportPath: './code-review-report.md',
    error: null,
  }),
  states: {
    analyzing: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'analyzeCode',
        input: ({ context }) => ({
          prompt: `Review this for bugs and style issues:\n\n${context.currentInput}`,
        }),
        onDone: {
          target: 'suggesting',
          actions: assign({
            stepOutputs: ({ context, event }) => ({
              ...context.stepOutputs,
              analyzing: event.output,
            }),
          }),
        },
        onError: {
          target: 'failed',
          actions: assign({ error: ({ event }) => String(event.error) }),
        },
      },
    },
    suggesting: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'suggestFixes',
        input: ({ context }) => {
          const prev = context.stepOutputs['analyzing'];
          return {
            prompt: `Based on this analysis:\n\n${prev ? prev.stdout : ''}\n\nSuggest concrete fixes.`,
          };
        },
        onDone: {
          target: 'writing',
          actions: assign({
            stepOutputs: ({ context, event }) => ({
              ...context.stepOutputs,
              suggesting: event.output,
            }),
          }),
        },
        onError: {
          target: 'failed',
          actions: assign({ error: ({ event }) => String(event.error) }),
        },
      },
    },
    writing: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'writeReportActor',
        input: ({ context }) => ({
          path: context.reportPath,
          target: context.currentInput,
          analysis: context.stepOutputs['analyzing']?.stdout ?? '',
          suggestions: context.stepOutputs['suggesting']?.stdout ?? '',
        }),
        onDone: 'done',
        onError: {
          target: 'failed',
          actions: assign({ error: ({ event }) => String(event.error) }),
        },
      },
    },
    paused: {
      on: { RESUME: 'analyzing' },
    },
    done: { type: 'final' },
    failed: { type: 'final' },
  },
  on: {
    PAUSE: '.paused',
    ABORT: '.failed',
  },
});
