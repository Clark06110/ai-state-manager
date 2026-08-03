import { join } from 'node:path';

/**
 * Single source of truth for where /grill, /to-prd-issues, /tdd, and /k8s-diagnose read
 * and write durable project artifacts in the target repo. Mirrors `templates/skills/PATHS.md`
 * — keep both in sync.
 */
export const getContextPath = (workingDir: string) => join(workingDir, 'docs', 'Context.md');
export const getAdrDir = (workingDir: string) => join(workingDir, 'docs', 'adr');
export const getPrdPath = (workingDir: string, slug: string) => join(workingDir, 'docs', 'prd', `${slug}.prd.md`);
export const getIssuesDir = (workingDir: string) => join(workingDir, 'docs', 'issues');
export const getK8sDiagnosisDir = (workingDir: string) => join(workingDir, 'docs', 'k8s-diagnosis');
