import { execSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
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

function has(cwd: string, name: string): boolean {
  return existsSync(join(cwd, name));
}

function hasFileWithExtension(cwd: string, ext: string): boolean {
  try {
    return readdirSync(cwd).some((f) => f.endsWith(ext));
  } catch {
    return false;
  }
}

// Wrapper scripts (mvnw/gradlew) are committed executable in the vast majority of repos that
// have them — prefer the pinned wrapper version over whatever `mvn`/`gradle` is on PATH.
function detectTestCommand(cwd: string): string | null {
  if (has(cwd, 'package.json')) return 'npm test';
  if (has(cwd, 'pytest.ini') || has(cwd, 'pyproject.toml')) return 'pytest';
  if (has(cwd, 'go.mod')) return 'go test ./...';
  if (has(cwd, 'Cargo.toml')) return 'cargo test';
  if (has(cwd, 'pom.xml')) return has(cwd, 'mvnw') ? './mvnw test' : 'mvn test';
  if (has(cwd, 'build.gradle') || has(cwd, 'build.gradle.kts')) return has(cwd, 'gradlew') ? './gradlew test' : 'gradle test';
  if (has(cwd, 'Gemfile')) return 'bundle exec rspec';
  if (has(cwd, 'composer.json')) return 'composer test';
  if (hasFileWithExtension(cwd, '.csproj') || hasFileWithExtension(cwd, '.sln')) return 'dotnet test';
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
        `Could not detect a test command in ${input.cwd} (looked for package.json, pytest.ini/pyproject.toml, go.mod, Cargo.toml, pom.xml, build.gradle(.kts), Gemfile, composer.json, *.csproj/*.sln).`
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
