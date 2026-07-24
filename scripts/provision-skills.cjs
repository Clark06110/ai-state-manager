#!/usr/bin/env node
'use strict';

// Plain CommonJS on purpose — runs as `postinstall`, before any TypeScript build
// exists (a `git+https://...` install ships no `dist/`). Must never depend on it.

const fs = require('fs');
const path = require('path');

const SKILL_NAMES = ['grill', 'to-prd-issues', 'tdd'];
const PACKAGE_ROOT = path.resolve(__dirname, '..');

function copySkills(targetDir) {
  const templatesDir = path.join(PACKAGE_ROOT, 'templates', 'skills');
  const copied = [];
  for (const name of SKILL_NAMES) {
    const srcFile = path.join(templatesDir, name, 'SKILL.md');
    if (!fs.existsSync(srcFile)) continue;
    const destDir = path.join(targetDir, '.claude', 'skills', name);
    const destFile = path.join(destDir, 'SKILL.md');
    if (fs.existsSync(destFile)) continue; // never overwrite a possibly user-customized skill
    fs.mkdirSync(destDir, { recursive: true });
    fs.copyFileSync(srcFile, destFile);
    copied.push(name);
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
