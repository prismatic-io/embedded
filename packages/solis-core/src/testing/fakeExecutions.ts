import { RpcTarget } from "capnweb";
import { SESSION_REVOKED_CODE } from "../protocol/api.js";
import type {
  ExecutionLog,
  ExecutionLogsInput,
  ExecutionObservation,
  ExecutionPage,
  ExecutionPageInput,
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

export interface FakeExecutionSeed {
  execution: ExecutionState;
  steps?: ExecutionStep[];
  sections?: ExecutionSection[];
  logs?: ExecutionLog[];
}

/** Out-of-band writes become visible at publish, modeling the next frame poll. */
export class FakeExecutionStore {
  #seeds = new Map<string, FakeExecutionSeed>();
  #listeners = new Set<() => void>();

  constructor(seeds: FakeExecutionSeed[] = []) {
    for (const seed of seeds) this.set(seed);
  }

  get(id: string) {
    return this.#seeds.get(id);
  }

  list() {
    return [...this.#seeds.values()];
  }

  set(seed: FakeExecutionSeed) {
    this.#seeds.set(seed.execution.id, seed);
  }

  commit(seed: FakeExecutionSeed) {
    this.set(seed);
    this.publish();
  }

  publish() {
    for (const listener of this.#listeners) listener();
  }

  subscribe(listener: () => void) {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }
}

export interface FakeExecutionOptions {
  store: FakeExecutionStore;
  assertLive: () => void;
  /** Mirrors backend authorization on every observation read and descriptor mint. */
  authorize?: (scope: { instanceId: string; executionId?: string }) => void;
  payload?: (
    input: ExecutionPayloadInput,
  ) =>
    | Promise<ExecutionPayloadDescriptor | null>
    | ExecutionPayloadDescriptor
    | null;
}

const invalid = (message: string) =>
  Object.assign(new Error(message), { code: "PRISMATIC_EXECUTION_INVALID" });
const notFound = () =>
  Object.assign(new Error("Execution not found."), {
    code: "PRISMATIC_EXECUTION_NOT_FOUND",
  });

const compareTimestamp = (left: string | null, right: string | null) =>
  (left ? Date.parse(left) : 0) - (right ? Date.parse(right) : 0);

const page = <T>(items: T[], input: ExecutionPageInput): ExecutionPage<T> => {
  const size = input.pageSize ?? 50;
  const offset = input.cursor === undefined ? 0 : Number(input.cursor);
  if (
    !Number.isInteger(size) ||
    size < 1 ||
    size > 100 ||
    !Number.isInteger(offset) ||
    offset < 0
  )
    throw invalid("Invalid execution page.");
  return {
    items: items.slice(offset, offset + size),
    nextCursor: offset + size < items.length ? String(offset + size) : null,
  };
};

class FakeExecutionObservation<T>
  extends RpcTarget
  implements ExecutionObservation<T>
{
  #open: () => ReadableStream<T>;
  constructor(open: () => ReadableStream<T>) {
    super();
    this.#open = open;
  }
  state() {
    return this.#open();
  }
}

/** One target per query, DTO rows, no payload bytes and no host-side polling. */
export class FakeExecutionsApi extends RpcTarget implements ExecutionsApi {
  #options: FakeExecutionOptions;
  #streams = new Set<{ emit: () => void; close: () => void }>();

  constructor(options: FakeExecutionOptions) {
    super();
    this.#options = options;
  }

  #authorize(input: { instanceId: string; executionId?: string }) {
    this.#options.assertLive();
    this.#options.authorize?.(input);
  }

  #execution(input: { instanceId: string; executionId: string }) {
    this.#authorize(input);
    const seed = this.#options.store.get(input.executionId);
    if (!seed || seed.execution.instanceId !== input.instanceId)
      throw notFound();
    return seed;
  }

  #observe<T>(read: () => T): ExecutionObservation<T> {
    this.#options.assertLive();
    // Match real acquisition failures rather than postponing them until state().
    read();
    return new FakeExecutionObservation(() => {
      this.#options.assertLive();
      let release = () => {};
      let stream: { emit: () => void; close: () => void };
      return new ReadableStream<T>({
        start: (controller) => {
          const cleanup = () => {
            release();
            this.#streams.delete(stream);
          };
          stream = {
            emit: () => {
              try {
                controller.enqueue(read());
              } catch (error) {
                controller.error(error);
                cleanup();
              }
            },
            close: () => {
              controller.error(
                Object.assign(new Error("Session revoked."), {
                  code: SESSION_REVOKED_CODE,
                }),
              );
              cleanup();
            },
          };
          release = this.#options.store.subscribe(stream.emit);
          this.#streams.add(stream);
          stream.emit();
        },
        cancel: () => {
          release();
          this.#streams.delete(stream);
        },
      });
    });
  }

  async list(input: ListExecutionsInput) {
    return this.#observe(() => {
      this.#authorize(input);
      return page(
        this.#options.store
          .list()
          .map((seed) => seed.execution)
          .filter(
            (execution) =>
              execution.instanceId === input.instanceId &&
              (input.flowId === undefined ||
                execution.flow.id === input.flowId) &&
              (input.isTest === undefined || execution.isTest === input.isTest),
          )
          .sort((left, right) =>
            compareTimestamp(right.startedAt, left.startedAt),
          ),
        input,
      );
    });
  }

  async get(input: { instanceId: string; executionId: string }) {
    return this.#observe(() => this.#execution(input).execution);
  }

  async steps(input: ExecutionStepsInput) {
    return this.#observe(() =>
      page(
        (this.#execution(input).steps ?? [])
          .filter(
            (step) =>
              (input.batchId === undefined || step.batchId === input.batchId) &&
              (input.loopPath === undefined ||
                JSON.stringify(step.loopPath) ===
                  JSON.stringify(input.loopPath)),
          )
          .sort((left, right) =>
            compareTimestamp(left.startedAt, right.startedAt),
          ),
        input,
      ),
    );
  }

  async sections(input: ExecutionScope) {
    return this.#observe(() => {
      const seed = this.#execution(input);
      return page(
        seed.execution.codeKind === "low_code"
          ? []
          : (seed.sections ?? [])
              .filter(
                (section) =>
                  input.batchId === undefined ||
                  section.batchId === input.batchId,
              )
              .sort((left, right) =>
                compareTimestamp(left.startedAt, right.startedAt),
              ),
        input,
      );
    });
  }

  async logs(input: ExecutionLogsInput) {
    return this.#observe(() =>
      page(
        (this.#execution(input).logs ?? [])
          .filter(
            (log) =>
              (input.batchId === undefined || log.batchId === input.batchId) &&
              (input.sectionId === undefined ||
                log.sectionId === input.sectionId) &&
              (!input.unsectioned || log.sectionId === null) &&
              (input.severity === undefined ||
                log.severity === input.severity) &&
              (input.loopPath === undefined ||
                JSON.stringify(log.loopPath) ===
                  JSON.stringify(input.loopPath)),
          )
          .sort((left, right) =>
            compareTimestamp(left.timestamp, right.timestamp),
          ),
        input,
      ),
    );
  }

  async payload(input: ExecutionPayloadInput) {
    const seed = this.#execution(input);
    const source = input.source;
    let available: boolean | null;
    if (source.kind === "trigger")
      available = seed.execution.triggerPayload.available;
    else if (source.kind === "sectionData") {
      const section = seed.sections?.find(
        (item) => item.id === source.sectionId,
      );
      if (!section) throw notFound();
      available = section.data.available;
    } else {
      const step = seed.steps?.find((item) => item.id === source.stepId);
      if (!step) throw notFound();
      available = (source.kind === "stepResult" ? step.result : step.loopInputs)
        .available;
    }
    if (available === false) return null;
    const descriptor = (await this.#options.payload?.(input)) ?? null;
    this.#execution(input);
    return descriptor;
  }

  static openStreams(api: FakeExecutionsApi) {
    return api.#streams.size;
  }

  static flush(api: FakeExecutionsApi) {
    for (const stream of api.#streams) stream.emit();
  }

  static revoke(api: FakeExecutionsApi) {
    for (const stream of api.#streams) stream.close();
  }
}

export const fakeExecutionState = (
  overrides: Partial<ExecutionState> = {},
): ExecutionState => ({
  id: "execution",
  instanceId: "instance",
  flow: { id: "flow", name: "Receive order", stableKey: "receive-order" },
  codeKind: "low_code",
  status: "running",
  startedAt: "2026-10-15T00:00:00.000Z",
  endedAt: null,
  error: null,
  isTest: false,
  invokedByExecutionId: null,
  retryOfExecutionId: null,
  triggerPayload: { available: null },
  ...overrides,
});
