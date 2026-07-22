import { basename } from 'node:path';
import { slugify } from './utils.js';

export interface IssueEntry {
  filename: string;
  id: string;
  title: string;
  content: string;
  status: 'open' | 'in_progress' | 'done';
}

/** Parses the `id`/`title`/`status` frontmatter fields shared by every issue markdown file. */
export function parseIssueFile(filename: string, raw: string): IssueEntry {
  const fmMatch = raw.match(/^---\n([\s\S]*?)\n---/);
  const fm = fmMatch ? fmMatch[1] : raw;
  const idMatch = fm.match(/^id:\s*"?([^"\n]+?)"?\s*$/m);
  const titleMatch = fm.match(/^title:\s*"?([^"\n]+?)"?\s*$/m);
  const statusMatch = fm.match(/^status:\s*"?([^"\n]+?)"?\s*$/m);
  const id = idMatch ? idMatch[1].trim() : '000';
  const title = titleMatch ? titleMatch[1].trim() : 'untitled';
  const status = (statusMatch ? statusMatch[1].trim() : 'open') as IssueEntry['status'];
  return { filename, id, title, content: raw, status };
}

/** Splits a `<<<ISSUE>>> ... <<<END>>>` decomposition response into individual issue entries. */
export function parseIssueBlocks(raw: string): IssueEntry[] {
  return raw
    .split('<<<ISSUE>>>')
    .map((b) => b.trim())
    .filter(Boolean)
    .map((block) => {
      const content = block.replace(/<<<END>>>\s*$/, '').trim();
      const entry = parseIssueFile('', content);
      return { ...entry, filename: `${entry.id}-${slugify(entry.title)}.md` };
    });
}

/** Rewrites a single top-level frontmatter field in place, inserting it if absent. */
export function updateFrontmatterField(content: string, field: string, value: string): string {
  const fieldRe = new RegExp(`^(${field}:\\s*).*$`, 'm');
  if (fieldRe.test(content)) {
    return content.replace(fieldRe, `$1${value}`);
  }
  return content.replace(/^---\n/, `---\n${field}: ${value}\n`);
}

function stripPrdSuffix(path: string): string {
  return basename(path).replace(/\.prd\.md$/i, '').replace(/\.md$/i, '');
}

/** e.g. "acme-checkout.prd.md" → "ACME-CHECKOUT" (used to prefix issue IDs). */
export function extractProjectCode(prdPath: string): string {
  return stripPrdSuffix(prdPath).toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** e.g. "acme-checkout.prd.md" → "acme-checkout" (used for branch/project naming). */
export function extractProjectSlug(prdPath: string): string {
  return stripPrdSuffix(prdPath) || 'project';
}
