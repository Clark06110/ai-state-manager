import { join } from 'node:path';
import { homedir } from 'node:os';

const BASE_DIR = join(homedir(), '.ai-state-manager');

export const getBaseDir = () => BASE_DIR;
export const getRunDir = (runId: string) => join(BASE_DIR, 'runs', runId);
export const getRunsDir = () => join(BASE_DIR, 'runs');
export const getRegistryPath = () => join(BASE_DIR, 'registry.json');
