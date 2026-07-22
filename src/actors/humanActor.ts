import { createInterface } from 'node:readline';
import { fromPromise } from 'xstate';
import { output } from '../cli/output.js';

export interface HumanActorInput {
  prompt: string;
  multiline?: boolean;
}

/**
 * Reads a response from stdin. `multiline: true` reads until a line containing
 * only "." (sentinel), otherwise resolves on the first line.
 */
export const humanActor = fromPromise<string, HumanActorInput>(({ input }) => {
  return new Promise((resolve) => {
    const { prompt, multiline = false } = input;

    process.stdin.resume();
    while (process.stdin.readableLength > 0) process.stdin.read();
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: process.stdin.isTTY ?? false,
    });

    output.human(prompt);
    if (multiline) console.log(`${'\x1b[2m'}  (end with a line containing only ".")${'\x1b[0m'}`);

    const lines: string[] = [];
    let settled = false;
    const safeResolve = (value: string) => {
      if (settled) return;
      settled = true;
      rl.close();
      resolve(value);
    };

    rl.on('line', (line) => {
      if (!multiline) {
        safeResolve(line);
        return;
      }
      if (line.trim() === '.') {
        safeResolve(lines.join('\n'));
        return;
      }
      lines.push(line);
    });

    rl.on('close', () => {
      safeResolve(lines.join('\n'));
    });
  });
});
