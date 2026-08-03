import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, assign, fromPromise } from 'xstate';
import { ensureSkillsActor } from '../actors/skillProvisionActor.js';
import { interactiveClaudeActor } from '../actors/interactiveClaudeActor.js';
import { humanActor } from '../actors/humanActor.js';
import { createBranchActor, pushBranchActor } from '../actors/gitActor.js';
import { output } from '../cli/output.js';
import { selectMenu } from '../cli/menu.js';
import { parseIssueFile, type IssueEntry } from './markdownArtifact.js';
import { slugify } from './utils.js';
import { failOnError } from './machineHelpers.js';
import { getPrdPath, getIssuesDir } from './docPaths.js';

export interface ToPrdIssuesContext {
  runId: string;
  workflowName: 'to-prd-issues';
  workingDir: string;
  contextRepos: string[];
  projectName: string;
  contextPath: string;
  adrDir: string;
  prdPath: string;
  issuesDir: string;
  outputDir: string;
  baseBranch: string;
  prdBranch: string;
  issueFiles: IssueEntry[];
  composedPrompt: string;
  error: string | null;
}

/** Builds the exact prompt sent to claude, appending context repos and the user's free-text extra instructions if any. */
function buildPrompt(context: ToPrdIssuesContext, extra: string): string {
  let base = `/to-prd-issues ${context.prdPath}\n\nWrite issues to ${context.outputDir}/<ID>-slug.md.`;
  if (context.contextRepos.length > 0) {
    base += `\n\nAdditional repos available for context only (read-only — do not modify or commit anything there): ${context.contextRepos.join(', ')}`;
  }
  return extra.trim() ? `${base}\n\n${extra.trim()}` : base;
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
      contextRepos?: string[];
    },
  },
  actors: {
    ensureSkillsActor,
    interactiveClaudeActor,
    humanActor,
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
    const any_input = input as any;
    return {
      runId: input.runId,
      workflowName: 'to-prd-issues',
      workingDir,
      contextRepos: input.contextRepos ?? [],
      projectName: input.projectName,
      contextPath: any_input.contextPath ?? '',
      adrDir: any_input.adrDir ?? '',
      prdPath: any_input.prdPath ?? getPrdPath(workingDir, projectSlug),
      issuesDir: any_input.issuesDir ?? getIssuesDir(workingDir),
      outputDir: any_input.issuesDir ?? getIssuesDir(workingDir),
      baseBranch: input.baseBranch ?? 'main',
      prdBranch: `feature/${projectSlug}`,
      issueFiles: [],
      composedPrompt: '',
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
        onError: failOnError<ToPrdIssuesContext>(),
      },
    },
    composingPrompt: {
      meta: { color: '#FFA500' },
      invoke: {
        src: 'humanActor',
        input: () => ({
          prompt: 'Extra instructions to append to /to-prd-issues (leave empty and end with "." to skip, otherwise end your text with a line containing only "."):',
          multiline: true,
        }),
        onDone: {
          target: 'runningToPrdIssues',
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
        onError: failOnError<ToPrdIssuesContext>(),
      },
    },
    runningToPrdIssues: {
      meta: { color: '#FFA500' },
      invoke: {
        src: 'interactiveClaudeActor',
        input: ({ context }) => ({
          prompt: context.composedPrompt,
          cwd: context.workingDir,
        }),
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
