import { execSync } from 'node:child_process';

// node-pty on Windows requires the full binary path (doesn't PATH-search like child_process.spawn)
function resolveBinary(name: string): string {
  const cmd = process.platform === 'win32' ? `where ${name}` : `which ${name}`;
  try {
    return execSync(cmd, { encoding: 'utf8' }).split('\n')[0].trim();
  } catch {
    throw new Error(`${name} not found on PATH`);
  }
}

export const CLAUDE_BIN = resolveBinary('claude');
