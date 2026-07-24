import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, assign, fromPromise } from 'xstate';
import { ensureSkillsActor } from '../actors/skillProvisionActor.js';
import { interactiveClaudeActor } from '../actors/interactiveClaudeActor.js';
import { createBranchActor, pushBranchActor } from '../actors/gitActor.js';
import { output } from '../cli/output.js';
import { selectMenu } from '../cli/menu.js';
import { parseIssueFile, type IssueEntry } from './markdownArtifact.js';
import { slugify } from './utils.js';
import { failOnError } from './machineHelpers.js';

export interface ToPrdIssuesContext {
  runId: string;
  workflowName: 'to-prd-issues';
  workingDir: string;
  projectName: string;
  prdPath: string;
  outputDir: string;
  baseBranch: string;
  prdBranch: string;
  issueFiles: IssueEntry[];
  error: string | null;
}

type MachineEvent = { type: 'ABORT' };

export const toPrdIssuesMachine = setup({
  types: {
    context: {} as ToPrdIssuesContext,
    events: {} as MachineEvent,
    input: {} as {
      runId: string;
      projectName: string;
      workingDir?: string;
      baseBranch?: string;
    },
  },
  actors: {
    ensureSkillsActor,
    interactiveClaudeActor,
    checkArtifactsActor: fromPromise<{ prdExists: boolean; issueFiles: IssueEntry[] }, { prdPath: string; outputDir: string }>(
      async ({ input }) => {
        const prdExists = existsSync(input.prdPath);
        let issueFiles: IssueEntry[] = [];
        if (existsSync(input.outputDir)) {
          const files = readdirSync(input.outputDir).filter((f) => f.endsWith('.md')).sort();
          issueFiles = files.map((f) => parseIssueFile(f, readFileSync(join(input.outputDir, f), 'utf8')));
        }
        return { prdExists, issueFiles };
      }
    ),
    createBranchActor,
    pushBranchActor,
    retryChoiceActor: fromPromise<string, void>(async () =>
      selectMenu('No PRD and/or issues were found after the /to-prd-issues session.', [
        { label: 'Retry', hint: 'resumes from any partial state', value: 'retry' },
        { label: 'Abort', value: 'abort' },
      ])
    ),
  },
}).createMachine({
  id: 'toPrdIssues',
  initial: 'ensuringSkills',
  context: ({ input }) => {
    const workingDir = input.workingDir ?? process.cwd();
    const projectSlug = slugify(input.projectName);
    return {
      runId: input.runId,
      workflowName: 'to-prd-issues',
      workingDir,
      projectName: input.projectName,
      prdPath: join(workingDir, `${projectSlug}.prd.md`),
      outputDir: join(workingDir, 'issues'),
      baseBranch: input.baseBranch ?? 'main',
      prdBranch: `feature/${projectSlug}`,
      issueFiles: [],
      error: null,
    };
  },
  states: {
    ensuringSkills: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'ensureSkillsActor',
        input: ({ context }) => ({ workingDir: context.workingDir }),
        onDone: 'runningToPrdIssues',
        onError: failOnError<ToPrdIssuesContext>(),
      },
    },
    runningToPrdIssues: {
      meta: { color: '#FFA500' },
      invoke: {
        src: 'interactiveClaudeActor',
        input: ({ context }) => ({ prompt: `/to-prd-issues ${context.prdPath}`, cwd: context.workingDir }),
        onDone: 'checkingArtifacts',
        onError: failOnError<ToPrdIssuesContext>(),
      },
    },
    checkingArtifacts: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'checkArtifactsActor',
        input: ({ context }) => ({ prdPath: context.prdPath, outputDir: context.outputDir }),
        onDone: [
          {
            guard: ({ event }) => event.output.prdExists && event.output.issueFiles.length > 0,
            target: 'creatingPrdBranch',
            actions: assign({ issueFiles: ({ event }) => event.output.issueFiles }),
          },
          { target: 'awaitingRetryChoice' },
        ],
        onError: failOnError<ToPrdIssuesContext>(),
      },
    },
    awaitingRetryChoice: {
      meta: { color: '#FFA500' },
      invoke: {
        src: 'retryChoiceActor',
        onDone: [
          {
            guard: ({ event }) => event.output === 'retry',
            target: 'runningToPrdIssues',
          },
          {
            target: 'failed',
            actions: assign({ error: () => 'Aborted: PRD/issues were never produced.' }),
          },
        ],
      },
    },
    creatingPrdBranch: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'createBranchActor',
        input: ({ context }) => ({
          branchName: context.prdBranch,
          cwd: context.workingDir,
          baseBranch: context.baseBranch,
        }),
        onDone: 'pushingPrdBranch',
        onError: failOnError<ToPrdIssuesContext>(),
      },
    },
    pushingPrdBranch: {
      meta: { color: '#4A90E2' },
      entry: ({ context }) => output.success(`PRD: ${context.prdPath} — ${context.issueFiles.length} issue(s) in ${context.outputDir} — branch: ${context.prdBranch}`),
      invoke: {
        src: 'pushBranchActor',
        input: ({ context }) => ({ branchName: context.prdBranch, cwd: context.workingDir }),
        onDone: 'done',
        onError: failOnError<ToPrdIssuesContext>(),
      },
    },
    done: { type: 'final' },
    failed: {
      type: 'final',
      entry: ({ context }) => output.error(`Workflow failed: ${context.error ?? 'unknown'}`),
    },
  },
  on: {
    ABORT: '.failed',
  },
});
