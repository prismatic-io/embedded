import type {
  ExecutionRuntime,
  RuntimeActivity,
  RuntimeSession,
} from "./types.js";

/** Versioned independently from the existing iframe's rc-1 wire protocol. */
export const RUNTIME_HOST_ABI = 1;
export const RUNTIME_CONTRACT = 1;
export const RUNTIME_MANIFEST_PATH = "/headless/runtime/v1/manifest.json";

export interface RemoteRuntimeManifest {
  host: 1;
  contract: 1;
  capabilities: readonly string[];
  sha256: string;
  module: string;
}

/** Generic host capabilities only. The deployed module owns platform requests and rules. */
export interface RemoteRuntimeHost {
  prismaticUrl: string;
  getAccessToken(): Promise<string>;
  fetch: typeof globalThis.fetch;
  session: RuntimeSession;
  activity?: RuntimeActivity;
  pollIntervalMs?: number;
}

export interface RemoteRuntimeModule {
  host: 1;
  contract: 1;
  capabilities: readonly string[];
  createRuntime(
    host: RemoteRuntimeHost,
  ): ExecutionRuntime | Promise<ExecutionRuntime>;
}
