const A = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  yellow: '\x1b[33m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  cyan: '\x1b[36m',
};

export const output = {
  info:    (msg: string) => console.log(`${A.cyan}[INFO]${A.reset} ${msg}`),
  success: (msg: string) => console.log(`${A.green}[OK]${A.reset}   ${msg}`),
  error:   (msg: string) => console.error(`${A.red}[ERR]${A.reset}  ${msg}`),
  warn:    (msg: string) => console.warn(`${A.yellow}[WARN]${A.reset} ${msg}`),
  /** Human-input prompt — yellow bold, visually distinct from AI output. */
  human:   (msg: string) => console.log(`\n${A.yellow}${A.bold}▶ ${msg}${A.reset}`),
  /** Dim output line for secondary/AI-generated content. */
  ai:      (msg: string) => console.log(`${A.dim}  ${msg}${A.reset}`),
  line:    ()            => console.log(`${A.dim}${'─'.repeat(50)}${A.reset}`),
  kv:      (key: string, value: string) => console.log(`  ${A.bold}${key.padEnd(20)}${A.reset}${value}`),
};
