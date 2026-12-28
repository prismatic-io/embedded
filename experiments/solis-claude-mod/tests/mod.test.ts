import { expect, mock, test } from "claude-code/testing";

test("live tool uses documented spawn stream and private summary", async ($, on) => {
  let argv;
  mock.clock(on);
  on("ui.open", () => ({ value: { isPlaced: true } }));
  on("process.spawn", async function* ($, e) {
    argv = e.argv;
    yield { stream: "stdout", text: '{"type":"state","operation":"get","instanceId":"i","executionId":"e","data":{"status":"running"}}\n' };
    yield { stream: "stdout", text: '{"type":"state","operation":"logs","instanceId":"i","executionId":"e","data":{"items":[{"message":"PRIVATE"}]}}\n' };
    return { value: { code: 0, signal: null } };
  });
  const result = await $.tool.call({ tool: "mcp__solis-history__open_execution", instanceId: "i", executionId: "e" });
  expect(JSON.stringify(result)).not.toContain("PRIVATE");
  expect(JSON.stringify(result)).toContain("Opened execution e on instance i");
  expect(JSON.stringify(result)).toContain("Status: running");
  expect(JSON.stringify(result)).toContain("private pane");
  expect(argv?.slice(2)).toEqual(["watch", "i", "e"]);
});

test("native history rows, sections, logs and back navigate without model turns", async ($, on) => {
  on("ui.open", () => ({ value: { isPlaced: true } }));
  on("ui.log", () => ({ value: undefined }));
  mock.clock(on);
  on("process.run", () => ({ value: { exitCode: 0, stdout: JSON.stringify({ data: {
    items: [{ id: "e", flow: { name: "CNI fixture" }, status: "running", startedAt: "2026-01-01T00:00:00Z" }],
  } }), stderr: "" } }));
  on("process.spawn", async function* () {
    const base = { instanceId: "i", executionId: "e" };
    for (const event of [
      { type: "ready", newestFirst: true },
      { type: "state", operation: "get", data: { flow: { name: "CNI fixture" }, status: "succeeded", codeKind: "code_native", isTest: true } },
      { type: "state", operation: "sections", data: { items: [{ label: "Fetch records", sectionId: "section", endedAt: "2026-01-01" }] } },
      { type: "state", operation: "logs", data: { items: [
        { sectionId: "section", message: "Matched private log", severity: "info" },
        { sectionId: "different", message: "Other section", severity: "info" },
      ] } },
      { type: "closed" },
    ]) yield { stream: "stdout", text: JSON.stringify({ ...base, ...event }) + "\n" };
    return { value: { code: 0, signal: null } };
  });
  for (const surface of ["terminal", "desktop", "vscode"] as const) {
    await $.command.run({ command: "solis-history", args: "list i" });
    const ui = await $.ui.mount({
      plugin: "solis-history", component: "Pane", requestId: "solis-history", surface,
      viewport: { columns: 100, rows: 30 },
      props: { title: "Solis", isFocused: true, bodyColumns: 60, placement: "inline", scroll: { offset: 0, bodyRows: 10 }, view: {} },
    });
    await ui.press({ key: "execution-0" });
    expect((await ui.find({ type: "Box" }))?.props).toMatchObject({ padding: 1, gap: 1 });
    expect((await ui.find({ type: "Text", text: "✓ Succeeded" }))?.props).toMatchObject({
      color: "success", weight: "semibold",
    });
    expect((await ui.find({ key: "tab-details" }))?.props).toMatchObject({
      variant: "primary", hotkey: "1",
    });
    expect(await ui.find({ type: "Text", text: "Run identifiers" })).toBeDefined();
    await ui.press({ key: "tab-sections" });
    expect((await ui.find({ key: "tab-sections" }))?.props).toMatchObject({ variant: "primary" });
    expect(await ui.find({ key: "section-0" })).toBeDefined();
    await ui.press({ key: "section-0" });
    expect(await ui.find({ type: "Text", text: /Matched private log/ })).toBeDefined();
    expect(await ui.find({ type: "Text", text: /Other section/ })).toBeUndefined();
    await ui.press({ key: "all-logs" });
    expect(await ui.find({ type: "Text", text: /Other section/ })).toBeDefined();
    await ui.press({ key: "tab-logs" });
    expect(await ui.find({ type: "Text", text: /Other section/ })).toBeDefined();
    await ui.press({ key: "back" });
    expect(await ui.find({ key: "execution-0" })).toBeDefined();
    await ui.unmount();
  }
});

test("flow-test tools return the confirmed execution and safe status, not private diagnostics", async ($, on) => {
  mock.clock(on);
  on("ui.open", () => ({ value: { isPlaced: true } }));
  on("process.spawn", async function* () {
    const base = { instanceId: "i", executionId: "new-test" };
    for (const event of [
      { type: "started" },
      { type: "ready", newestFirst: true },
      { type: "state", operation: "logs", data: { items: [{ message: "PRIVATE LOG" }] } },
      { type: "state", operation: "get", data: {
        status: "succeeded", flow: { name: "PRIVATE FLOW" }, error: "PRIVATE ERROR",
      } },
      { type: "closed" },
    ]) yield { stream: "stdout", text: JSON.stringify({ ...base, ...event }) + "\n" };
    return { value: { code: 0, signal: null } };
  });
  const result = await $.tool.call({ tool: "mcp__solis-history__run_flow_test", instanceId: "i", flowId: "f" });
  expect(result.result).toContain("Flow test accepted. Execution new-test on instance i");
  expect(result.result).toContain("Status: succeeded");
  expect(result.result).not.toContain("PRIVATE");
});

test("JSON payload is passed unchanged through stdin, never argv or model-facing results", async ($, on) => {
  mock.clock(on);
  const payload = { records: 5, verbose: true, privateNote: "PRIVATE BODY" };
  let request;
  on("ui.open", () => ({ value: { isPlaced: true } }));
  on("process.spawn", async function* ($, e) {
    request = e;
    yield { stream: "stdout", text: '{"type":"state","operation":"get","instanceId":"i","executionId":"e","data":{"status":"running"}}\n' };
    yield { stream: "stdout", text: '{"type":"closed","instanceId":"i","executionId":"e"}\n' };
    return { value: { code: 0, signal: null } };
  });
  const result = await $.tool.call({
    tool: "mcp__solis-history__run_flow_test", instanceId: "i", flowId: "f", payload,
  });
  expect(JSON.parse(request.input)).toEqual({ payload });
  expect(request.argv.slice(2)).toEqual(["run-flow-test", "i", "f"]);
  expect(JSON.stringify(result)).not.toContain("PRIVATE BODY");
});

test("trigger payload tab loads stored data privately and can retry", async ($, on) => {
  let reads = 0;
  const json = JSON.stringify({ records: 5, note: "PRIVATE TRIGGER" }, null, 2);
  on("ui.log", () => ({ value: undefined }));
  on("process.run", ($, e) => {
    if (e.argv[2] === "trigger") {
      reads += 1;
      expect(e.argv.slice(2)).toEqual(["trigger", "i", "e"]);
      return { value: { exitCode: 0, stderr: "", stdout: JSON.stringify({
        data: { status: "available", encoding: "msgpack", bytes: 30, json },
      }) } };
    }
    return { value: { exitCode: 0, stderr: "", stdout: '{"data":{"status":"succeeded","flow":{"name":"Fixture"}}}' } };
  });
  for (const surface of ["terminal", "desktop", "vscode"] as const) {
    expect(await $.command.run({ command: "solis-history", args: "get i e" })).toEqual({});
    const ui = await $.ui.mount({
      plugin: "solis-history", component: "Pane", requestId: "solis-history", surface,
      viewport: { columns: 100, rows: 30 },
      props: { title: "Solis", isFocused: true, bodyColumns: 60, placement: "inline", scroll: { offset: 0, bodyRows: 10 }, view: {} },
    });
    const before = reads;
    await ui.press({ key: "tab-payload" });
    expect(reads).toBe(before + 1);
    expect((await ui.find({ type: "Code" }))?.props).toMatchObject({ source: json, language: "json" });
    await ui.press({ key: "reload-trigger" });
    expect(reads).toBe(before + 2);
    await ui.unmount();
  }
});

test("invalid or oversized payload is rejected before opening a mutation helper", async ($, on) => {
  let started = false;
  on("process.spawn", async function* () { started = true; return { value: { code: 0, signal: null } }; });
  for (const payload of [[], "not an object", { text: "x".repeat(17000) }]) {
    const result = await $.tool.call({ tool: "mcp__solis-history__run_flow_test", instanceId: "i", flowId: "f", payload });
    expect(result.result).toMatch(/JSON object|16 KiB/);
  }
  expect(started).toBe(false);
});

test("stop updates keeps the last snapshot available to inspect", async ($, on) => {
  const clock = mock.clock(on);
  on("ui.open", () => ({ value: { isPlaced: true } }));
  on("process.spawn", async function* () {
    yield { stream: "stdout", text: '{"type":"state","operation":"get","instanceId":"i","executionId":"e","data":{"flow":{"name":"Retained result"},"status":"running"}}\n' };
    await clock.sleep(200000);
    return { value: { code: 0, signal: null } };
  });
  await $.tool.call({ tool: "mcp__solis-history__open_execution", instanceId: "i", executionId: "e" });
  const ui = await $.ui.mount({
    plugin: "solis-history", component: "Pane", requestId: "solis-history", surface: "terminal",
    viewport: { columns: 80, rows: 30 },
    props: { title: "Solis", isFocused: true, bodyColumns: 36, placement: "inline", scroll: { offset: 0, bodyRows: 10 }, view: {} },
  });
  await ui.press({ key: "stop-watch" });
  expect(await ui.find({ type: "Text", text: "Updates stopped" })).toBeDefined();
  expect(await ui.find({ type: "Text", text: "Retained result" })).toBeDefined();
  await ui.press({ key: "tab-logs" });
  expect(await ui.find({ type: "Text", text: "Execution logs" })).toBeDefined();
  await clock.advance(200000);
  await ui.unmount();
});

test("malformed, partial and wrong-scope events fail closed in native pane", async ($, on) => {
  mock.clock(on);
  on("ui.open", () => ({ value: { isPlaced: true } }));
  let text = "";
  on("process.spawn", async function* () {
    yield { stream: "stdout", text };
    return { value: { code: 1, signal: null } };
  });
  for (const invalid of [
    '{"private":"do not expose"}\n',
    '{"type":"state"',
    '{"type":"state","operation":"logs","instanceId":"wrong","executionId":"e","data":"do not expose"}\n',
    '{"type":"state","operation":"logs","instanceId":"i","executionId":"e","data":{"items":[null]}}\n',
    '{"type":"state","operation":"get","instanceId":"i","executionId":"e","data":null}\n',
  ]) {
    text = invalid;
    const result = await $.tool.call({ tool: "mcp__solis-history__open_execution", instanceId: "i", executionId: "e" });
    expect(JSON.stringify(result)).not.toContain("do not expose");
    const ui = await $.ui.mount({
      plugin: "solis-history", component: "Pane", requestId: "solis-history", surface: "terminal",
      viewport: { columns: 100, rows: 30 },
      props: { title: "Solis", isFocused: true, bodyColumns: 60, placement: "inline", scroll: { offset: 0, bodyRows: 10 }, view: {} },
    });
    expect(await ui.find({ type: "Text", text: /invalid output/ })).toBeDefined();
    expect(await ui.find({ type: "Text", text: /do not expose/ })).toBeUndefined();
    await ui.unmount();
  }
});

test("unavailable pane starts neither read watch nor flow-test mutation", async ($, on) => {
  let started = false;
  on("ui.open", () => ({ value: { isPlaced: false, reason: "no surface" } }));
  on("process.spawn", async function* () {
    started = true;
    return { value: { code: 0, signal: null } };
  });
  for (const tool of ["open_execution", "run_flow_test"]) {
    const result = await $.tool.call({ tool: "mcp__solis-history__" + tool, instanceId: "i", executionId: "e", flowId: "f" });
    expect(JSON.stringify(result)).toContain("no execution started");
  }
  expect(started).toBe(false);
});

test("replacement generations ignore delayed output and timeout stops the watch", async ($, on) => {
  const clock = mock.clock(on);
  on("ui.open", () => ({ value: { isPlaced: true } }));
  on("process.spawn", async function* ($, e) {
    const executionId = e.argv[4];
    yield { stream: "stdout", text: JSON.stringify({ type: "ready", instanceId: "i", executionId }) + "\n" };
    await clock.sleep(50);
    yield { stream: "stdout", text: JSON.stringify({
      type: "state", instanceId: "i", executionId, operation: "get",
      data: { flow: { name: executionId }, status: "running" },
    }) + "\n" };
    await clock.sleep(200000);
    return { value: { code: 0, signal: null } };
  });
  const old = $.tool.call({ tool: "mcp__solis-history__open_execution", instanceId: "i", executionId: "old" });
  const current = $.tool.call({ tool: "mcp__solis-history__open_execution", instanceId: "i", executionId: "new" });
  await clock.advance(50);
  await old;
  await current;
  const ui = await $.ui.mount({
    plugin: "solis-history", component: "Pane", requestId: "solis-history", surface: "terminal",
    viewport: { columns: 100, rows: 30 },
    props: { title: "Solis", isFocused: true, bodyColumns: 60, placement: "inline", scroll: { offset: 0, bodyRows: 10 }, view: {} },
  });
  expect(await ui.find({ type: "Text", text: /^new$/ })).toBeDefined();
  expect(await ui.find({ type: "Text", text: /^old$/ })).toBeUndefined();
  await clock.advance(125000);
  await clock.advance(200000);
  expect(await ui.find({ type: "Text", text: /Updates stopped/ })).toBeDefined();
  await ui.unmount();
});

test("session end prevents later helper updates", async ($, on) => {
  const clock = mock.clock(on);
  on("ui.open", () => ({ value: { isPlaced: true } }));
  on("session.end", () => ({ sessionId: "session" }));
  on("process.spawn", async function* () {
    yield { stream: "stdout", text: '{"type":"ready","instanceId":"i","executionId":"e"}\n' };
    await clock.sleep(100);
    yield { stream: "stdout", text: '{"type":"state","operation":"get","instanceId":"i","executionId":"e","data":{"flow":{"name":"late update"},"status":"succeeded"}}\n' };
    return { value: { code: 0, signal: null } };
  });
  const opening = $.tool.call({ tool: "mcp__solis-history__open_execution", instanceId: "i", executionId: "e" });
  await clock.advance(1);
  await $.session.end({ reason: "clear" });
  await opening;
  await clock.advance(100);
  const ui = await $.ui.mount({
    plugin: "solis-history", component: "Pane", requestId: "solis-history", surface: "terminal",
    viewport: { columns: 100, rows: 30 },
    props: { title: "Solis", isFocused: true, bodyColumns: 60, placement: "inline", scroll: { offset: 0, bodyRows: 10 }, view: {} },
  });
  expect(await ui.find({ type: "Text", text: /late update/ })).toBeUndefined();
  await ui.unmount();
});

test("uses packaged helper argv and keeps fallback outside model context", async ($, on) => {
  let argv;
  let logged;
  on("process.run", ($, e) => {
    argv = e.argv;
    return { value: { exitCode: 0, stdout: JSON.stringify({ data: "fixture snapshot" }), stderr: "" } };
  });
  on("ui.log", ($, e) => { logged = e.text; return { value: undefined }; });
  const answer = await $.command.run({ command: "solis-history", args: "get instance execution;touch" });
  expect(answer).toEqual({});
  expect(argv?.[0]).toBe("node");
  expect(argv?.[1]).toMatch(/\/solis-claude-mod\/helper\/main.mjs$/);
  expect(argv?.slice(2)).toEqual(["get", "instance", "execution;touch"]);
  expect(logged).toContain("fixture snapshot");
});

test("rejects mutation names without starting helper", async ($, on) => {
  let started = false;
  on("process.run", () => { started = true; return { deny: "must not run" }; });
  on("ui.log", () => ({ value: undefined }));
  expect(await $.command.run({ command: "solis-history", args: "deploy instance" })).toEqual({});
  expect(started).toBe(false);
});

test("draws snapshots in a native pane", async ($, on) => {
  on("session.start", () => ({ cwd: "/work" }));
  on("tool.register", () => ({ value: undefined }));
  on("command.register", () => ({ value: undefined }));
  on("process.run", () => ({ value: { exitCode: 0, stdout: '{"data":{"items":[{"id":"e","flow":{"name":"native fixture"},"status":"succeeded"}]}}', stderr: "" } }));
  on("ui.open", () => ({ value: { isPlaced: true } }));
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: "/work" });
  expect(await $.command.run({ command: "solis-history", args: "list instance" })).toEqual({});
  for (const surface of ["terminal", "desktop", "vscode"] as const) {
    const ui = await $.ui.mount({
      plugin: "solis-history", component: "Pane", requestId: "solis-history", surface,
      viewport: { columns: 100, rows: 30 },
      props: { title: "Prismatic", isFocused: true, bodyColumns: 60, placement: "inline", scroll: { offset: 0, bodyRows: 10 }, view: {} },
    });
    expect(await ui.find({ key: "execution-0" })).toBeDefined();
    await ui.unmount();
  }
});
