#!/usr/bin/env node
'use strict';

// Plain CommonJS on purpose — runs as `postinstall`, before any TypeScript build
// exists (a `git+https://...` install ships no `dist/`). Must never depend on it.

const fs = require('fs');
const path = require('path');

const SKILL_NAMES = ['grill', 'to-prd-issues', 'tdd', 'k8s-diagnose'];
const PACKAGE_ROOT = path.resolve(__dirname, '..');

/**
 * Copies `src` to `dest` unless `dest` already exists — never overwrites a possibly
 * user-customized file. Idempotent per file (not per skill), so a skill that was already
 * scaffolded still picks up newly added annex files (e.g. ADR-FORMAT.md, PATHS.md).
 */
function copyFileIfMissing(src, dest) {
  if (fs.existsSync(dest)) return false;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  return true;
}

function copySkills(targetDir) {
  const templatesDir = path.join(PACKAGE_ROOT, 'templates', 'skills');
  const copied = [];

  // Shared cross-skill reference (artifact locations) — copied once, alongside the skill dirs.
  const pathsSrc = path.join(templatesDir, 'PATHS.md');
  if (fs.existsSync(pathsSrc)) {
    copyFileIfMissing(pathsSrc, path.join(targetDir, '.claude', 'skills', 'PATHS.md'));
  }

  for (const name of SKILL_NAMES) {
    const srcDir = path.join(templatesDir, name);
    if (!fs.existsSync(srcDir)) continue;
    const destDir = path.join(targetDir, '.claude', 'skills', name);
    let copiedAny = false;
    for (const file of fs.readdirSync(srcDir)) {
      const srcFile = path.join(srcDir, file);
      if (!fs.statSync(srcFile).isFile()) continue;
      if (copyFileIfMissing(srcFile, path.join(destDir, file))) copiedAny = true;
    }
    if (copiedAny) copied.push(name);
  }
  return copied;
}

function main() {
  const targetDir = path.resolve(process.env.INIT_CWD || process.cwd());
  if (targetDir === PACKAGE_ROOT) {
    // Self-install (local dev of this repo, or a Dockerfile build stage `npm ci`) —
    // not a consumer installing this as a devDependency. Nothing to scaffold here.
    return;
  }
  const copied = copySkills(targetDir);
  if (copied.length > 0) {
    console.log(`[ai-state-manager] Scaffolded skills in ${targetDir}/.claude/skills/: ${copied.join(', ')}`);
  }
}

try {
  main();
} catch (err) {
  // Scaffolding is a convenience, not a hard requirement — never fail the consumer's install over it.
  console.warn(`[ai-state-manager] Skill scaffolding skipped: ${err.message}`);
}
