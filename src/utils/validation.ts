import { existsSync, statSync } from 'node:fs';
import { spawn } from 'node:child_process';

export class ValidationError extends Error {
  constructor(message: string, public hint?: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

/** Validate that a directory exists. */
export function validateWorkingDir(dir: string): void {
  if (!dir) throw new ValidationError('workingDir is empty', 'Set --input to include workingDir');
  if (!existsSync(dir)) throw new ValidationError(`Directory not found: ${dir}`, 'Check path and try again');
  if (!statSync(dir).isDirectory()) throw new ValidationError(`Not a directory: ${dir}`, 'Provide a directory path');
}

/** Validate that directory is a git repository with an origin remote. */
export function validateGitRepo(dir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('git', ['remote', 'get-url', 'origin'], { cwd: dir, stdio: 'pipe' });
    let output = '';
    proc.stdout.on('data', (d) => { output += d.toString(); });
    proc.on('close', (code) => {
      if (code === 0 && output.trim()) {
        resolve();
      } else {
        reject(new ValidationError(
          'Not a git repository or no origin remote',
          'Run: cd ' + dir + ' && git remote add origin <url>'
        ));
      }
    });
  });
}

/** Validate that a directory exists and is readable. */
export function validateIssueDir(dir: string): void {
  if (!dir) throw new ValidationError('issueDir is empty', 'Set --input to include issueDir');
  if (!existsSync(dir)) throw new ValidationError(`Issue directory not found: ${dir}`, `Create with: mkdir -p ${dir}`);
  if (!statSync(dir).isDirectory()) throw new ValidationError(`Not a directory: ${dir}`, 'Provide a directory path');
}
