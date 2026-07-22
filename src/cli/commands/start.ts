import { createInterface } from 'node:readline/promises';
import { workflowRegistry, deriveNextInput, type WorkflowEntry } from '../../workflows/index.js';
import { startWorkflow } from '../../runner/WorkflowRunner.js';
import { SnapshotStore } from '../../runner/SnapshotStore.js';
import { startInspector, createInspectFn, DEFAULT_INSPECTOR_PORT } from '../../inspector/index.js';
import { output } from '../output.js';

async function askLine(prompt: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(prompt);
  } finally {
    rl.close();
  }
}

/** Prompts for the workflow-specific input fields that can't be inferred from the previous run's context. */
async function fillMissingInput(workflowName: string, derived: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (workflowName === 'to-prd-issues') {
    const baseBranch = await askLine('Base branch (PRD branch will be created off this) [main]: ');
    const remoteUrl = await askLine('GitLab/GitHub repo URL (leave empty to skip remote issues): ');
    const gitlabToken = await askLine('GitLab Personal Access Token (scope: api, leave empty to enter later): ');
    return {
      ...derived,
      baseBranch: baseBranch.trim() || 'main',
      remoteUrl: remoteUrl.trim(),
      gitlabToken: gitlabToken.trim(),
    };
  }
  return derived;
}

export async function startCommand(
  workflowName: string,
  options: { input: string; inspect?: string | boolean }
): Promise<void> {
  let currentName: string | undefined = workflowName;
  let currentInput: Record<string, unknown>;
  try {
    currentInput = JSON.parse(options.input) as Record<string, unknown>;
  } catch {
    output.error('--input must be valid JSON');
    process.exit(1);
  }

  let inspect: ReturnType<typeof createInspectFn> | undefined;
  if (options.inspect !== undefined) {
    const port = typeof options.inspect === 'string' ? Number(options.inspect) : DEFAULT_INSPECTOR_PORT;
    const url = startInspector(port);
    output.info(`XState Inspector: ${url}`);
    inspect = createInspectFn(port);
  }

  while (currentName) {
    const entry: WorkflowEntry | undefined = workflowRegistry[currentName];
    if (!entry) {
      output.error(`Unknown workflow: "${currentName}". Available: ${Object.keys(workflowRegistry).join(', ')}`);
      process.exit(1);
    }

    output.info(`Starting workflow "${currentName}"...`);
    const runId = await startWorkflow(entry.machine, currentName, currentInput, inspect);
    output.success(`Done. Run ID: ${runId}`);

    const meta = new SnapshotStore(runId).loadMetadata();
    const snapshot = new SnapshotStore(runId).loadSnapshot();

    if (!entry.next || meta?.status !== 'done') break;

    const answer = await askLine(`\nChain into the next workflow "${entry.next}"? [Y/n] `);
    if (answer.trim().toLowerCase().startsWith('n')) break;

    const derived = deriveNextInput(currentName, snapshot?.context);
    currentInput = await fillMissingInput(entry.next, derived);
    currentName = entry.next;
  }
}
