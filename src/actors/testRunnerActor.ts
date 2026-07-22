import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fromPromise } from 'xstate';

export interface RunTestSuiteInput {
  cwd: string;
}

export interface RunTestSuiteResult {
  passed: boolean;
  command: string;
  output: string;
}

function detectTestCommand(cwd: string): string | null {
  if (existsSync(join(cwd, 'package.json'))) return 'npm test';
  if (existsSync(join(cwd, 'pytest.ini')) || existsSync(join(cwd, 'pyproject.toml'))) return 'pytest';
  if (existsSync(join(cwd, 'go.mod'))) return 'go test ./...';
  return null;
}

/**
 * Independently re-runs the real test suite instead of trusting the /tdd session's own
 * self-report — this is what actually verifies "green" rather than an LLM re-reading its
 * own diff (the old behavior in develop.machine.ts).
 */
export const runTestSuiteActor = fromPromise<RunTestSuiteResult, RunTestSuiteInput>(
  async ({ input }) => {
    const command = detectTestCommand(input.cwd);
    if (!command) {
      throw new Error(
        `Could not detect a test command in ${input.cwd} (looked for package.json, pytest.ini/pyproject.toml, go.mod).`
      );
    }
    try {
      const output = execSync(command, { cwd: input.cwd, encoding: 'utf8', stdio: 'pipe' });
      return { passed: true, command, output };
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; message?: string };
      const output = [e.stdout, e.stderr].filter(Boolean).join('\n') || String(e.message ?? err);
      return { passed: false, command, output };
    }
  }
);
