import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, assign, fromPromise } from 'xstate';
import { ensureSkillsActor } from '../actors/skillProvisionActor.js';
import { interactiveClaudeActor } from '../actors/interactiveClaudeActor.js';
import { humanActor } from '../actors/humanActor.js';
import { createBranchActor, commitAndPushActor, getDiffActor, mergeIntoBranchActor } from '../actors/gitActor.js';
import { createAndMergeMergeRequestActor } from '../actors/mergeRequestActor.js';
import { gitlabSetupActor } from '../actors/gitlabSetupActor.js';
import { runTestSuiteActor } from '../actors/testRunnerActor.js';
import { output } from '../cli/output.js';
import { parseIssueFile, updateFrontmatterField, type IssueEntry } from './markdownArtifact.js';
import { isApproved, slugify } from './utils.js';
import { failOnError } from './machineHelpers.js';

export interface DevelopContext {
  runId: string;
  workflowName: 'develop';
  issueDir: string;
  prdBranch: string;
  baseBranch: string;
  workingDir: string;
  remoteUrl: string;
  gitlabToken: string;
  useMergeRequests: boolean;
  issues: IssueEntry[];
  currentIssueIndex: number;
  currentBranchName: string;
  currentDiff: string;
  testPassed: boolean;
  testOutput: string;
  humanFeedback: string;
  implementationAttempt: number;
  error: string | null;
}

type MachineEvent = { type: 'ABORT' };

function branchNameFor(issue: IssueEntry): string {
  return `issue/${issue.id}-${slugify(issue.title)}`;
}

function issueFilePathFor(context: DevelopContext): string {
  return join(context.issueDir, context.issues[context.currentIssueIndex].filename);
}

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max)}\n... (truncated)` : s;
}

function formatDiffPrompt(issue: IssueEntry, diff: string, testPassed: boolean, testOutput: string): string {
  return [
    `Tests: ${testPassed ? 'PASSED ✓' : 'FAILED ✗'}`,
    truncate(testOutput, 2000),
    '',
    `ISSUE [${issue.id}] ${issue.title}`,
    '',
    'Diff:',
    truncate(diff, 4000),
    '',
    'Reply "approve" to accept and commit, or describe the changes you want.',
  ].join('\n');
}

export const developMachine = setup({
  types: {
    context: {} as DevelopContext,
    events: {} as MachineEvent,
    input: {} as {
      runId: string;
      issueDir: string;
      prdBranch: string;
      workingDir?: string;
      baseBranch?: string;
      remoteUrl?: string;
      gitlabToken?: string;
    },
  },
  actors: {
    ensureSkillsActor,
    gitlabSetupActor,
    loadIssuesActor: fromPromise<IssueEntry[], { issueDir: string }>(
      async ({ input }) => {
        const files = readdirSync(input.issueDir).filter((f) => f.endsWith('.md')).sort();
        const issues = files.map((f) => parseIssueFile(f, readFileSync(join(input.issueDir, f), 'utf8')));
        return issues.filter((i) => i.status === 'open');
      }
    ),
    createBranchActor,
    interactiveClaudeActor,
    getDiffActor,
    runTestSuiteActor,
    humanActor,
    updateIssueStatusActor: fromPromise<void, { issueDir: string; issue: IssueEntry }>(
      async ({ input }) => {
        const updated = updateFrontmatterField(input.issue.content, 'status', 'done');
        writeFileSync(join(input.issueDir, input.issue.filename), updated, 'utf8');
      }
    ),
    commitAndPushActor,
    mergeIntoBranchActor,
    createAndMergeMergeRequestActor,
  },
}).createMachine({
  id: 'develop',
  initial: 'ensuringSkills',
  context: ({ input }) => ({
    runId: input.runId,
    workflowName: 'develop',
    issueDir: input.issueDir,
    prdBranch: input.prdBranch,
    baseBranch: input.baseBranch ?? 'main',
    workingDir: input.workingDir ?? process.cwd(),
    remoteUrl: input.remoteUrl ?? '',
    gitlabToken: input.gitlabToken ?? '',
    useMergeRequests: false,
    issues: [],
    currentIssueIndex: 0,
    currentBranchName: '',
    currentDiff: '',
    testPassed: false,
    testOutput: '',
    humanFeedback: '',
    implementationAttempt: 0,
    error: null,
  }),
  states: {
    ensuringSkills: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'ensureSkillsActor',
        input: ({ context }) => ({ workingDir: context.workingDir }),
        onDone: 'checkingGitlabConfig',
        onError: failOnError<DevelopContext>(),
      },
    },
    checkingGitlabConfig: {
      always: [
        { guard: ({ context }) => context.remoteUrl !== '', target: 'checkingGitlab' },
        { target: 'loadingIssues' },
      ],
    },
    checkingGitlab: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'gitlabSetupActor',
        input: ({ context }) => ({
          remoteUrl: context.remoteUrl,
          gitlabToken: context.gitlabToken || undefined,
        }),
        onDone: {
          target: 'loadingIssues',
          actions: assign({
            gitlabToken: ({ event }) => event.output.token,
            remoteUrl: ({ event }) => event.output.remoteUrl,
            useMergeRequests: () => true,
          }),
        },
        onError: {
          target: 'loadingIssues',
          actions: [
            ({ event }) => output.warn(`GitLab setup failed (${String(event.error)}) — falling back to direct git merges.`),
            assign({ useMergeRequests: () => false }),
          ],
        },
      },
    },
    loadingIssues: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'loadIssuesActor',
        input: ({ context }) => ({ issueDir: context.issueDir }),
        onDone: {
          target: 'checkingNextIssue',
          actions: assign({ issues: ({ event }) => event.output }),
        },
        onError: failOnError<DevelopContext>(),
      },
    },
    checkingNextIssue: {
      always: [
        {
          guard: ({ context }) => context.currentIssueIndex >= context.issues.length && context.useMergeRequests,
          target: 'mergingPrdIntoBase',
        },
        {
          guard: ({ context }) => context.currentIssueIndex >= context.issues.length,
          target: 'done',
        },
        { target: 'creatingBranch' },
      ],
    },
    creatingBranch: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'createBranchActor',
        input: ({ context }) => ({
          branchName: branchNameFor(context.issues[context.currentIssueIndex]),
          cwd: context.workingDir,
          baseBranch: context.prdBranch,
        }),
        onDone: {
          target: 'runningTdd',
          actions: assign({
            currentBranchName: ({ context }) => branchNameFor(context.issues[context.currentIssueIndex]),
          }),
        },
        onError: failOnError<DevelopContext>(),
      },
    },
    runningTdd: {
      meta: { color: '#FFA500' },
      invoke: {
        src: 'interactiveClaudeActor',
        input: ({ context }) => {
          const feedback = context.humanFeedback ? `\n\nPrevious attempt feedback:\n${context.humanFeedback}` : '';
          return { prompt: `/tdd ${issueFilePathFor(context)}${feedback}`, cwd: context.workingDir };
        },
        onDone: 'gettingDiff',
        onError: failOnError<DevelopContext>(),
      },
    },
    gettingDiff: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'getDiffActor',
        input: ({ context }) => ({ cwd: context.workingDir }),
        onDone: {
          target: 'verifyingGreen',
          actions: assign({ currentDiff: ({ event }) => event.output }),
        },
        onError: failOnError<DevelopContext>(),
      },
    },
    verifyingGreen: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'runTestSuiteActor',
        input: ({ context }) => ({ cwd: context.workingDir }),
        onDone: [
          {
            guard: ({ event, context }) => event.output.passed || context.implementationAttempt >= 3,
            target: 'awaitingDiffReview',
            actions: assign({
              testPassed: ({ event }) => event.output.passed,
              testOutput: ({ event }) => event.output.output,
            }),
          },
          {
            target: 'runningTdd',
            actions: assign({
              testPassed: ({ event }) => event.output.passed,
              testOutput: ({ event }) => event.output.output,
              humanFeedback: ({ event }) => event.output.output,
              implementationAttempt: ({ context }) => context.implementationAttempt + 1,
            }),
          },
        ],
        onError: {
          target: 'awaitingDiffReview',
          actions: assign({
            testPassed: () => false,
            testOutput: () => 'Test run failed to execute — review diff manually.',
          }),
        },
      },
    },
    awaitingDiffReview: {
      meta: { color: '#FFA500' },
      invoke: {
        src: 'humanActor',
        input: ({ context }) => ({
          prompt: formatDiffPrompt(
            context.issues[context.currentIssueIndex],
            context.currentDiff,
            context.testPassed,
            context.testOutput
          ),
          multiline: true,
        }),
        onDone: [
          {
            guard: ({ event }) => isApproved(event.output),
            target: 'updatingIssueStatus',
          },
          {
            target: 'runningTdd',
            actions: assign({
              humanFeedback: ({ event }) => event.output,
              implementationAttempt: ({ context }) => context.implementationAttempt + 1,
            }),
          },
        ],
      },
    },
    updatingIssueStatus: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'updateIssueStatusActor',
        input: ({ context }) => ({ issueDir: context.issueDir, issue: context.issues[context.currentIssueIndex] }),
        onDone: 'committingIssue',
        onError: failOnError<DevelopContext>(),
      },
    },
    committingIssue: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'commitAndPushActor',
        input: ({ context }) => ({
          message: `Implement issue ${context.issues[context.currentIssueIndex].id}: ${context.issues[context.currentIssueIndex].title}`,
          cwd: context.workingDir,
        }),
        onDone: [
          { guard: ({ context }) => context.useMergeRequests, target: 'mergingIssueViaMr' },
          { target: 'mergingIssueDirect' },
        ],
        onError: failOnError<DevelopContext>(),
      },
    },
    mergingIssueViaMr: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'createAndMergeMergeRequestActor',
        input: ({ context }) => {
          const issue = context.issues[context.currentIssueIndex];
          return {
            cwd: context.workingDir,
            sourceBranch: context.currentBranchName,
            targetBranch: context.prdBranch,
            title: `Implement issue ${issue.id}: ${issue.title}`,
            description: `Implements ${issue.id} — ${issue.title}.`,
            gitlabToken: context.gitlabToken || undefined,
          };
        },
        onDone: {
          target: 'checkingNextIssue',
          actions: assign({
            currentIssueIndex: ({ context }) => context.currentIssueIndex + 1,
            humanFeedback: () => '',
            implementationAttempt: () => 0,
            testPassed: () => false,
            testOutput: () => '',
          }),
        },
        onError: failOnError<DevelopContext>(),
      },
    },
    mergingIssueDirect: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'mergeIntoBranchActor',
        input: ({ context }) => ({
          sourceBranch: context.currentBranchName,
          targetBranch: context.prdBranch,
          cwd: context.workingDir,
        }),
        onDone: {
          target: 'checkingNextIssue',
          actions: assign({
            currentIssueIndex: ({ context }) => context.currentIssueIndex + 1,
            humanFeedback: () => '',
            implementationAttempt: () => 0,
            testPassed: () => false,
            testOutput: () => '',
          }),
        },
        onError: failOnError<DevelopContext>(),
      },
    },
    mergingPrdIntoBase: {
      meta: { color: '#4A90E2' },
      invoke: {
        src: 'createAndMergeMergeRequestActor',
        input: ({ context }) => ({
          cwd: context.workingDir,
          sourceBranch: context.prdBranch,
          targetBranch: context.baseBranch,
          title: `Merge ${context.prdBranch} into ${context.baseBranch}`,
          description: 'All issues implemented and merged.',
          gitlabToken: context.gitlabToken || undefined,
        }),
        onDone: 'done',
        onError: {
          target: 'done',
          actions: ({ context, event }) =>
            output.warn(`Could not merge \`${context.prdBranch}\` into base automatically (${String(event.error)}) — merge it manually in GitLab.`),
        },
      },
    },
    done: { type: 'final' },
    failed: { type: 'final' },
  },
  on: {
    ABORT: '.failed',
  },
});
