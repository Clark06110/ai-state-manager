#!/usr/bin/env node
// Load env files from the target project's own working directory — lets `ai-sm` run
// natively as a devDependency inside any repo without Docker's env passthrough.
// `.env-dev` is the convention for a local, gitignored GITLAB_TOKEN (a PAT): it's what
// the /to-prd-issues skill uses (via `glab`) to create GitLab work items, and what
// `develop`'s Merge Request flow uses. Both files are optional — no-op if absent.
for (const file of ['.env', '.env-dev']) {
  try {
    process.loadEnvFile(file);
  } catch {
    /* not present — fine, tokens can still come from the real environment or --input */
  }
}

import { program } from 'commander';
import { startCommand } from './cli/commands/start.js';
import { statusCommand } from './cli/commands/status.js';
import { resumeCommand } from './cli/commands/resume.js';
import { listCommand } from './cli/commands/list.js';
import { workflowsCommand } from './cli/commands/workflows.js';
import { runCommand } from './cli/commands/run.js';
import { initCommand } from './cli/commands/init.js';

program
  .name('ai-sm')
  .description('Dev workflows as XState v5 machines powered by claude CLI')
  .version('0.1.0');

program
  .command('run')
  .description('Interactive orchestrator — choose workflows and navigate the pipeline from the XState inspector')
  .option('--inspect [port]', 'Enable XState inspector (default port: 4444)')
  .action(runCommand);

program
  .command('init [workingDir]')
  .description('Scaffold the /grill, /to-prd-issues, /tdd skills into a repo\'s .claude/skills/')
  .option('--force', 'Overwrite existing skill files')
  .action(initCommand);

program
  .command('workflows')
  .description('List available workflows')
  .action(workflowsCommand);

program
  .command('start <workflow>')
  .description('Start a workflow by name')
  .option('--input <json>', 'JSON input for the workflow', '{}')
  .option('--inspect [port]', 'Enable XState inspector (default port: 4444)')
  .action(startCommand);

program
  .command('status [runId]')
  .description('Show status of a run (most recent if omitted)')
  .action(statusCommand);

program
  .command('resume <runId>')
  .description('Resume a paused workflow run')
  .action(resumeCommand);

program
  .command('list')
  .description('List all workflow runs')
  .option('--status <filter>', 'Filter: running|paused|done|failed')
  .action(listCommand);

async function main(): Promise<void> {
  try {
    await program.parseAsync(process.argv);
  } catch (err) {
    console.error('[ERR]', err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}

void main();
