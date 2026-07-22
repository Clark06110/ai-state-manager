import { createActor } from 'xstate';
import { orchestratorMachine } from '../../workflows/orchestrator.machine.js';
import { startInspector, createInspectFn, DEFAULT_INSPECTOR_PORT } from '../../inspector/index.js';
import { output } from '../output.js';

export async function runCommand(options: { inspect?: string | boolean }): Promise<void> {
  let inspectFn: ReturnType<typeof createInspectFn> | undefined;

  if (options.inspect !== undefined) {
    const port = typeof options.inspect === 'string' ? Number(options.inspect) : DEFAULT_INSPECTOR_PORT;
    const url = startInspector(port);
    output.info(`XState Inspector: ${url}`);
    inspectFn = createInspectFn(port);
  }

  const actor = createActor(orchestratorMachine, {
    input: { inspect: inspectFn },
    ...(inspectFn ? { inspect: inspectFn } : {}),
  });

  await new Promise<void>((resolve) => {
    actor.subscribe((snapshot) => {
      if (snapshot.status !== 'active') resolve();
    });
    actor.start();
  });
}
