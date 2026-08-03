import { ReadStream } from 'node:tty';
import { createInterface } from 'node:readline/promises';

export interface MenuItem {
  label: string;
  hint?: string;
  value: string;
}

const ESC   = '\x1b';
const RESET = `${ESC}[0m`;
const BOLD  = `${ESC}[1m`;
const DIM   = `${ESC}[2m`;
const YEL   = `${ESC}[33m`;
const GRN   = `${ESC}[32m`;
const HIDE  = `${ESC}[?25l`;
const SHOW  = `${ESC}[?25h`;
const UP    = (n: number) => `${ESC}[${n}A`;
const CLEAR_DOWN = `${ESC}[0J`;

/**
 * Interactive arrow-key menu. Returns the selected item's `value`.
 * Falls back to numbered/named input when stdin is not a TTY.
 */
export async function selectMenu(title: string, items: MenuItem[]): Promise<string> {
  if (!process.stdin.isTTY) return fallbackSelect(title, items);

  return new Promise((resolve) => {
    let cursor = 0;
    const tty = process.stdin as ReadStream;
    // leading \n + title + N items + trailing \n = N+3 lines
    const lineCount = items.length + 3;
    let firstRender = true;

    const render = () => {
      if (!firstRender) {
        process.stdout.write(UP(lineCount) + CLEAR_DOWN);
      }
      firstRender = false;

      process.stdout.write(`\n${BOLD}${title}${RESET}\n`);
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const hint = it.hint ? `  ${DIM}${it.hint}${RESET}` : '';
        if (i === cursor) {
          process.stdout.write(`  ${YEL}${BOLD}❯ ${it.label}${RESET}${hint}\n`);
        } else {
          process.stdout.write(`    ${DIM}${it.label}${RESET}${hint}\n`);
        }
      }
      process.stdout.write('\n');
    };

    process.stdout.write(HIDE);
    render();

    const savedRaw = tty.isRaw;
    tty.setRawMode(true);
    tty.resume();
    tty.setEncoding('utf8');

    const onKey = (key: string) => {
      if (key === `${ESC}[A` || key === 'k') {       // ↑
        if (cursor > 0) { cursor--; render(); }
      } else if (key === `${ESC}[B` || key === 'j') { // ↓
        if (cursor < items.length - 1) { cursor++; render(); }
      } else if (key === '\r' || key === '\n') {       // Enter
        tty.removeListener('data', onKey);
        if (!savedRaw) tty.setRawMode(false);
        process.stdout.write(SHOW);
        process.stdout.write(`  ${GRN}${BOLD}✔${RESET} ${items[cursor].label}\n\n`);
        resolve(items[cursor].value);
      } else if (key === '\x03') {                     // Ctrl+C
        process.stdout.write(SHOW);
        process.exit(0);
      }
    };

    tty.on('data', onKey);
  });
}

async function fallbackSelect(title: string, items: MenuItem[]): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log(`\n${title}`);
    items.forEach((it, i) =>
      console.log(`  ${i + 1}. ${it.label}${it.hint ? `  — ${it.hint}` : ''}`)
    );
    while (true) {
      const answer = (await rl.question('Choice: ')).trim();
      const byIndex = items[Number(answer) - 1];
      const byValue = items.find((it) => it.value === answer || it.label === answer);
      const found = byIndex ?? byValue;
      if (found) return found.value;
      console.log(`Invalid. Enter 1–${items.length} or a name.`);
    }
  } finally {
    rl.close();
  }
}

/**
 * Numbered multi-select — types comma-separated indices (or "all"), re-prompts until at
 * least one valid item is chosen. No raw-mode checkbox UI: picking a handful of repos
 * doesn't warrant one, this just reuses the same plain-text style as `fallbackSelect`.
 */
export async function selectMultiple(title: string, items: MenuItem[]): Promise<string[]> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log(`\n${title}`);
    items.forEach((it, i) =>
      console.log(`  ${i + 1}. ${it.label}${it.hint ? `  — ${it.hint}` : ''}`)
    );
    while (true) {
      const answer = (await rl.question('Choice(s) (comma-separated, or "all"): ')).trim();
      if (answer.toLowerCase() === 'all') return items.map((it) => it.value);
      const values = answer
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => items[Number(s) - 1])
        .filter((it): it is MenuItem => it !== undefined)
        .map((it) => it.value);
      if (values.length > 0) return values;
      console.log(`Invalid. Enter one or more of 1–${items.length} separated by commas, or "all".`);
    }
  } finally {
    rl.close();
  }
}
