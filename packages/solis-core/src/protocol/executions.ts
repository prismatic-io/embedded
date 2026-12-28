/** Read-only execution debugging. All IDs and pagination cursors are opaque. */
export interface ExecutionOperationError extends Error {
  code:
    | "PRISMATIC_EXECUTION_NOT_FOUND"
    | "PRISMATIC_EXECUTION_FORBIDDEN"
    | "PRISMATIC_EXECUTION_INVALID"
    | "PRISMATIC_SESSION_REVOKED"
    | "PRISMATIC_PROTOCOL_MISMATCH"
    | "PRISMATIC_ACTION_DISPOSED"
    | "PRISMATIC_ACTION_BUSY"
    | "PRISMATIC_UNKNOWN";
}

export interface ExecutionPageInput {
  cursor?: string;
  /** Defaults to 50; maximum 100. */
  pageSize?: number;
}

export interface ExecutionPage<T> {
  items: T[];
  nextCursor: string | null;
}

/**
 * Frame-owned observation. Poll only while state is observed. Cancel on session
 * revocation. Emit complete page snapshots, not deltas. Hosts cancel readers and
 * dispose targets on release; hosts do not poll.
 */
export interface ExecutionObservation<T> {
  state(): ReadableStream<T>;
}

export type ExecutionStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "canceling"
  | "canceled"
  | "unknown";
export interface ExecutionPayload {
  /** Null means presence is unknown until lazy descriptor lookup/direct HEAD. */
  available: boolean | null;
}

export interface ExecutionState {
  id: string;
  instanceId: string;
  flow: { id: string; name: string; stableKey: string | null };
  codeKind: "low_code" | "code_native";
  status: ExecutionStatus;
  startedAt: string | null;
  endedAt: string | null;
  error: string | null;
  isTest: boolean;
  invokedByExecutionId: string | null;
  retryOfExecutionId: string | null;
  triggerPayload: ExecutionPayload;
}

export interface ExecutionLoopEntry {
  stepName: string;
  iteration: number;
}

export interface ExecutionStep {
  id: string;
  stepName: string;
  stepStableKey: string | null;
  displayName: string | null;
  batchId: string | null;
  loopPath: ExecutionLoopEntry[];
  isLoopStep: boolean;
  isRootResult: boolean;
  loopIterationCount: number | null;
  startedAt: string | null;
  endedAt: string | null;
  error: string | null;
  result: ExecutionPayload;
  loopInputs: ExecutionPayload;
}

/** Flat CNI spans, never synthetic steps. Labels need not be unique. */
export interface ExecutionSection {
  /** Global/Relay ID for payload lookup. */
  id: string;
  /** Raw correlation ID carried by logs; never derive from id. */
  sectionId: string;
  label: string;
  batchId: string | null;
  startedAt: string;
  endedAt: string | null;
  error: string | null;
  warning: string | null;
  data: ExecutionPayload;
}

export interface ExecutionLog {
  id: string;
  timestamp: string;
  severity: string;
  message: string;
  stepName: string | null;
  sectionId: string | null;
  batchId: string | null;
  loopPath: ExecutionLoopEntry[];
}

export interface ListExecutionsInput extends ExecutionPageInput {
  instanceId: string;
  flowId?: string;
  isTest?: boolean;
}

export interface ExecutionScope extends ExecutionPageInput {
  instanceId: string;
  executionId: string;
  batchId?: string;
}

export interface ExecutionStepsInput extends ExecutionScope {
  loopPath?: ExecutionLoopEntry[];
}

export interface ExecutionLogsInput extends ExecutionScope {
  /** Requires the remote runtime's recentExecutionLogs capability. Defaults to false. */
  newestFirst?: boolean;
  /** Raw sectionId, not the section's global ID. */
  sectionId?: string;
  unsectioned?: boolean;
  severity?: string;
  loopPath?: ExecutionLoopEntry[];
}

export type ExecutionPayloadSource =
  | { kind: "trigger" }
  | { kind: "stepResult"; stepId: string }
  | { kind: "loopInputs"; stepId: string }
  /** sectionId is the section's global id, not its raw log correlation ID. */
  | { kind: "sectionData"; sectionId: string };

export interface ExecutionPayloadInput {
  instanceId: string;
  executionId: string;
  source: ExecutionPayloadSource;
}

/** Minted on demand; no stored payload bytes or eagerly signed URLs in state. */
export interface ExecutionPayloadDescriptor {
  get: { url: string; method: "GET"; headers?: Record<string, string> };
  head: {
    url: string;
    method: "HEAD";
    headers?: Record<string, string>;
  } | null;
  encoding: "msgpack" | "json" | "binary";
  contentType: string | null;
  expiresAt: string | null;
}

export interface ExecutionsApi {
  /** Newest first. Each cursor observes one page, not a stable historical snapshot. */
  list(
    input: ListExecutionsInput,
  ): Promise<ExecutionObservation<ExecutionPage<ExecutionState>>>;
  get(input: {
    instanceId: string;
    executionId: string;
  }): Promise<ExecutionObservation<ExecutionState>>;
  /** Chronological step results, oldest first. */
  steps(
    input: ExecutionStepsInput,
  ): Promise<ExecutionObservation<ExecutionPage<ExecutionStep>>>;
  /** Chronological flat sections, oldest first; empty for low-code executions. */
  sections(
    input: ExecutionScope,
  ): Promise<ExecutionObservation<ExecutionPage<ExecutionSection>>>;
  /** Oldest first unless newestFirst is requested. Filters apply before pagination. */
  logs(
    input: ExecutionLogsInput,
  ): Promise<ExecutionObservation<ExecutionPage<ExecutionLog>>>;
  /** Reauthorize at mint time; null means no stored payload. Host fetches directly. */
  payload(
    input: ExecutionPayloadInput,
  ): Promise<ExecutionPayloadDescriptor | null>;
}
