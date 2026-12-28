import type { Result } from "../protocol/configuration.js";
import type {
  ConnectionAuthorization,
  ConnectionOperationError,
  ConnectionState,
} from "../protocol/connections.js";
import type {
  ExecutionLog,
  ExecutionLogsInput,
  ExecutionObservation,
  ExecutionPage,
  ExecutionPayloadDescriptor,
  ExecutionPayloadInput,
  ExecutionScope,
  ExecutionSection,
  ExecutionState,
  ExecutionStep,
  ExecutionStepsInput,
  ExecutionsApi,
  ListExecutionsInput,
} from "../protocol/executions.js";

/** A frame can reuse its existing session rather than introduce a second identity owner. */
export interface RuntimeSession {
  assertLive(): void;
  onRevoke(teardown: () => void): (() => void) | undefined;
}

/** Browser visibility or native host demand. The default is always active. */
export interface RuntimeActivity {
  isActive(): boolean;
  subscribe(onChange: () => void): () => void;
}

export interface RuntimeObservation<T> extends ExecutionObservation<T> {
  refresh(): Promise<T>;
  [Symbol.dispose](): void;
}

export interface RunFlowTestInput {
  instanceId: string;
  flowId: string;
  payload?: string;
  contentType?: string;
  headers?: string;
}

export interface FlowTestExecution {
  instanceId: string;
  flowId: string;
  executionId: string;
}

/** Native snapshot API; unlike browser RPC, no live targets or streams escape. */
export interface ConnectionRuntime {
  list(input?: Record<string, never>): Promise<{ items: ConnectionState[] }>;
  get(input: { id: string }): Promise<ConnectionState>;
  authorize(input: {
    id: string;
  }): Promise<Result<ConnectionAuthorization, ConnectionOperationError>>;
}

export interface ExecutionRuntime extends ExecutionsApi {
  /** Optional ABI1 extension, advertised by the connections capability. */
  connections?: ConnectionRuntime;
  /** Optional ABI1 extension, advertised by the flowTests capability. */
  runFlowTest?(input: RunFlowTestInput): Promise<FlowTestExecution>;
  list(
    input: ListExecutionsInput,
  ): Promise<RuntimeObservation<ExecutionPage<ExecutionState>>>;
  get(input: {
    instanceId: string;
    executionId: string;
  }): Promise<RuntimeObservation<ExecutionState>>;
  steps(
    input: ExecutionStepsInput,
  ): Promise<RuntimeObservation<ExecutionPage<ExecutionStep>>>;
  sections(
    input: ExecutionScope,
  ): Promise<RuntimeObservation<ExecutionPage<ExecutionSection>>>;
  logs(
    input: ExecutionLogsInput,
  ): Promise<RuntimeObservation<ExecutionPage<ExecutionLog>>>;
  payload(
    input: ExecutionPayloadInput,
  ): Promise<ExecutionPayloadDescriptor | null>;
  [Symbol.dispose](): void;
}
