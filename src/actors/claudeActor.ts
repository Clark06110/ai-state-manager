import { spawn } from 'node:child_process';
import { CLAUDE_BIN } from './claudeBinary.js';
import type { StepOutput } from '../workflows/types.js';

export interface ClaudeOptions {
  timeoutMs?: number;
  cwd?: string;
}

// ANSI escape code stripper — PTY output includes terminal control sequences
const ANSI_RE = /[\x1b\x9b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><~]/g;
const stripAnsi = (s: string) => s.replace(ANSI_RE, '');

const SPIN_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

function startSpinner(): (() => void) | null {
  if (!process.stdout.isTTY) return null;
  let frame = 0;
  const id = setInterval(() => {
    process.stdout.write(`\r\x1b[2m${SPIN_FRAMES[frame++ % SPIN_FRAMES.length]} Claude is thinking...\x1b[0m`);
  }, 120);
  return () => {
    clearInterval(id);
    process.stdout.write('\r\x1b[K');
  };
}

/**
 * Linux direct spawn: OAuth creds are file-based (~/.claude/),
 * accessible from subprocesses without a TTY or keychain.
 * Run `docker compose run --rm -it login` once to authenticate.
 */
function spawnClaudeLinux(args: string[], options: ClaudeOptions): Promise<StepOutput> {
  return new Promise((resolve, reject) => {
    const { timeoutMs = 120_000, cwd = process.cwd() } = options;
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let settled = false;
    const stopSpin = startSpinner();

    const child = spawn(CLAUDE_BIN, args, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      stopSpin?.();
      child.kill('SIGTERM');
      reject(new Error(`claude timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk));
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stopSpin?.();
      reject(new Error(`spawn failed: ${err.message}`));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stopSpin?.();
      const stdout = Buffer.concat(stdoutChunks).toString('utf8').trim();
      const stderr = Buffer.concat(stderrChunks).toString('utf8').trim();
      const exitCode = code ?? -1;
      if (exitCode === 0) {
        resolve({ stdout, stderr, exitCode, completedAt: new Date().toISOString() });
      } else {
        reject(new Error(`claude exited ${exitCode}\nstderr: ${stderr}`));
      }
    });
  });
}

/**
 * Windows PTY mode: node-pty creates a pseudo-TTY so Windows Credential Manager
 * can be accessed for OAuth auth. Dynamic import so node-pty is optional on Linux.
 */
async function spawnClaudePty(args: string[], options: ClaudeOptions): Promise<StepOutput> {
  const { default: pty } = await import('node-pty');
  const { timeoutMs = 120_000, cwd = process.cwd() } = options;

  return new Promise((resolve, reject) => {
    let ptyOutput = '';
    let settled = false;
    const stopSpin = startSpinner();

    const term = pty.spawn(CLAUDE_BIN, args, {
      name: 'xterm-color',
      cols: 220,
      rows: 50,
      cwd,
      env: process.env as Record<string, string>,
    });

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      stopSpin?.();
      term.kill();
      reject(new Error(`claude timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    term.onData((data: string) => { ptyOutput += data; });
    term.onExit(({ exitCode }: { exitCode: number }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stopSpin?.();
      const stdout = stripAnsi(ptyOutput).trim();
      if (exitCode === 0) {
        resolve({ stdout, stderr: '', exitCode, completedAt: new Date().toISOString() });
      } else {
        reject(new Error(`claude exited ${exitCode}\noutput: ${stdout}`));
      }
    });
  });
}

/**
 * Spawn `claude --print <prompt>` using OAuth CLI auth only (no API key).
 * - Linux (Docker) → direct spawn, creds read from ~/.claude/ (file-based OAuth)
 * - Windows (dev)  → node-pty pseudo-TTY to access Windows Credential Manager
 */
export function spawnClaude(args: string[], options: ClaudeOptions = {}): Promise<StepOutput> {
  const argsWithFlag = [...args, '--dangerously-skip-permissions'];
  if (process.platform === 'linux') return spawnClaudeLinux(argsWithFlag, options);
  return spawnClaudePty(argsWithFlag, options);
}
