import { createWebSocketInspector } from '@statelyai/inspect';
import { createInspectorServer } from '@statelyai/inspect/server';
import type { InspectionEvent, Observer } from 'xstate';

export const DEFAULT_INSPECTOR_PORT = 4444;

/**
 * Starts the local bridge server (HTTP + WebSocket) that embeds the Stately inspector UI
 * in an iframe and relays events to it. Returns the URL to open in a browser —
 * NOT stately.ai/inspect directly, that page expects postMessage from this bridge page.
 */
export function startInspector(port: number = DEFAULT_INSPECTOR_PORT): string {
  createInspectorServer({ port, autoOpen: false });
  return `http://localhost:${port}`;
}

/** Builds the `inspect` observer passed to `createActor`. Call `startInspector` first with the same port. */
export function createInspectFn(port: number = DEFAULT_INSPECTOR_PORT): Observer<InspectionEvent> {
  return createWebSocketInspector({ url: `ws://localhost:${port}` }).inspect;
}
