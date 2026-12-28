import { RuntimeLoadError, sessionError } from "./node/errors.js";
import {
  abortable,
  loadRemoteRuntime,
  type RuntimeLoaderOptions,
  runtimeOrigin,
} from "./node/loader.js";
import type { RemoteRuntimeManifest } from "./runtime/contract.js";
import type {
  ConnectionRuntime,
  ExecutionRuntime,
  FlowTestExecution,
  RunFlowTestInput,
  RuntimeActivity,
} from "./runtime/types.js";

export { type RuntimeLoadCode, RuntimeLoadError } from "./node/errors.js";

export interface NodeSession {
  scope: string;
  getAccessToken(): Promise<string>;
}
export interface CreateNodeClientOptions extends RuntimeLoaderOptions {
  /** The frontend module executes with full process privileges, not in a sandbox. */
  trustRemoteCode: true;
  session: NodeSession;
  activity?: RuntimeActivity;
  pollIntervalMs?: number;
}
export interface NodeClient {
  readonly connections: ConnectionRuntime;
  readonly executions: ExecutionRuntime & {
    runFlowTest(input: RunFlowTestInput): Promise<FlowTestExecution>;
  };
  readonly sessionScope: string;
  /** Acquires and pins the latest compatible frontend artifact for this session. */
  runtimeInfo(): Promise<RemoteRuntimeManifest>;
  setSession(session: NodeSession): void;
  dispose(): void;
}

/** Thin frontend-runtime loader/host. Business logic is never imported from npm. */
export const createNodeClient = (
  options: CreateNodeClientOptions,
): NodeClient => {
  if (options.trustRemoteCode !== true)
    throw new Error(
      "Explicit trustRemoteCode: true is required for frontend-delivered Node code.",
    );
  runtimeOrigin(options);
  let session = { ...options.session };
  let disposed = false;
  const validateSession = (next: NodeSession) => {
    if (typeof next.scope !== "string" || !next.scope.trim())
      throw new Error("Provide a non-empty native session scope.");
  };
  validateSession(session);

  const open = () => {
    let live = true;
    const abort = new AbortController();
    const listeners = new Set<() => void>();
    let runtime: ExecutionRuntime | undefined;
    let manifest: RemoteRuntimeManifest | undefined;
    let pending: Promise<ExecutionRuntime> | undefined;
    const assertLive = () => {
      if (disposed || !live) throw sessionError(disposed);
    };
    const acquire = (): Promise<ExecutionRuntime> => {
      assertLive();
      if (pending) return pending;
      const load = async () => {
        const artifact = await abortable(
          loadRemoteRuntime(options, abort.signal),
          abort.signal,
        );
        assertLive();
        const starting = Promise.resolve(
          artifact.module.createRuntime({
            prismaticUrl: options.prismaticUrl,
            getAccessToken: async () => {
              assertLive();
              const token = await session.getAccessToken();
              assertLive();
              return token;
            },
            fetch: options.fetch ?? globalThis.fetch,
            session: {
              assertLive,
              onRevoke: (listener) => {
                if (!live) {
                  listener();
                  return undefined;
                }
                listeners.add(listener);
                return () => {
                  listeners.delete(listener);
                };
              },
            },
            activity: options.activity,
            pollIntervalMs: options.pollIntervalMs,
          }),
        );
        const loaded = await abortable(starting, abort.signal, (late) =>
          late?.[Symbol.dispose]?.(),
        );
        if (!loaded || typeof loaded !== "object")
          throw new RuntimeLoadError(
            "SOLIS_RUNTIME_INCOMPATIBLE",
            "Frontend runtime did not provide the execution contract.",
          );
        try {
          assertLive();
        } catch (error) {
          loaded[Symbol.dispose]?.();
          throw error;
        }
        for (const method of [
          "list",
          "get",
          "steps",
          "sections",
          "logs",
          "payload",
        ] as const)
          if (typeof loaded[method] !== "function") {
            loaded[Symbol.dispose]?.();
            throw new RuntimeLoadError(
              "SOLIS_RUNTIME_INCOMPATIBLE",
              "Frontend runtime did not provide the execution contract.",
            );
          }
        if (typeof loaded[Symbol.dispose] !== "function")
          throw new RuntimeLoadError(
            "SOLIS_RUNTIME_INCOMPATIBLE",
            "Frontend runtime must support session disposal.",
          );
        runtime = loaded;
        manifest = artifact.manifest;
        return loaded;
      };
      pending = load().catch((error) => {
        pending = undefined;
        assertLive();
        throw error;
      });
      return pending;
    };
    const releaseValue = (value: unknown) => {
      if (
        value &&
        typeof value === "object" &&
        Symbol.dispose in value &&
        typeof value[Symbol.dispose] === "function"
      )
        (value as Disposable)[Symbol.dispose]();
    };
    const invoke = async <T>(
      operation: (runtime: ExecutionRuntime) => Promise<T>,
    ): Promise<T> => {
      assertLive();
      try {
        const value = await abortable(
          operation(await acquire()),
          abort.signal,
          releaseValue,
        );
        try {
          assertLive();
        } catch (error) {
          releaseValue(value);
          throw error;
        }
        return value;
      } catch (error) {
        assertLive();
        throw error;
      }
    };
    const revoke = () => {
      if (!live) return;
      live = false;
      abort.abort();
      for (const listener of [...listeners]) {
        try {
          listener();
        } catch {
          /* Release the rest even if a runtime teardown fails. */
        }
      }
      listeners.clear();
      try {
        runtime?.[Symbol.dispose]();
      } catch {
        /* Session revocation is unconditional. */
      }
      runtime = undefined;
      pending = undefined;
      manifest = undefined;
    };
    const api: NodeClient["executions"] = {
      runFlowTest: (input) =>
        invoke((runtime) => {
          if (
            !manifest?.capabilities.includes("flowTests") ||
            typeof runtime.runFlowTest !== "function"
          )
            throw new RuntimeLoadError(
              "SOLIS_RUNTIME_INCOMPATIBLE",
              "This frontend runtime does not support flow tests.",
            );
          return runtime.runFlowTest(input);
        }),
      list: (input) => invoke((runtime) => runtime.list(input)),
      get: (input) => invoke((runtime) => runtime.get(input)),
      steps: (input) => invoke((runtime) => runtime.steps(input)),
      sections: (input) => invoke((runtime) => runtime.sections(input)),
      logs: (input) =>
        invoke((runtime) => {
          if (
            input.newestFirst &&
            !manifest?.capabilities.includes("recentExecutionLogs")
          )
            throw new RuntimeLoadError(
              "SOLIS_RUNTIME_INCOMPATIBLE",
              "This frontend runtime does not support recent execution logs.",
            );
          return runtime.logs(input);
        }),
      payload: (input) => invoke((runtime) => runtime.payload(input)),
      [Symbol.dispose]: revoke,
    };
    const connectionApi = <T>(
      operation: (connections: ConnectionRuntime) => Promise<T>,
    ): Promise<T> =>
      invoke((runtime) => {
        if (
          !manifest?.capabilities.includes("connections") ||
          !runtime.connections ||
          !["list", "get", "authorize"].every(
            (method) =>
              typeof runtime.connections?.[
                method as keyof ConnectionRuntime
              ] === "function",
          )
        )
          throw new RuntimeLoadError(
            "SOLIS_RUNTIME_INCOMPATIBLE",
            "This frontend runtime does not support connections.",
          );
        return operation(runtime.connections);
      });
    const connections: ConnectionRuntime = {
      list: (input) => connectionApi((api) => api.list(input)),
      get: (input) => connectionApi((api) => api.get(input)),
      authorize: (input) => connectionApi((api) => api.authorize(input)),
    };
    return {
      api,
      connections,
      revoke,
      info: async () => {
        await acquire();
        assertLive();
        if (!manifest)
          throw new RuntimeLoadError(
            "SOLIS_RUNTIME_LOAD_FAILED",
            "Runtime acquisition produced no manifest.",
          );
        return manifest;
      },
    };
  };
  let current = open();
  return {
    get connections() {
      return current.connections;
    },
    get executions() {
      return current.api;
    },
    get sessionScope() {
      return session.scope;
    },
    runtimeInfo: () => current.info(),
    setSession(next) {
      if (disposed) throw sessionError(true);
      validateSession(next);
      const changed = next.scope !== session.scope;
      if (changed) current.revoke();
      session = { ...next };
      if (changed) current = open();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      current.revoke();
      session = {
        scope: session.scope,
        getAccessToken: async () => {
          throw sessionError(true);
        },
      };
    },
  };
};
