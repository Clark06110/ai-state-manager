import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { AnyMachineSnapshot } from 'xstate';
import { getRunDir } from '../utils/paths.js';

export interface RunMetadata {
  runId: string;
  workflowName: string;
  startedAt: string;
  updatedAt: string;
  status: 'running' | 'paused' | 'done' | 'failed';
}

export class SnapshotStore {
  private readonly runDir: string;

  constructor(runId: string) {
    this.runDir = getRunDir(runId);
    mkdirSync(this.runDir, { recursive: true });
  }

  saveSnapshot(snapshot: AnyMachineSnapshot): void {
    writeFileSync(join(this.runDir, 'snapshot.json'), JSON.stringify(snapshot, null, 2), 'utf8');
  }

  loadSnapshot(): AnyMachineSnapshot | null {
    const path = join(this.runDir, 'snapshot.json');
    if (!existsSync(path)) return null;
    return JSON.parse(readFileSync(path, 'utf8')) as AnyMachineSnapshot;
  }

  saveMetadata(meta: RunMetadata): void {
    writeFileSync(join(this.runDir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');
  }

  loadMetadata(): RunMetadata | null {
    const path = join(this.runDir, 'meta.json');
    if (!existsSync(path)) return null;
    return JSON.parse(readFileSync(path, 'utf8')) as RunMetadata;
  }
}
