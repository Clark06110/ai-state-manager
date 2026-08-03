/**
 * dev-pipeline: Orchestrate grill → to-prd-issues → develop with centralized config
 *
 * Architecture: Each workflow step receives a WorkflowConfig that specifies where to
 * read/write artifacts (Context.md, ADRs, PRD, issues, etc.). This ensures:
 *
 * - Single source of truth for file paths
 * - No hardcoding of docs/ structure in skills
 * - Easy to customize per project
 * - All steps stay synchronized
 *
 * Data flow:
 *   devPipeline.config → startWorkflow(grill, input + config.contextPath + config.adrDir)
 *                     → startWorkflow(toPrdIssues, input + config.prdPath + config.issuesDir)
 *                     → startWorkflow(develop, input + config.issuesDir)
 *
 * Each step reads from config paths, updates files in place. Next step picks up where
 * previous left off.
 */

import { setup, assign, fromPromise } from 'xstate';
import { grillMachine } from './grill.machine.js';
import { toPrdIssuesMachine } from './toPrdIssues.machine.js';
import { developMachine } from './develop.machine.js';
import { startWorkflow } from '../runner/WorkflowRunner.js';
import { SnapshotStore } from '../runner/SnapshotStore.js';
import { output } from '../cli/output.js';
import { selectMenu } from '../cli/menu.js';
import { failOnError } from './machineHelpers.js';
import { validateWorkingDir, validateGitRepo } from '../utils/validation.js';

export interface DevPipelineContext {
  runId: string;
  workflowName: 'dev-pipeline';
  projectName: string;
  workingDir: string;
  baseBranch: string;
  contextRepos: string[];
  config: WorkflowConfig;
  grillRunId: string | null;
  prdRunId: string | null;
  developRunId: string | null;
  currentStep: 'grill' | 'to-prd-issues' | 'develop' | null;
  completedSteps: Array<'grill' | 'to-prd-issues' | 'develop'>;
  error: string | null;
}

type MachineEvent = { type: 'ABORT' };

/** Workflow-level configuration — single source of truth for paths and settings */
export interface WorkflowConfig {
  contextPath: string;
  adrDir: string;
  prdPath: string;
  issuesDir: string;
  k8sDiagnosisDir: string;
}

function getDefaultConfig(workingDir: string): WorkflowConfig {
  return {
    contextPath: `${workingDir}/docs/Context.md`,
    adrDir: `${workingDir}/docs/adr`,
    prdPath: `${workingDir}/docs/prd`,
    issuesDir: `${workingDir}/docs/issues`,
    k8sDiagnosisDir: `${workingDir}/docs/k8s-diagnosis`,
  };
}

export const devPipelineMachine = setup({
  types: {
    context: {} as DevPipelineContext,
    events: {} as MachineEvent,
    input: {} as {
      runId: string;
      projectName: string;
      workingDir?: string;
      baseBranch?: string;
      contextRepos?: string[];
    },
  },
  actors: {
    validateInputActor: fromPromise<void, { workingDir: string }>(
      async ({ input }) => {
        validateWorkingDir(input.workingDir);
        await validateGitRepo(input.workingDir);
      }
    ),
    selectStepActor: fromPromise<string, { completedSteps: Array<'grill' | 'to-prd-issues' | 'develop'> }>(
      async ({ input }) => {
        const items = [
          {
            label: 'grill',
            hint: 'Interview project context → Context.md + ADRs',
            value: 'grill',
            done: input.completedSteps.includes('grill'),
          },
          {
            label: 'to-prd-issues',
            hint: 'Synthesize PRD + issues → docs/prd + docs/issues',
            value: 'to-prd-issues',
            done: input.completedSteps.includes('to-prd-issues'),
          },
          {
            label: 'develop',
            hint: 'Implement issues → red-green-refactor + verify',
            value: 'develop',
            done: input.completedSteps.includes('develop'),
          },
          { label: 'Done', hint: 'Exit', value: '__done__' },
        ].map(item => ({
          label: item.done ? `✓ ${item.label}` : item.label,
          hint: item.hint,
          value: item.value,
        }));

        return selectMenu('Choose a step:', items);
      }
    ),
    runGrillActor: fromPromise<{ runId: string; success: boolean }, { projectName: string; workingDir: string; contextRepos: string[]; config: WorkflowConfig }>(
      async ({ input }) => {
        const runId = await startWorkflow(grillMachine, 'grill', {
          projectName: input.projectName,
          workingDir: input.workingDir,
          contextRepos: input.contextRepos,
          contextPath: input.config.contextPath,
          adrDir: input.config.adrDir,
        });
        const meta = new SnapshotStore(runId).loadMetadata();
        return { runId, success: meta?.status === 'done' };
      }
    ),
    runToPrdIssuesActor: fromPromise<{ runId: string; success: boolean }, { projectName: string; workingDir: string; baseBranch: string; contextRepos: string[]; config: WorkflowConfig }>(
      async ({ input }) => {
        const runId = await startWorkflow(toPrdIssuesMachine, 'to-prd-issues', {
          projectName: input.projectName,
          workingDir: input.workingDir,
          baseBranch: input.baseBranch,
          contextRepos: input.contextRepos,
          contextPath: input.config.contextPath,
          adrDir: input.config.adrDir,
          prdPath: input.config.prdPath,
          issuesDir: input.config.issuesDir,
        });
        const meta = new SnapshotStore(runId).loadMetadata();
        return { runId, success: meta?.status === 'done' };
      }
    ),
    runDevelopActor: fromPromise<{ runId: string; success: boolean }, { workingDir: string; baseBranch: string; contextRepos: string[]; config: WorkflowConfig }>(
      async ({ input }) => {
        const runId = await startWorkflow(developMachine, 'develop', {
          issueDir: input.config.issuesDir,
          workingDir: input.workingDir,
          prdBranch: `feature/${input.workingDir.split('/').pop() || 'unnamed'}`,
          baseBranch: input.baseBranch,
          contextRepos: input.contextRepos,
        });
        const meta = new SnapshotStore(runId).loadMetadata();
        return { runId, success: meta?.status === 'done' };
      }
    ),
  },
}).createMachine({
  id: 'dev-pipeline',
  initial: 'validatingInput',
  context: ({ input }) => {
    const workingDir = input.workingDir ?? process.cwd();
    return {
      runId: input.runId,
      workflowName: 'dev-pipeline',
      projectName: input.projectName,
      workingDir,
      baseBranch: input.baseBranch ?? 'main',
      contextRepos: input.contextRepos ?? [],
      config: getDefaultConfig(workingDir),
      grillRunId: null,
      prdRunId: null,
      developRunId: null,
      currentStep: null,
      completedSteps: [],
      error: null,
    };
  },

  states: {
    validatingInput: {
      invoke: {
        src: 'validateInputActor',
        input: ({ context }) => ({ workingDir: context.workingDir }),
        onDone: 'selectingStep',
        onError: failOnError<DevPipelineContext>(),
      },
    },

    selectingStep: {
      invoke: {
        src: 'selectStepActor',
        input: ({ context }) => ({ completedSteps: context.completedSteps }),
        onDone: [
          {
            guard: ({ event }) => event.output === 'grill',
            target: 'runningGrill',
            actions: assign({ currentStep: () => 'grill' }),
          },
          {
            guard: ({ event }) => event.output === 'to-prd-issues',
            target: 'runningToPrdIssues',
            actions: assign({ currentStep: () => 'to-prd-issues' }),
          },
          {
            guard: ({ event }) => event.output === 'develop',
            target: 'runningDevelop',
            actions: assign({ currentStep: () => 'develop' }),
          },
          {
            target: 'done',
          },
        ],
        onError: failOnError<DevPipelineContext>(),
      },
    },

    runningGrill: {
      meta: { color: '#FFA500' },
      entry: () => {
        output.line();
        output.info('→ grill: Interview project context');
        output.line();
      },
      invoke: {
        src: 'runGrillActor',
        input: ({ context }) => ({
          projectName: context.projectName,
          workingDir: context.workingDir,
          contextRepos: context.contextRepos,
          config: context.config,
        }),
        onDone: [
          {
            guard: ({ event }) => event.output.success,
            target: 'selectingStep',
            actions: assign({
              grillRunId: ({ event }) => event.output.runId,
              completedSteps: ({ context }) => [...new Set([...context.completedSteps, 'grill'])] as Array<'grill' | 'to-prd-issues' | 'develop'>,
            }),
          },
          {
            target: 'selectingStep',
            actions: assign({
              error: () => 'grill: Context.md was not produced.',
            }),
          },
        ],
        onError: failOnError<DevPipelineContext>(),
      },
    },

    runningToPrdIssues: {
      meta: { color: '#FFA500' },
      entry: () => {
        output.line();
        output.info('→ to-prd-issues: Synthesize PRD + issues');
        output.line();
      },
      invoke: {
        src: 'runToPrdIssuesActor',
        input: ({ context }) => ({
          projectName: context.projectName,
          workingDir: context.workingDir,
          baseBranch: context.baseBranch,
          contextRepos: context.contextRepos,
          config: context.config,
        }),
        onDone: [
          {
            guard: ({ event }) => event.output.success,
            target: 'selectingStep',
            actions: assign({
              prdRunId: ({ event }) => event.output.runId,
              completedSteps: ({ context }) => [...new Set([...context.completedSteps, 'to-prd-issues'])] as Array<'grill' | 'to-prd-issues' | 'develop'>,
            }),
          },
          {
            target: 'selectingStep',
            actions: assign({
              error: () => 'to-prd-issues: PRD or issues were not produced.',
            }),
          },
        ],
        onError: failOnError<DevPipelineContext>(),
      },
    },

    runningDevelop: {
      meta: { color: '#FFA500' },
      entry: () => {
        output.line();
        output.info('→ develop: Implement issues via TDD');
        output.line();
      },
      invoke: {
        src: 'runDevelopActor',
        input: ({ context }) => ({
          workingDir: context.workingDir,
          baseBranch: context.baseBranch,
          contextRepos: context.contextRepos,
          config: context.config,
        }),
        onDone: [
          {
            guard: ({ event }) => event.output.success,
            target: 'selectingStep',
            actions: assign({
              developRunId: ({ event }) => event.output.runId,
              completedSteps: ({ context }) => [...new Set([...context.completedSteps, 'develop'])] as Array<'grill' | 'to-prd-issues' | 'develop'>,
            }),
          },
          {
            target: 'selectingStep',
            actions: assign({
              error: () => 'develop: Issues not fully implemented.',
            }),
          },
        ],
        onError: failOnError<DevPipelineContext>(),
      },
    },

    done: {
      type: 'final',
      entry: ({ context }) => {
        output.line();
        if (context.completedSteps.length === 0) {
          output.warn('No steps completed.');
        } else {
          output.success('Dev pipeline session complete!');
          output.kv('  Completed steps:', context.completedSteps.join(', '));
          context.completedSteps.includes('grill') && output.kv('  Grill:', context.grillRunId || '?');
          context.completedSteps.includes('to-prd-issues') && output.kv('  PRD:', context.prdRunId || '?');
          context.completedSteps.includes('develop') && output.kv('  Dev:', context.developRunId || '?');
        }
        output.line();
      },
    },

    failed: {
      type: 'final',
      entry: ({ context }) => {
        output.line();
        output.error(`Dev pipeline failed: ${context.error ?? 'unknown error'}`);
        output.line();
      },
    },
  },

  on: {
    ABORT: '.failed',
  },
});
