import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, assign, fromPromise } from 'xstate';
import { ensureSkillsActor } from '../actors/skillProvisionActor.js';
import { interactiveClaudeActor } from '../actors/interactiveClaudeActor.js';
import { humanActor } from '../actors/humanActor.js';
import { createBranchActor, pushBranchActor } from '../actors/gitActor.js';
import { createRemoteIssuesActor, type CreatedRemoteIssue, type CreateRemoteIssuesResult } from '../actors/remoteIssueActor.js';
import { gitlabSetupActor } from '../actors/gitlabSetupActor.js';
import { output } from '../cli/output.js';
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
  remoteUrl: string;
  gitlabToken: string;
  remoteRetryCount: number;
  remoteError: string;
  createdIssues: CreatedRemoteIssue[];
  parentIssueUrl: string;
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
      remoteUrl?: string;
      gitlabToken?: string;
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
    humanActor,
    gitlabSetupActor,
    createRemoteIssuesActor,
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
      remoteUrl: input.remoteUrl ?? '',
      gitlabToken: input.gitlabToken ?? '',
      remoteRetryCount: 0,
      remoteError: '',
      createdIssues: [],
      parentIssueUrl: '',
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
        src: 'humanActor',
        input: () => ({
          prompt: 'No PRD and/or issues were found after the /to-prd-issues session. Reply "retry" to launch it again (it resumes from any partial state), or anything else to abort.',
          multiline: false,
        }),
        onDone: [
          {
            guard: ({ event }) => event.output.trim().toLowerCase() === 'retry',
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
      invoke: {
        src: 'pushBranchActor',
        input: ({ context }) => ({ branchName: context.prdBranch, cwd: context.workingDir }),
        onDone: [
          { guard: ({ context }) => context.remoteUrl !== '', target: 'checkingGitlab' },
          { target: 'awaitingRemoteChoice' },
        ],
        onError: failOnError<ToPrdIssuesContext>(),
      },
    },
    awaitingRemoteChoice: {
      meta: { color: '#FFA500' },
      invoke: {
        src: 'humanActor',
        input: ({ context }) => ({
          prompt: `PRD written to ${context.prdPath}, issues written to ${context.outputDir}, branch "${context.prdBranch}" created and pushed.\n\nAlso create issues on a remote repo (GitHub or GitLab)? Paste the repo URL (e.g. https://gitlab.example.com/group/project), or leave empty to skip.`,
          multiline: false,
        }),
        onDone: [
          { guard: ({ event }) => event.output.trim() === '', target: 'done' },
          {
            target: 'checkingGitlab',
            actions: assign({ remoteUrl: ({ event }) => event.output.trim() }),
          },
        ],
      },
    },
    checkingGitlab: {
      meta: { color: '#4A90E2' },
      entry: ({ context }) => output.info(`Connecting to GitLab: ${context.remoteUrl}`),
      invoke: {
        src: 'gitlabSetupActor',
        input: ({ context }) => ({
          remoteUrl: context.remoteUrl,
          gitlabToken: context.gitlabToken || undefined,
        }),
        onDone: {
          target: 'creatingRemoteIssues',
          actions: assign({
            gitlabToken: ({ event }) => event.output.token,
            remoteUrl: ({ event }) => event.output.remoteUrl,
          }),
        },
        onError: {
          target: 'done',
          actions: ({ event }) => output.warn(`GitLab setup failed (${String(event.error)}) — PRD/issues written locally only.`),
        },
      },
    },
    creatingRemoteIssues: {
      meta: { color: '#4A90E2' },
      entry: ({ context }) => output.info(`Creating ${context.issueFiles.length} issues on remote...`),
      invoke: {
        src: 'createRemoteIssuesActor',
        input: ({ context }) => ({
          remoteUrl: context.remoteUrl,
          projectName: context.projectName,
          baseBranch: context.baseBranch,
          prdBranch: context.prdBranch,
          issues: context.issueFiles.map((i) => ({ id: i.id, title: i.title, content: i.content })),
          gitlabToken: context.gitlabToken || undefined,
        }),
        onDone: {
          target: 'done',
          actions: [
            ({ event }) => {
              const r = event.output as CreateRemoteIssuesResult;
              output.success(`Created ${r.issues.length} issues — parent: ${r.parentIssueUrl}`);
            },
            assign({
              createdIssues: ({ event }) => (event.output as CreateRemoteIssuesResult).issues,
              parentIssueUrl: ({ event }) => (event.output as CreateRemoteIssuesResult).parentIssueUrl,
            }),
          ],
        },
        onError: {
          target: 'awaitingTokenInput',
          actions: assign({ remoteError: ({ event }) => String(event.error) }),
        },
      },
    },
    awaitingTokenInput: {
      meta: { color: '#FFA500' },
      invoke: {
        src: 'humanActor',
        input: ({ context }) => ({
          prompt: [
            `Remote issue creation failed (attempt ${context.remoteRetryCount + 1}):`,
            context.remoteError,
            '',
            'Options:',
            '  • Enter your GitLab Personal Access Token (scope: api) to retry',
            '  • Leave empty and press Enter to skip remote creation',
          ].join('\n'),
          multiline: false,
        }),
        onDone: [
          { guard: ({ event }) => event.output.trim() === '', target: 'done' },
          {
            target: 'creatingRemoteIssues',
            actions: assign({
              gitlabToken: ({ event }) => event.output.trim(),
              remoteRetryCount: ({ context }) => context.remoteRetryCount + 1,
            }),
          },
        ],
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
