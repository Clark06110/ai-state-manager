#!/usr/bin/env node
// Load GITLAB_TOKEN/GH_TOKEN (and anything else) from the target project's own .env —
// lets `ai-sm` run natively as a devDependency inside any repo without Docker's
// env passthrough. No-op if there's no .env in the current working directory.
try {
  process.loadEnvFile();
} catch {
  /* no .env in cwd — fine, tokens can still come from the real environment or --input */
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

try {
  await program.parseAsync(process.argv);
} catch (err) {
  console.error('[ERR]', err instanceof Error ? err.message : String(err));
  process.exit(1);
}
