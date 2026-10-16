import type {
  ExecutionPayloadDescriptor,
  ExecutionSection,
  ExecutionStep,
} from "@prismatic-io/solis-core";
import {
  type FakeFrame,
  FakePrismaticApi,
  fakeExecutionState,
  installFakeFrame,
} from "@prismatic-io/solis-core/testing";
import { act, render, renderHook, waitFor } from "@testing-library/react";
import { type ReactNode, StrictMode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import {
  PrismaticProvider,
  useExecution,
  useExecutionLogs,
  useExecutionPayload,
  useExecutionSections,
  useExecutionSteps,
  useExecutions,
} from "./index.js";

const origin = "https://app.example.com";
const scope = { instanceId: "instance", executionId: "execution" };
let frame: FakeFrame | undefined;
afterEach(() => {
  frame?.restore();
  vi.restoreAllMocks();
});
const wrapper = ({ children }: { children: ReactNode }) => (
  <PrismaticProvider
    prismaticUrl={origin}
    auth={{ token: "alice" }}
    resourceIdleMs={0}
  >
    {children}
  </PrismaticProvider>
);
const section: ExecutionSection = {
  id: "global-section",
  sectionId: "raw-section",
  label: "Handle order",
  batchId: null,
  startedAt: "2026-10-15T00:00:00Z",
  endedAt: null,
  error: null,
  warning: null,
  data: { available: true },
};
const step: ExecutionStep = {
  id: "step",
  stepName: "onExecution",
  stepStableKey: "body",
  displayName: "On Execution",
  batchId: "batch",
  loopPath: [{ stepName: "loop", iteration: 3 }],
  isLoopStep: false,
  isRootResult: false,
  loopIterationCount: null,
  startedAt: "2026-10-15T00:00:00Z",
  endedAt: null,
  error: null,
  result: { available: true },
  loopInputs: { available: false },
};

test("structurally equal readers share one observed page and refresh action", async () => {
  const execution = fakeExecutionState();
  frame = installFakeFrame({ origin, executions: [{ execution }] });
  const hook = renderHook(
    () => ({
      first: useExecutions({ instanceId: "instance" }),
      second: useExecutions({ instanceId: "instance" }),
    }),
    { wrapper },
  );
  await waitFor(() => expect(hook.result.current.first.status).toBe("success"));
  expect(hook.result.current.first.actions.refresh.execute).toBe(
    hook.result.current.second.actions.refresh.execute,
  );
  expect(frame.openStreams()).toBe(1);
  frame.executions.set({ execution: { ...execution, status: "canceling" } });
  await act(async () => frame?.executions.publish());
  await waitFor(() => {
    const resource = hook.result.current.second;
    expect(resource.status === "success" && resource.data.items[0].status).toBe(
      "canceling",
    );
  });
  const refresh = hook.result.current.first.actions.refresh.execute;
  await act(async () => {
    await refresh();
  });
  hook.unmount();
  await waitFor(async () => {
    await frame?.flushStreams();
    expect(frame?.openStreams()).toBe(0);
  });
  await expect(refresh()).resolves.toMatchObject({
    status: "error",
    error: { code: "PRISMATIC_ACTION_DISPOSED" },
  });
});

test("pagination is cursor-controlled and changing instance never retains another page", async () => {
  frame = installFakeFrame({
    origin,
    executions: [
      { execution: fakeExecutionState({ id: "first" }) },
      { execution: fakeExecutionState({ id: "second" }) },
      {
        execution: fakeExecutionState({
          id: "other",
          instanceId: "other-instance",
        }),
      },
    ],
  });
  const hook = renderHook(
    ({ instanceId, cursor }: { instanceId: string; cursor?: string }) =>
      useExecutions({ instanceId, cursor, pageSize: 1 }),
    { wrapper, initialProps: { instanceId: "instance" } },
  );
  await waitFor(() => {
    const resource = hook.result.current;
    expect(resource.status === "success" && resource.data).toMatchObject({
      items: [{ id: "first" }],
      nextCursor: "1",
    });
  });
  hook.rerender({ instanceId: "instance", cursor: "1" });
  await waitFor(() => {
    const resource = hook.result.current;
    expect(resource.status === "success" && resource.data).toMatchObject({
      items: [{ id: "second" }],
      nextCursor: null,
    });
  });
  hook.rerender({ instanceId: "other-instance" });
  await waitFor(() => {
    const resource = hook.result.current;
    expect(
      resource.status === "success" &&
        resource.data.items.map((item) => item.id),
    ).toEqual(["other"]);
  });
  hook.unmount();
});

test("steps, CNI sections and raw-section logs remain separate observed DTO pages", async () => {
  frame = installFakeFrame({
    origin,
    executions: [
      {
        execution: fakeExecutionState({ codeKind: "code_native" }),
        steps: [step],
        sections: [
          section,
          { ...section, id: "second-global", sectionId: "second-raw" },
        ],
        logs: [
          {
            id: "log",
            timestamp: "2026-10-15T00:00:01Z",
            severity: "info",
            message: "Received",
            stepName: "onExecution",
            sectionId: "raw-section",
            batchId: null,
            loopPath: [],
          },
        ],
      },
    ],
  });
  const hook = renderHook(
    () => ({
      detail: useExecution(scope),
      steps: useExecutionSteps({
        ...scope,
        batchId: "batch",
        loopPath: step.loopPath,
      }),
      sections: useExecutionSections(scope),
      logs: useExecutionLogs({ ...scope, sectionId: section.sectionId }),
    }),
    { wrapper },
  );
  await waitFor(() => {
    expect(
      Object.values(hook.result.current).map((resource) => resource.status),
    ).toEqual(["success", "success", "success", "success"]);
  });
  const { steps, sections, logs } = hook.result.current;
  expect(steps.status === "success" && steps.data.items).toEqual([step]);
  expect(
    sections.status === "success" && sections.data.items.map((item) => item.id),
  ).toEqual(["global-section", "second-global"]);
  expect(logs.status === "success" && logs.data.items[0].sectionId).toBe(
    section.sectionId,
  );
  expect(frame.openStreams()).toBe(4);
  hook.unmount();
});

test("payload descriptors are lazy, minted afresh and fetched only by the host", async () => {
  const descriptor: ExecutionPayloadDescriptor = {
    get: { url: "https://storage.example/full", method: "GET" },
    head: { url: "https://storage.example/metadata", method: "HEAD" },
    encoding: "msgpack",
    contentType: null,
    expiresAt: null,
  };
  const mint = vi.fn(() => descriptor);
  frame = installFakeFrame({
    origin,
    executionPayload: mint,
    executions: [
      {
        execution: fakeExecutionState({ triggerPayload: { available: null } }),
      },
    ],
  });
  const hook = renderHook(
    () => ({
      detail: useExecution(scope),
      payload: useExecutionPayload(),
    }),
    { wrapper },
  );
  await waitFor(() =>
    expect(hook.result.current.detail.status).toBe("success"),
  );
  expect(mint).not.toHaveBeenCalled();
  await act(async () => {
    await expect(
      hook.result.current.payload.execute({
        ...scope,
        source: { kind: "trigger" },
      }),
    ).resolves.toEqual({ status: "success", data: descriptor });
    await hook.result.current.payload.execute({
      ...scope,
      source: { kind: "trigger" },
    });
  });
  expect(mint).toHaveBeenCalledTimes(2);
  const execute = hook.result.current.payload.execute;
  hook.unmount();
  await expect(
    execute({ ...scope, source: { kind: "trigger" } }),
  ).resolves.toMatchObject({
    status: "error",
    error: { code: "PRISMATIC_ACTION_DISPOSED" },
  });
});

test("null inputs acquire nothing; denied and missing execution reads expose typed errors", async () => {
  frame = installFakeFrame({
    origin,
    executions: [{ execution: fakeExecutionState() }],
  });
  const hook = renderHook(
    ({ input }: { input: typeof scope | null }) => useExecution(input),
    { wrapper, initialProps: { input: null } },
  );
  expect(hook.result.current.status).toBe("loading");
  expect(frame.openStreams()).toBe(0);
  hook.rerender({ input: { ...scope, instanceId: "wrong-instance" } });
  await waitFor(() =>
    expect(hook.result.current).toMatchObject({
      status: "error",
      error: { code: "PRISMATIC_EXECUTION_NOT_FOUND" },
    }),
  );
  hook.unmount();
});

test("session change purges observations and disposes the previous payload action", async () => {
  const execution = fakeExecutionState({ triggerPayload: { available: true } });
  frame = installFakeFrame({ origin, executions: [{ execution }] });
  let jwt = "alice";
  const authenticated = ({ children }: { children: ReactNode }) => (
    <PrismaticProvider
      prismaticUrl={origin}
      auth={{ token: jwt }}
      resourceIdleMs={0}
    >
      {children}
    </PrismaticProvider>
  );
  const hook = renderHook(
    () => ({
      detail: useExecution(scope),
      payload: useExecutionPayload(),
    }),
    { wrapper: authenticated },
  );
  await waitFor(() =>
    expect(hook.result.current.detail.status).toBe("success"),
  );
  const previous = hook.result.current.payload.execute;
  jwt = "bob";
  hook.rerender();
  await waitFor(() => {
    expect(hook.result.current.detail.status).toBe("success");
    expect(hook.result.current.payload.execute).not.toBe(previous);
  });
  await expect(
    previous({ ...scope, source: { kind: "trigger" } }),
  ).resolves.toMatchObject({
    status: "error",
    error: { code: "PRISMATIC_ACTION_DISPOSED" },
  });
  expect(frame.openStreams()).toBe(1);
  hook.unmount();
});

test("StrictMode retains the lazy action through simulated effect teardown", async () => {
  frame = installFakeFrame({
    origin,
    executions: [{ execution: fakeExecutionState() }],
  });
  const strict = ({ children }: { children: ReactNode }) => (
    <StrictMode>{wrapper({ children })}</StrictMode>
  );
  const hook = renderHook(
    () => ({
      detail: useExecution(scope),
      payload: useExecutionPayload(),
    }),
    { wrapper: strict },
  );
  await waitFor(() =>
    expect(hook.result.current.detail.status).toBe("success"),
  );
  await act(async () => {
    await expect(
      hook.result.current.payload.execute({
        ...scope,
        source: { kind: "trigger" },
      }),
    ).resolves.toEqual({ status: "success", data: null });
  });
  hook.unmount();
});

test("an unsupported frame reports the capability without acquiring execution targets", async () => {
  const authorize = vi.fn();
  frame = installFakeFrame({
    origin,
    features: [],
    authorizeExecution: authorize,
  });
  const hook = renderHook(() => useExecution(scope), { wrapper });
  await waitFor(() =>
    expect(hook.result.current).toMatchObject({
      status: "error",
      error: { message: expect.stringContaining('"executions"') },
    }),
  );
  expect(authorize).not.toHaveBeenCalled();
  expect(frame.openStreams()).toBe(0);
  hook.unmount();
});

test.each([
  "alice:rotated",
  "bob:first",
])("rendered execution details, lists and captured actions quarantine until %s is confirmed", async (nextJwt) => {
  frame = installFakeFrame({
    origin,
    executions: [
      {
        execution: fakeExecutionState({
          flow: { id: "flow", name: "private-alice", stableKey: null },
          triggerPayload: { available: true },
        }),
      },
    ],
    executionPayload: () => ({
      get: { url: "https://storage.example/private-alice", method: "GET" },
      head: null,
      encoding: "binary",
      contentType: null,
      expiresAt: null,
    }),
  });
  let jwt = "alice:first";
  let captured!: ReturnType<typeof useExecutionPayload>["execute"];
  const rendered: string[] = [];
  const Probe = () => {
    const detail = useExecution(scope);
    const list = useExecutions({ instanceId: scope.instanceId });
    const payload = useExecutionPayload();
    if (detail.status === "success") captured ??= payload.execute;
    const value =
      `${detail.status === "success" ? detail.data.flow.name : detail.status}:` +
      `${list.status === "success" ? list.data.items.map((item) => item.flow.name).join(",") : list.status}:` +
      `${payload.status === "success" && payload.data ? payload.data.get.url : payload.status}`;
    rendered.push(value);
    return <div>{value}</div>;
  };
  const Host = () => (
    <PrismaticProvider
      prismaticUrl={origin}
      auth={{ token: jwt }}
      resourceIdleMs={0}
    >
      <Probe />
    </PrismaticProvider>
  );
  const view = render(<Host />);
  await waitFor(() =>
    expect(view.container.textContent).toBe("private-alice:private-alice:idle"),
  );
  await act(async () => {
    await captured({ ...scope, source: { kind: "trigger" } });
  });
  expect(view.container.textContent).toBe(
    "private-alice:private-alice:https://storage.example/private-alice",
  );
  let confirm!: () => void;
  const waiting = new Promise<void>((resolve) => {
    confirm = resolve;
  });
  const original = FakePrismaticApi.prototype.getSessionScope;
  const scopeRead = vi
    .spyOn(FakePrismaticApi.prototype, "getSessionScope")
    .mockImplementation(async function () {
      const value = await original.call(this);
      await waiting;
      return value;
    });
  const transition = rendered.length;
  jwt = nextJwt;
  view.rerender(<Host />);
  await waitFor(() => expect(scopeRead).toHaveBeenCalled());
  expect(view.container.textContent).toBe("loading:loading:idle");
  expect(
    rendered
      .slice(transition)
      .every((value) => value === "loading:loading:idle"),
  ).toBe(true);
  await act(async () => {
    await expect(
      captured({ ...scope, source: { kind: "trigger" } }),
    ).resolves.toMatchObject({
      status: "error",
    });
    confirm();
  });
  await waitFor(() =>
    expect(view.container.textContent).toBe("private-alice:private-alice:idle"),
  );
  view.unmount();
});

test("a descriptor minted across a scope switch never returns the prior session URL", async () => {
  let finish!: () => void;
  const waiting = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const mint = vi.fn(async (): Promise<ExecutionPayloadDescriptor> => {
    await waiting;
    return {
      get: { url: "https://storage.example/private-alice", method: "GET" },
      head: null,
      encoding: "binary",
      contentType: null,
      expiresAt: null,
    };
  });
  frame = installFakeFrame({
    origin,
    executionPayload: mint,
    executions: [
      {
        execution: fakeExecutionState({ triggerPayload: { available: true } }),
      },
    ],
  });
  let jwt = "alice";
  const authenticated = ({ children }: { children: ReactNode }) => (
    <PrismaticProvider prismaticUrl={origin} auth={{ token: jwt }}>
      {children}
    </PrismaticProvider>
  );
  const hook = renderHook(
    () => ({
      detail: useExecution(scope),
      payload: useExecutionPayload(),
    }),
    { wrapper: authenticated },
  );
  await waitFor(() =>
    expect(hook.result.current.detail.status).toBe("success"),
  );
  let pending!: ReturnType<typeof hook.result.current.payload.execute>;
  act(() => {
    pending = hook.result.current.payload.execute({
      ...scope,
      source: { kind: "trigger" },
    });
  });
  await waitFor(() => expect(mint).toHaveBeenCalled());
  jwt = "bob";
  hook.rerender();
  await waitFor(() =>
    expect(hook.result.current.detail.status).toBe("success"),
  );
  await act(async () => {
    finish();
    await expect(pending).resolves.toMatchObject({
      status: "error",
      error: { code: "PRISMATIC_ACTION_DISPOSED" },
    });
  });
  expect(hook.result.current.payload.status).toBe("idle");
  hook.unmount();
});
