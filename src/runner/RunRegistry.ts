import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { getRegistryPath } from '../utils/paths.js';
import type { RunMetadata } from './SnapshotStore.js';

export class RunRegistry {
  private readonly registryPath: string;

  constructor() {
    this.registryPath = getRegistryPath();
    mkdirSync(dirname(this.registryPath), { recursive: true });
  }

  private load(): RunMetadata[] {
    if (!existsSync(this.registryPath)) return [];
    return JSON.parse(readFileSync(this.registryPath, 'utf8')) as RunMetadata[];
  }

  private save(entries: RunMetadata[]): void {
    writeFileSync(this.registryPath, JSON.stringify(entries, null, 2), 'utf8');
  }

  register(meta: RunMetadata): void {
    const entries = this.load();
    entries.push(meta);
    this.save(entries);
  }

  get(runId: string): RunMetadata | undefined {
    return this.load().find((e) => e.runId === runId);
  }

  update(runId: string, changes: Partial<RunMetadata>): void {
    const entries = this.load().map((e) => (e.runId === runId ? { ...e, ...changes } : e));
    this.save(entries);
  }

  list(status?: RunMetadata['status']): RunMetadata[] {
    const entries = this.load();
    return status ? entries.filter((e) => e.status === status) : entries;
  }

  latest(): RunMetadata | undefined {
    return this.load().at(-1);
  }
}
