import type { AnyStateMachine } from 'xstate';
import { codeReviewMachine } from './codeReview.machine.js';
import { grillMachine } from './grill.machine.js';
import { toPrdIssuesMachine } from './toPrdIssues.machine.js';
import { developMachine } from './develop.machine.js';
import { devPipelineMachine } from './devPipeline.machine.js';
import { k8sDiagnoseMachine } from './k8sDiagnose.machine.js';

export interface InputFieldDef {
  key: string;
  prompt: string;
  default?: string;
  /**
   * If provided, renders an arrow-key menu instead of free-text input.
   * Always prefer this over askLine whenever the set of valid values is known.
   */
  options?: Array<{ label: string; hint?: string; value: string }>;
}

export interface WorkflowEntry {
  machine: AnyStateMachine;
  description: string;
  /** Name of the workflow this one commonly chains into, if any. */
  next?: string;
  /** Fields to collect interactively before starting the workflow. */
  inputFields: InputFieldDef[];
}

// All file output lands in /workspace (WORKDIR in container) — bind-mounted by the user.
// Output paths are not user-facing prompts: they use fixed relative defaults resolved at runtime.
export const workflowRegistry: Partial<Record<string, WorkflowEntry>> = {
  'code-review': {
    machine: codeReviewMachine,
    description: 'Review a code snippet and write a report to code-review-report.md.',
    inputFields: [
      { key: 'target', prompt: 'Code or file path to review' },
    ],
  },
  'dev-pipeline': {
    machine: devPipelineMachine,
    description: 'Interactive dev workflow: pick and run grill (interview) / to-prd-issues (PRD) / develop (implement) in any order, step by step.',
    inputFields: [
      { key: 'projectName', prompt: 'Project name' },
      { key: 'workingDir', prompt: 'Working directory (your code repo)', default: '.' },
      { key: 'baseBranch', prompt: 'Base branch (PRD branch will merge here)', default: 'main' },
    ],
  },
  'grill': {
    machine: grillMachine,
    description: 'Interview the user to build durable project context (Context.md) and architecture decisions (ADRs), via the /grill skill.',
    next: 'to-prd-issues',
    inputFields: [
      { key: 'projectName', prompt: 'Project name' },
      { key: 'workingDir', prompt: 'Working directory (your code repo)', default: '.' },
    ],
  },
  'to-prd-issues': {
    machine: toPrdIssuesMachine,
    description: 'Write a PRD from Context.md/ADRs and decompose it into issues (via /to-prd-issues, which also publishes them as GitLab work items), then create + push a PRD branch.',
    next: 'develop',
    inputFields: [
      { key: 'projectName', prompt: 'Project name' },
      { key: 'workingDir', prompt: 'Working directory (your code repo)', default: '.' },
      { key: 'baseBranch', prompt: 'Base branch (PRD branch will be created off this)', default: 'main' },
    ],
  },
  'develop': {
    machine: developMachine,
    description: 'Implement issues one by one via /tdd (red-green-refactor), review the diff, commit, and merge into the PRD branch (as a GitLab MR if a GitLab remote + GITLAB_TOKEN are detected, otherwise a direct git merge).',
    inputFields: [
      { key: 'issueDir', prompt: 'Issues directory', default: 'docs/issues/' },
      { key: 'prdBranch', prompt: 'PRD branch to branch issues off of', default: 'main' },
      { key: 'workingDir', prompt: 'Working directory (your code repo)', default: '.' },
      { key: 'baseBranch', prompt: 'Base branch (for the final PRD merge, if GitLab is configured)', default: 'main' },
    ],
  },
  'k8s-diagnose': {
    machine: k8sDiagnoseMachine,
    description: 'Diagnose problems in a Kubernetes cluster via read-only kubectl commands (get/describe/logs/events), never mutating cluster state, and write a report to docs/k8s-diagnosis/, via the /k8s-diagnose skill.',
    inputFields: [
      { key: 'workingDir', prompt: 'Working directory (where the docs/k8s-diagnosis report will be written)', default: '.' },
    ],
  },
};

/** Derives the next workflow's input fields that can be inferred from the previous one's final context. */
export function deriveNextInput(fromWorkflow: string, context: unknown): Record<string, unknown> {
  const ctx = context as Record<string, unknown> | undefined;
  if (!ctx) return {};
  if (fromWorkflow === 'grill') {
    return { projectName: ctx.projectName, workingDir: ctx.workingDir, contextRepos: ctx.contextRepos };
  }
  if (fromWorkflow === 'to-prd-issues') {
    return {
      issueDir: ctx.outputDir,
      prdBranch: ctx.prdBranch,
      workingDir: ctx.workingDir,
      baseBranch: ctx.baseBranch,
      contextRepos: ctx.contextRepos,
    };
  }
  return {};
}
