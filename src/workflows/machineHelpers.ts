import { assign } from 'xstate';

/**
 * Shared `onError` transition: records the error on context and moves to the
 * machine's `failed` final state. Every machine's context must expose `error`.
 */
export function failOnError<TContext extends { error: string | null }>() {
  return {
    target: 'failed' as const,
    actions: assign(({ event }: any) => ({ error: String(event.error ?? event.message ?? 'Unknown error') })) as any,
  };
}
