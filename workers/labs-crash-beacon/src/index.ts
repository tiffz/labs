import { handleRequest, type Env as HandlerEnv } from './handler';
import type { CrashStore } from './store';

export { CrashStore } from './store';

export type Env = HandlerEnv & {
  CRASH_STORE: DurableObjectNamespace<CrashStore>;
};

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    // One global instance: every crash counts in one place.
    return handleRequest(request, env, () =>
      env.CRASH_STORE.get(env.CRASH_STORE.idFromName('global'))
    );
  },
} satisfies ExportedHandler<Env>;
