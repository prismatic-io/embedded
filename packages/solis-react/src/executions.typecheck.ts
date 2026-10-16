import type {
  ExecutionPage,
  ExecutionPayloadDescriptor,
  ExecutionResource,
  ExecutionState,
} from "./index.js";
import {
  useExecution,
  useExecutionLogs,
  useExecutionPayload,
  useExecutionSections,
  useExecutionSteps,
  useExecutions,
} from "./index.js";

const usePublicExecutions = () => {
  const scope = {
    instanceId: "opaque-instance",
    executionId: "opaque-execution",
  };
  const history: ExecutionResource<ExecutionPage<ExecutionState>> =
    useExecutions({ instanceId: scope.instanceId, pageSize: 25 });
  const execution = useExecution(scope);
  const steps = useExecutionSteps({
    ...scope,
    batchId: "opaque-batch",
    loopPath: [],
  });
  const sections = useExecutionSections(scope);
  const logs = useExecutionLogs({
    ...scope,
    sectionId: "raw-section",
    severity: "info",
  });
  const payload = useExecutionPayload();
  history.actions.refresh.execute();
  // @ts-expect-error Every execution read must be instance-scoped.
  useExecution({ executionId: scope.executionId });
  // @ts-expect-error Section labels are not an identity/filter.
  useExecutionLogs({ ...scope, sectionLabel: "Repeatable" });
  // @ts-expect-error Unsupported backend status filters cannot be requested.
  useExecutions({ instanceId: scope.instanceId, status: "running" });
  // @ts-expect-error Execution debugging is read-only.
  execution.actions.replay;
  const cursor: string | null =
    history.status === "success" ? history.data.nextCursor : null;
  useExecutions(cursor ? { instanceId: scope.instanceId, cursor } : null);
  if (sections.status === "success" && sections.data.items[0]) {
    const section = sections.data.items[0];
    payload.execute({
      ...scope,
      source: { kind: "sectionData", sectionId: section.id },
    });
    const availability: boolean | null = section.data.available;
    void availability;
  }
  if (payload.status === "success") {
    const descriptor: ExecutionPayloadDescriptor | null = payload.data;
    void descriptor;
  }
  // @ts-expect-error Stored bytes never travel through the payload descriptor API.
  payload.execute({ ...scope, source: { kind: "bytes" } });
  return { history, execution, steps, sections, logs };
};

void usePublicExecutions;
