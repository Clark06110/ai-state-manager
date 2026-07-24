import { spawn } from 'node:child_process';
import { fromPromise } from 'xstate';
import { CLAUDE_BIN } from './claudeBinary.js';

export interface InteractiveClaudeInput {
  /** e.g. "/grill demo" — the skill invocation, passed as claude's initial prompt argument. */
  prompt: string;
  cwd: string;
}

export interface InteractiveClaudeResult {
  exitCode: number;
  signal: NodeJS.Signals | null;
}

/**
 * Hands the terminal to `claude` for an interactive session (stdio inherited) so the
 * human converses directly with the skill (/grill, /to-prd-issues, /tdd) instead of
 * XState relaying turns one at a time via `--print`. Never rejects on a non-zero exit
 * or signal (Ctrl+C, /exit, a declined skill) — only a failed spawn (binary missing)
 * is a real error. Success is judged afterwards by the caller from artifacts on disk.
 */
export function spawnClaudeInteractive(input: InteractiveClaudeInput): Promise<InteractiveClaudeResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, [input.prompt, '--dangerously-skip-permissions'], {
      cwd: input.cwd,
      stdio: 'inherit',
      env: process.env,
    });
    child.on('error', (err) => reject(new Error(`spawn failed: ${err.message}`)));
    child.on('exit', (code, signal) => resolve({ exitCode: code ?? -1, signal }));
  });
}

export const interactiveClaudeActor = fromPromise<InteractiveClaudeResult, InteractiveClaudeInput>(
  ({ input }) => spawnClaudeInteractive(input)
);
