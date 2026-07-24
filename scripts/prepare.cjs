#!/usr/bin/env node
'use strict';

// Runs on `npm install` for the root project, and automatically for a `git+https://...`
// dependency (npm's documented mechanism for git deps that ship no prebuilt `dist/`,
// since this repo's `dist/` is gitignored). Skips silently when there's nothing to
// build from (e.g. the Dockerfile runtime stage, which only copies package.json before
// `npm ci` and gets `dist/` from the builder stage instead).

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const PACKAGE_ROOT = path.resolve(__dirname, '..');

function main() {
  const srcDir = path.join(PACKAGE_ROOT, 'src');
  const tsconfig = path.join(PACKAGE_ROOT, 'tsconfig.json');
  if (!fs.existsSync(srcDir) || !fs.existsSync(tsconfig)) return;

  const localTsc = path.join(PACKAGE_ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc');
  const tscCmd = fs.existsSync(localTsc) ? `"${localTsc}"` : 'tsc';
  execSync(tscCmd, { cwd: PACKAGE_ROOT, stdio: 'inherit' });
}

main();
