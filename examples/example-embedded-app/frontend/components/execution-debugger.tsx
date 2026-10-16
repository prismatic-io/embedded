import type {
  ExecutionPage,
  ExecutionPayloadSource,
} from "@prismatic-io/solis-core/protocol";
import {
  type Action,
  type Resource,
  useExecution,
  useExecutionLogs,
  useExecutionSections,
  useExecutionSteps,
  useExecutions,
  useInstances,
  usePrismatic,
} from "@prismatic-io/solis-react";
import { type ReactNode, useState } from "react";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { ExecutionPayloadInspector } from "./execution-payload-inspector";

const time = (value: string | null) =>
  value ? new Date(value).toLocaleString() : "—";
type Refreshable<T> = Resource<
  T,
  Error & { code: string },
  { refresh: Action<void, void> }
>;

function ReadState<T>({
  resource,
  children,
}: {
  resource: Refreshable<T>;
  children: (data: T) => ReactNode;
}) {
  if (resource.status === "loading")
    return (
      <output className="block py-6 text-sm text-muted-foreground">
        Loading…
      </output>
    );
  if (resource.status === "error")
    return (
      <div
        role="alert"
        className="space-y-2 rounded-md border border-destructive/40 p-4 text-sm"
      >
        <p>{resource.error.message}</p>
        <p className="text-muted-foreground">
          {resource.error.code}. Execution debugging requires a Prismatic frame
          with execution support enabled.
        </p>
        <Button
          variant="outline"
          disabled={resource.isRefreshing}
          onClick={() => void resource.actions.refresh.execute()}
        >
          Retry
        </Button>
      </div>
    );
  return <>{children(resource.data)}</>;
}

function useCursor() {
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  return {
    cursor: cursors[cursors.length - 1],
    previous: cursors.length > 1,
    back: () => setCursors((values) => values.slice(0, -1)),
    next: (cursor: string) => setCursors((values) => [...values, cursor]),
  };
}

function Paged<T>({
  resource,
  paging,
  children,
}: {
  resource: Refreshable<ExecutionPage<T>>;
  paging: ReturnType<typeof useCursor>;
  children: (items: T[]) => ReactNode;
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground">
          Live updates while this view is open
        </span>
        <Button
          size="sm"
          variant="outline"
          disabled={
            resource.status === "loading" ||
            resource.actions.refresh.status === "loading"
          }
          onClick={() => void resource.actions.refresh.execute()}
        >
          {resource.actions.refresh.status === "loading"
            ? "Refreshing…"
            : "Refresh"}
        </Button>
      </div>
      {resource.actions.refresh.status === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {resource.actions.refresh.error.message}
        </p>
      )}
      <ReadState resource={resource}>
        {(page) => (
          <>
            {page.items.length ? (
              children(page.items)
            ) : (
              <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
                No records on this page.
              </p>
            )}
          </>
        )}
      </ReadState>
      <div className="flex justify-end gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={!paging.previous}
          onClick={paging.back}
        >
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={
            resource.status !== "success" || resource.data.nextCursor === null
          }
          onClick={() => {
            if (
              resource.status === "success" &&
              resource.data.nextCursor !== null
            )
              paging.next(resource.data.nextCursor);
          }}
        >
          Next
        </Button>
      </div>
    </div>
  );
}

export function ExecutionDebugger() {
  const session = usePrismatic();
  const [instanceId, setInstanceId] = useState("");
  const [draftId, setDraftId] = useState("");
  return (
    <ReadState resource={session}>
      {() => (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Choose an instance</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <InstancePicker value={instanceId} onChange={setInstanceId} />
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  setInstanceId(draftId.trim());
                }}
              >
                <label
                  htmlFor="execution-instance-id"
                  className="min-w-48 flex-1 space-y-2 text-sm"
                >
                  <span>Or enter an instance ID</span>
                  <Input
                    id="execution-instance-id"
                    value={draftId}
                    onChange={(event) => setDraftId(event.target.value)}
                    placeholder="Paste the complete instance ID"
                  />
                </label>
                <Button
                  type="submit"
                  variant="outline"
                  disabled={!draftId.trim()}
                >
                  Open instance
                </Button>
              </form>
            </CardContent>
          </Card>
          {instanceId ? (
            <History key={instanceId} instanceId={instanceId} />
          ) : (
            <p className="text-sm text-muted-foreground">
              Select an instance to see its execution history.
            </p>
          )}
        </div>
      )}
    </ReadState>
  );
}

function InstancePicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  const instances = useInstances({ pageSize: 25 });
  return (
    <div className="space-y-2">
      {instances.status === "loading" ? (
        <output>Loading instances…</output>
      ) : instances.status === "error" ? (
        <p role="alert" className="text-sm">
          {instances.error.message} Use an instance ID below or retry.
        </p>
      ) : (
        <label className="block space-y-2 text-sm">
          <span>Available instances</span>
          <select
            className="h-10 w-full rounded-md border bg-background px-3"
            value={value}
            onChange={(event) => onChange(event.target.value)}
          >
            <option value="">Select an instance</option>
            {instances.data.items.map((item) =>
              item.status === "success" ? (
                <option key={item.id} value={item.id}>
                  {item.data.name} · {item.id}
                </option>
              ) : null,
            )}
          </select>
          {!instances.data.items.length && (
            <p className="text-muted-foreground">
              No instances are available to this user.
            </p>
          )}
        </label>
      )}
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="ghost"
          disabled={instances.actions.refresh.status === "loading"}
          onClick={() => void instances.actions.refresh.execute()}
        >
          Refresh instances
        </Button>
        {instances.status === "success" &&
          instances.data.pageInfo.hasNextPage && (
            <Button
              size="sm"
              variant="outline"
              disabled={instances.actions.loadNextPage.status === "loading"}
              onClick={() => void instances.actions.loadNextPage.execute()}
            >
              Load more instances
            </Button>
          )}
      </div>
      {instances.actions.refresh.status === "error" && (
        <p role="alert">{instances.actions.refresh.error.message}</p>
      )}
      {instances.actions.loadNextPage.status === "error" && (
        <p role="alert">{instances.actions.loadNextPage.error.message}</p>
      )}
    </div>
  );
}

function History({ instanceId }: { instanceId: string }) {
  const paging = useCursor();
  const executions = useExecutions({
    instanceId,
    cursor: paging.cursor,
    pageSize: 15,
  });
  const [executionId, setExecutionId] = useState<string | null>(null);
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(260px,1fr)_minmax(0,2fr)]">
      <Card>
        <CardHeader>
          <CardTitle>Execution history</CardTitle>
          <p className="break-all text-xs text-muted-foreground">
            {instanceId}
          </p>
        </CardHeader>
        <CardContent>
          <Paged resource={executions} paging={paging}>
            {(items) => (
              <div className="space-y-2">
                {items.map((execution) => (
                  <button
                    type="button"
                    key={execution.id}
                    aria-pressed={execution.id === executionId}
                    onClick={() => setExecutionId(execution.id)}
                    className={`w-full rounded-lg border p-3 text-left transition-colors hover:bg-accent ${execution.id === executionId ? "border-primary bg-accent" : ""}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{execution.flow.name}</span>
                      <Badge
                        variant={
                          execution.status === "failed"
                            ? "destructive"
                            : "secondary"
                        }
                      >
                        {execution.status}
                      </Badge>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {time(execution.startedAt)} ·{" "}
                      {execution.codeKind === "code_native"
                        ? "Code native"
                        : "Low code"}
                      {execution.isTest ? " · Test" : ""}
                    </p>
                    <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
                      {execution.id}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </Paged>
        </CardContent>
      </Card>
      {executionId ? (
        <ExecutionDetail
          key={executionId}
          instanceId={instanceId}
          executionId={executionId}
        />
      ) : (
        <div className="rounded-xl border border-dashed p-12 text-center text-muted-foreground">
          Select an execution to inspect its trace and logs.
        </div>
      )}
    </div>
  );
}

type Scope = { instanceId: string; executionId: string };
type PayloadSelection = { label: string; source: ExecutionPayloadSource };

function ExecutionDetail(scope: Scope) {
  const execution = useExecution(scope);
  const [payload, setPayload] = useState<PayloadSelection | null>(null);
  const [sectionId, setSectionId] = useState<string | undefined>();
  return (
    <div className="min-w-0 space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Execution detail</CardTitle>
          <Button
            size="sm"
            variant="outline"
            disabled={execution.actions.refresh.status === "loading"}
            onClick={() => void execution.actions.refresh.execute()}
          >
            Refresh detail
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {execution.actions.refresh.status === "error" && (
            <p role="alert">{execution.actions.refresh.error.message}</p>
          )}
          <ReadState resource={execution}>
            {(item) => (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold">{item.flow.name}</h3>
                  <Badge
                    variant={
                      item.status === "failed" ? "destructive" : "secondary"
                    }
                  >
                    {item.status}
                  </Badge>
                  <Badge variant="outline">
                    {item.codeKind === "code_native"
                      ? "Code native"
                      : "Low code"}
                  </Badge>
                </div>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-muted-foreground">Started</dt>
                    <dd>{time(item.startedAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Finished</dt>
                    <dd>{time(item.endedAt)}</dd>
                  </div>
                </dl>
                <p className="break-all font-mono text-xs">{item.id}</p>
                {item.error && (
                  <p
                    role="alert"
                    className="whitespace-pre-wrap text-sm text-destructive"
                  >
                    {item.error}
                  </p>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={item.triggerPayload.available === false}
                  onClick={() =>
                    setPayload({
                      label: "Trigger payload",
                      source: { kind: "trigger" },
                    })
                  }
                >
                  Inspect trigger payload
                </Button>
                {item.codeKind === "code_native" ? (
                  <Sections
                    {...scope}
                    onPayload={setPayload}
                    onLogs={setSectionId}
                  />
                ) : (
                  <Steps {...scope} onPayload={setPayload} />
                )}
              </>
            )}
          </ReadState>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Logs</CardTitle>
        </CardHeader>
        <CardContent>
          {sectionId && (
            <div className="mb-4 flex items-center justify-between gap-2 text-sm">
              <span className="break-all">Section: {sectionId}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSectionId(undefined)}
              >
                Show all logs
              </Button>
            </div>
          )}
          <Logs key={sectionId ?? "all"} {...scope} sectionId={sectionId} />
        </CardContent>
      </Card>
      {payload && (
        <ExecutionPayloadInspector
          key={JSON.stringify(payload.source)}
          {...scope}
          selection={payload}
          onClose={() => setPayload(null)}
        />
      )}
    </div>
  );
}

function Steps({
  onPayload,
  ...scope
}: Scope & { onPayload: (selection: PayloadSelection) => void }) {
  const paging = useCursor();
  const steps = useExecutionSteps({
    ...scope,
    cursor: paging.cursor,
    pageSize: 20,
  });
  return (
    <section className="space-y-3 border-t pt-4">
      <h3 className="font-semibold">Low-code steps</h3>
      <Paged resource={steps} paging={paging}>
        {(items) => (
          <div className="space-y-3">
            {items.map((step) => (
              <div
                key={step.id}
                className="space-y-2 rounded-lg border p-3 text-sm"
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <strong>{step.displayName ?? step.stepName}</strong>
                  <span className="text-xs text-muted-foreground">
                    {time(step.startedAt)}
                  </span>
                </div>
                <p className="break-all text-xs text-muted-foreground">
                  {step.stepName}
                  {step.batchId ? ` · Batch ${step.batchId}` : ""}
                  {step.isRootResult ? " · Root result" : ""}
                </p>
                {step.loopPath.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Loop:{" "}
                    {step.loopPath
                      .map((loop) => `${loop.stepName} [${loop.iteration}]`)
                      .join(" → ")}
                  </p>
                )}
                {step.isLoopStep && (
                  <p className="text-xs">
                    Loop iterations:{" "}
                    {step.loopIterationCount ?? "Not available"}
                  </p>
                )}
                {step.error && (
                  <p className="whitespace-pre-wrap text-destructive">
                    {step.error}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={step.result.available === false}
                    onClick={() =>
                      onPayload({
                        label: `${step.displayName ?? step.stepName} · Result`,
                        source: { kind: "stepResult", stepId: step.id },
                      })
                    }
                  >
                    Inspect result
                  </Button>
                  {step.isLoopStep && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={step.loopInputs.available === false}
                      onClick={() =>
                        onPayload({
                          label: `${step.stepName} · Loop inputs`,
                          source: { kind: "loopInputs", stepId: step.id },
                        })
                      }
                    >
                      Inspect loop inputs
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Paged>
    </section>
  );
}

function Sections({
  onPayload,
  onLogs,
  ...scope
}: Scope & {
  onPayload: (selection: PayloadSelection) => void;
  onLogs: (id: string) => void;
}) {
  const paging = useCursor();
  const sections = useExecutionSections({
    ...scope,
    cursor: paging.cursor,
    pageSize: 20,
  });
  return (
    <section className="space-y-3 border-t pt-4">
      <h3 className="font-semibold">Code-native sections</h3>
      <p className="text-xs text-muted-foreground">
        Instrumented spans from your code, not synthetic low-code steps.
      </p>
      <Paged resource={sections} paging={paging}>
        {(items) => (
          <div className="space-y-3">
            {items.map((section) => (
              <div
                key={section.id}
                className="space-y-2 rounded-lg border p-3 text-sm"
              >
                <strong>{section.label}</strong>
                <p className="text-xs text-muted-foreground">
                  {time(section.startedAt)} → {time(section.endedAt)}
                </p>
                <p className="break-all font-mono text-xs">
                  {section.sectionId}
                </p>
                {section.batchId && (
                  <p className="text-xs">Batch {section.batchId}</p>
                )}
                {section.error && (
                  <p className="whitespace-pre-wrap text-destructive">
                    {section.error}
                  </p>
                )}
                {section.warning && (
                  <p className="whitespace-pre-wrap">{section.warning}</p>
                )}
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={section.data.available === false}
                    onClick={() =>
                      onPayload({
                        label: `${section.label} · Data`,
                        source: { kind: "sectionData", sectionId: section.id },
                      })
                    }
                  >
                    Inspect data
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onLogs(section.sectionId)}
                  >
                    View section logs
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Paged>
    </section>
  );
}

function Logs({ sectionId, ...scope }: Scope & { sectionId?: string }) {
  const paging = useCursor();
  const logs = useExecutionLogs({
    ...scope,
    sectionId,
    cursor: paging.cursor,
    pageSize: 30,
  });
  return (
    <Paged resource={logs} paging={paging}>
      {(items) => (
        <div className="max-h-96 space-y-3 overflow-auto rounded-lg bg-muted p-4">
          {items.map((log) => (
            <div key={log.id} className="space-y-1 border-b pb-3 last:border-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge
                  variant={
                    log.severity.toLowerCase() === "error"
                      ? "destructive"
                      : "outline"
                  }
                >
                  {log.severity}
                </Badge>
                <span>{time(log.timestamp)}</span>
                {log.stepName && <span>Step: {log.stepName}</span>}
              </div>
              <p className="whitespace-pre-wrap break-words font-mono text-xs">
                {log.message}
              </p>
              {(log.sectionId || log.batchId || log.loopPath.length > 0) && (
                <p className="break-all text-xs text-muted-foreground">
                  {[
                    log.sectionId && `Section ${log.sectionId}`,
                    log.batchId && `Batch ${log.batchId}`,
                    ...log.loopPath.map(
                      (loop) => `${loop.stepName} [${loop.iteration}]`,
                    ),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </Paged>
  );
}
