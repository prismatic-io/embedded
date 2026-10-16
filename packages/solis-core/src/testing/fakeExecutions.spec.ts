import { expect, test, vi } from "vitest";
import type { ExecutionLog, ExecutionSection } from "../protocol/executions.js";
import {
  FakeExecutionStore,
  FakeExecutionsApi,
  fakeExecutionState,
} from "./fakeExecutions.js";

const scope = { instanceId: "instance", executionId: "execution" };
const section = (id: string, sectionId: string): ExecutionSection => ({
  id,
  sectionId,
  label: "Repeated label",
  batchId: "batch",
  startedAt: "2026-10-15T00:00:00Z",
  endedAt: null,
  error: null,
  warning: null,
  data: { available: true },
});
const log = (id: string, sectionId: string | null): ExecutionLog => ({
  id,
  sectionId,
  timestamp: "2026-10-15T00:00:01Z",
  severity: "info",
  message: "Small log message",
  stepName: "onExecution",
  batchId: "batch",
  loopPath: [],
});

test("pages, scoped streams and CNI identities stay separate from steps and payloads", async () => {
  const execution = fakeExecutionState({ codeKind: "code_native" });
  const store = new FakeExecutionStore([
    {
      execution,
      sections: [section("global-a", "raw-a"), section("global-b", "raw-b")],
      logs: [log("log-a", "raw-a"), log("log-b", "raw-b"), log("system", null)],
    },
    {
      execution: fakeExecutionState({
        id: "other",
        instanceId: "other-instance",
      }),
    },
  ]);
  const payload = vi.fn(() => null);
  const api = new FakeExecutionsApi({ store, assertLive: () => {}, payload });
  const history = (await api.list({ instanceId: scope.instanceId }))
    .state()
    .getReader();
  expect((await history.read()).value?.items.map((item) => item.id)).toEqual([
    "execution",
  ]);
  const sections = (await api.sections({ ...scope, pageSize: 1 }))
    .state()
    .getReader();
  expect((await sections.read()).value).toEqual({
    items: [section("global-a", "raw-a")],
    nextCursor: "1",
  });
  const next = (await api.sections({ ...scope, pageSize: 1, cursor: "1" }))
    .state()
    .getReader();
  expect((await next.read()).value?.items[0]).toEqual(
    section("global-b", "raw-b"),
  );
  const logs = (await api.logs({ ...scope, sectionId: "raw-b" }))
    .state()
    .getReader();
  expect((await logs.read()).value?.items.map((item) => item.id)).toEqual([
    "log-b",
  ]);
  const steps = (await api.steps(scope)).state().getReader();
  expect((await steps.read()).value?.items).toEqual([]);
  expect(payload).not.toHaveBeenCalled();
  await expect(
    api.payload({
      ...scope,
      source: { kind: "sectionData", sectionId: "raw-a" },
    }),
  ).rejects.toMatchObject({ code: "PRISMATIC_EXECUTION_NOT_FOUND" });
  await api.payload({
    ...scope,
    source: { kind: "sectionData", sectionId: "global-a" },
  });
  expect(payload).toHaveBeenCalledTimes(1);
  await expect(
    api.get({ ...scope, instanceId: "other-instance" }),
  ).rejects.toMatchObject({ code: "PRISMATIC_EXECUTION_NOT_FOUND" });
  store.commit({ execution: { ...execution, status: "canceling" } });
  expect((await history.read()).value?.items[0].status).toBe("canceling");
  for (const reader of [history, sections, next, logs, steps])
    await reader.cancel();
  expect(FakeExecutionsApi.openStreams(api)).toBe(0);
});

test("revocation ends observed streams and blocks lazy payload completion", async () => {
  let revoked = false;
  let finish!: () => void;
  const waiting = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const assertLive = () => {
    if (revoked)
      throw Object.assign(new Error("revoked"), {
        code: "PRISMATIC_SESSION_REVOKED",
      });
  };
  const store = new FakeExecutionStore([
    {
      execution: fakeExecutionState({ triggerPayload: { available: true } }),
    },
  ]);
  const api = new FakeExecutionsApi({
    store,
    assertLive,
    payload: async () => {
      await waiting;
      return {
        get: { url: "https://storage.example/get", method: "GET" },
        head: null,
        encoding: "msgpack",
        contentType: null,
        expiresAt: null,
      };
    },
  });
  const reader = (await api.get(scope)).state().getReader();
  await reader.read();
  const pending = api.payload({ ...scope, source: { kind: "trigger" } });
  revoked = true;
  FakeExecutionsApi.revoke(api);
  finish();
  await expect(reader.read()).rejects.toMatchObject({
    code: "PRISMATIC_SESSION_REVOKED",
  });
  await expect(pending).rejects.toMatchObject({
    code: "PRISMATIC_SESSION_REVOKED",
  });
  expect(FakeExecutionsApi.openStreams(api)).toBe(0);
});

test("backend permission failures and malformed pages reject without observations", async () => {
  const store = new FakeExecutionStore([{ execution: fakeExecutionState() }]);
  const api = new FakeExecutionsApi({ store, assertLive: () => {} });
  await expect(
    api.list({ instanceId: "instance", pageSize: 0 }),
  ).rejects.toMatchObject({
    code: "PRISMATIC_EXECUTION_INVALID",
  });
  const denied = new FakeExecutionsApi({
    store,
    assertLive: () => {},
    authorize: () => {
      throw Object.assign(new Error("Denied"), {
        code: "PRISMATIC_EXECUTION_FORBIDDEN",
      });
    },
  });
  await expect(denied.get(scope)).rejects.toMatchObject({
    code: "PRISMATIC_EXECUTION_FORBIDDEN",
  });
  await expect(
    denied.payload({ ...scope, source: { kind: "trigger" } }),
  ).rejects.toMatchObject({ code: "PRISMATIC_EXECUTION_FORBIDDEN" });
  expect(FakeExecutionsApi.openStreams(api)).toBe(0);
  expect(FakeExecutionsApi.openStreams(denied)).toBe(0);
});

test("history is newest-first and sections/logs are chronological before paging", async () => {
  const early = "2026-10-15T00:00:00Z";
  const late = "2026-10-15T01:00:00Z";
  const store = new FakeExecutionStore([
    {
      execution: fakeExecutionState({ id: "early", startedAt: early }),
    },
    {
      execution: fakeExecutionState({
        id: "late",
        startedAt: late,
        codeKind: "code_native",
      }),
      sections: [
        { ...section("late-global", "late-raw"), startedAt: late },
        { ...section("early-global", "early-raw"), startedAt: early },
      ],
      logs: [
        { ...log("late-log", null), timestamp: late },
        { ...log("early-log", null), timestamp: early },
      ],
    },
  ]);
  const api = new FakeExecutionsApi({ store, assertLive: () => {} });
  const history = (await api.list({ instanceId: "instance", pageSize: 1 }))
    .state()
    .getReader();
  expect((await history.read()).value?.items[0].id).toBe("late");
  const sections = (
    await api.sections({ ...scope, executionId: "late", pageSize: 1 })
  )
    .state()
    .getReader();
  expect((await sections.read()).value?.items[0].id).toBe("early-global");
  const logs = (await api.logs({ ...scope, executionId: "late", pageSize: 1 }))
    .state()
    .getReader();
  expect((await logs.read()).value?.items[0].id).toBe("early-log");
  await Promise.all([history.cancel(), sections.cancel(), logs.cancel()]);
});
