let output = "Run /solis-history list <instanceId>, or get|sections|logs <instanceId> <executionId>.";
let interactive = false;
let generation = 0;
let active;
let history = [];
let historyInstance;
let currentInstance;
let selectedExecution;
let liveViews = {};
let tab = "details";
let selectedSection;
let connection = "idle";
let newestFirst = false;
let triggerState = { status: "idle" };
const clip = (value, max = 180) => typeof value === "string" ? (value.length > max ? value.slice(0, max) + "…" : value) : "—";
const time = (value) => typeof value === "string" ? value.replace("T", " ").slice(0, 19) : "—";
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const statusOf = (status) => ({
  queued: { label: "Queued", symbol: "◌", color: "subtle" },
  running: { label: "Running", symbol: "●", color: "warning" },
  succeeded: { label: "Succeeded", symbol: "✓", color: "success" },
  failed: { label: "Failed", symbol: "×", color: "error" },
  canceling: { label: "Canceling", symbol: "◌", color: "warning" },
  canceled: { label: "Canceled", symbol: "–", color: "subtle" },
}[status] ?? { label: "Waiting", symbol: "◌", color: "subtle" });
const duration = (start, end) => {
  const milliseconds = Date.parse(end) - Date.parse(start);
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return end ? "—" : "In progress";
  const seconds = milliseconds / 1000;
  return seconds < 60 ? seconds.toFixed(1) + "s" : Math.floor(seconds / 60) + "m " + Math.floor(seconds % 60) + "s";
};
const kindOf = (value) => value === "code_native" ? "Code native" : value === "low_code" ? "Low code" : "Loading";

async function selectExecution($, operation, instanceId, id, payload) {
  if (![instanceId, id].every((value) => typeof value === "string" && value.length > 0 && value.length <= 2048 && !/\s/.test(value))) return "Invalid IDs.";
  let input;
  if (operation === "run-flow-test") {
    if (payload !== undefined && !isRecord(payload)) return "The test payload must be a JSON object.";
    try {
      input = JSON.stringify(payload === undefined ? {} : { payload });
      if (new TextEncoder().encode(input).length > 16384) return "Test payload exceeds the 16 KiB input limit.";
    } catch { return "The test payload must be a JSON object."; }
  }
  const selected = ++generation;
  active?.abort();
  const controller = new AbortController();
  active = controller;
  output = "Connecting to frontend runtime…";
  const views = {};
  currentInstance = instanceId;
  selectedExecution = operation === "watch" ? id : undefined;
  liveViews = views;
  selectedSection = undefined;
  triggerState = { status: "idle" };
  tab = "details";
  connection = operation === "watch" ? "connecting" : "starting flow test";
  newestFirst = false;
  let deadline;
  let acknowledgmentTimer;
  let acknowledge;
  let acknowledged = false;
  let confirmedExecutionId;
  const summary = () => confirmedExecutionId
    ? (operation === "watch" ? "Opened execution " : "Flow test accepted. Execution ") +
      confirmedExecutionId + " on instance " + instanceId + ". Status: " +
      (["queued", "running", "succeeded", "failed", "canceling", "canceled", "unknown"].includes(views.get?.status)
        ? views.get.status : "awaiting execution status") +
      ". The private pane continues updating independently; logs and payloads are not in this tool result. Do not automatically retry a flow test."
    : "The helper has not confirmed an execution yet. Check history before retrying a flow test; an accepted test is not undone by stopping its watch.";
  const firstEvent = new Promise((resolve) => {
    acknowledge = (message) => {
      if (acknowledged) return;
      acknowledged = true;
      acknowledgmentTimer?.cancel();
      resolve(message);
    };
  });
  controller.signal.addEventListener("abort", () => {
    acknowledge("Execution watch stopped or replaced. Test cancellation does not undo a test already accepted; check history before retrying.");
  }, { once: true });
  try {
    const placed = await $.ui.open({ id: "solis-history", title: "Solis · live execution", focus: true, closeOnEscape: true });
    if (!placed.isPlaced || selected !== generation || controller.signal.aborted) {
      controller.abort();
      return "Native pane unavailable or selection replaced; no execution started.";
    }
    deadline = $.clock.after(125000, () => controller.abort());
    acknowledgmentTimer = $.clock.after(12000, () => {
      acknowledge(summary());
    });
    const stream = $.process.spawn({
      argv: ["node", $.plugin.root + "/helper/main.mjs", operation, instanceId, id],
      ...(input === undefined ? {} : { input }),
    }, { signal: controller.signal });
    void (async () => {
      let pending = "";
      let count = 0;
      let executionId;
      let closed = false;
      try {
        for await (const chunk of stream) {
          if (selected !== generation || controller.signal.aborted) break;
          if (chunk.stream !== "stdout") continue;
          pending += chunk.text;
          if (pending.length > 50000) throw new Error("bound");
          let newline;
          while ((newline = pending.indexOf("\n")) >= 0) {
            const line = pending.slice(0, newline);
            pending = pending.slice(newline + 1);
            if (line.length > 24000 || ++count > 1000) throw new Error("bound");
            const event = JSON.parse(line);
            if (!["ready", "started", "state", "closed"].includes(event.type) || event.instanceId !== instanceId || typeof event.executionId !== "string") throw new Error("event");
            if (!event.executionId || event.executionId.length > 2048 || /\s/.test(event.executionId) ||
                (executionId && event.executionId !== executionId) || closed) throw new Error("identity");
            if (operation === "watch" && event.executionId !== id) throw new Error("identity");
            executionId = event.executionId;
            confirmedExecutionId = executionId;
            closed = event.type === "closed";
            selectedExecution = event.executionId;
            connection = closed ? "watch ended" : "live";
            if (event.type === "ready") newestFirst = event.newestFirst === true;
            if (event.type === "state") {
              if (!["get", "sections", "logs"].includes(event.operation)) throw new Error("operation");
              if (!isRecord(event.data)) throw new Error("data");
              if (event.operation !== "get" && (
                !Array.isArray(event.data.items) || event.data.items.length > 10 ||
                event.data.items.some((item) => !isRecord(item))
              )) throw new Error("page");
              views[event.operation] = event.data;
            }
            if ((event.type === "state" && event.operation === "get") || closed)
              acknowledge(summary());
            output = JSON.stringify({ instanceId, executionId: event.executionId, state: event.type, views }, null, 2);
            if (output.length > 24000) throw new Error("bound");
            $.ui.invalidate("ui.render");
          }
        }
        if (pending || (!closed && !controller.signal.aborted && selected === generation)) throw new Error("partial");
      } catch {
        if (selected === generation && !controller.signal.aborted) {
          output = "Live helper ended or sent invalid output. Details withheld; check history before retrying a flow test.";
          connection = "error";
          acknowledge(confirmedExecutionId
            ? summary() + " Live observation failed; its displayed snapshot may be stale."
            : "Execution helper failed before a confirmed result. Details withheld; check history before retrying a flow test.");
        }
      } finally {
        deadline.cancel();
        controller.abort();
        if (selected === generation) {
          if (!closed && connection !== "error") connection = "watch stopped";
          $.ui.invalidate("ui.render");
        }
      }
    })();
    return await firstEvent;
  } catch {
    deadline?.cancel();
    controller.abort();
    if (selected === generation) {
      connection = "error";
      output = "Could not open live execution. Details withheld; check history before retrying a flow test.";
      $.ui.invalidate("ui.render");
    }
    return "Could not open live execution. Details withheld; check history before retrying a flow test.";
  }
}

async function loadTrigger($) {
  if (!selectedExecution || !currentInstance || triggerState.status === "loading") return;
  const selected = generation;
  triggerState = { status: "loading" };
  $.ui.invalidate("ui.render");
  try {
    const result = await $.process.run([
      "node", $.plugin.root + "/helper/main.mjs", "trigger", currentInstance, selectedExecution,
    ], { timeoutMs: 20000 });
    if (selected !== generation) return;
    if (result.exitCode !== 0 || result.stdout.length > 24000) throw new Error("payload");
    const data = JSON.parse(result.stdout).data;
    if (!isRecord(data) || !["available", "unavailable", "tooLarge"].includes(data.status) ||
        (data.status === "available" && (typeof data.json !== "string" || data.json.length > 12000)))
      throw new Error("payload");
    triggerState = data;
  } catch {
    if (selected === generation) triggerState = { status: "error" };
  }
  if (selected === generation) $.ui.invalidate("ui.render");
}

export function register(on) {
  on("session.start", async ($, e, next) => {
    interactive = e.isInteractive;
    await $.tool.register({
      name: "open_execution",
      description: "Read-only: open an existing execution by opaque instanceId and executionId in a private live pane. Does not run a test or return business data to model.",
      inputSchema: { type: "object", additionalProperties: false, properties: { instanceId: { type: "string" }, executionId: { type: "string" } }, required: ["instanceId", "executionId"] },
    });
    await $.tool.register({
      name: "run_flow_test",
      description: "SIDE EFFECT: run a flow test only when the user explicitly asks to run it. Requires system test instanceId and flowId; optional payload is a JSON request body matching the target flow's schema, passed unchanged. Opens returned execution live. Never use to open existing history. No automatic retry; may invoke external services.",
      inputSchema: { type: "object", additionalProperties: false, properties: {
        instanceId: { type: "string" }, flowId: { type: "string" },
        payload: { type: "object", additionalProperties: true, description: "Optional JSON trigger request body, at most 16 KiB." },
      }, required: ["instanceId", "flowId"] },
    });
    await $.command.register({ name: "solis-history", description: "Read-only Prismatic history (frontend remote code requires explicit trust)", argumentHint: "[list|get|sections|logs] <instanceId> [executionId]" });
    return next(e);
  });
  on("tool.call", { tool: "mcp__solis-history__open_execution" }, async ($, e) => ({
    result: await selectExecution($, "watch", e.instanceId, e.executionId),
  }));
  on("tool.call", { tool: "mcp__solis-history__run_flow_test" }, async ($, e) => ({
    result: await selectExecution($, "run-flow-test", e.instanceId, e.flowId, e.payload),
  }));
  on("ui.close", async ($, e, next) => {
    if (e.id === "solis-history") { generation += 1; active?.abort(); triggerState = { status: "idle" }; }
    return next(e);
  });
  on("session.end", async ($, e, next) => {
    generation += 1;
    active?.abort();
    triggerState = { status: "idle" };
    return next(e);
  });
  on("command.run", { command: "solis-history" }, async ($, e) => {
    const selected = ++generation;
    active?.abort();
    const args = e.args.trim() ? e.args.trim().split(/\s+/) : ["help"];
    if (args.length > 3 || !["help", "list", "get", "sections", "logs"].includes(args[0])) {
      await $.ui.log("Usage: /solis-history list <instanceId> | get|sections|logs <instanceId> <executionId>");
      return {};
    }
    try {
      const root = $.plugin.root;
      const result = await $.process.run(["node", root + "/helper/main.mjs", ...args], { timeoutMs: 25000 });
      if (selected !== generation) return {};
      output = result.exitCode === 0 && result.stdout.length <= 26000
        ? JSON.stringify(JSON.parse(result.stdout), null, 2)
        : "Solis snapshot failed. Check helper configuration/build and authorization; details withheld.";
      connection = "error";
      if (result.exitCode === 0 && result.stdout.length <= 26000) {
        const snapshot = JSON.parse(result.stdout);
        currentInstance = args[1];
        connection = "snapshot";
        newestFirst = false;
        selectedSection = undefined;
        triggerState = { status: "idle" };
        if (args[0] === "list") {
          historyInstance = args[1];
          history = Array.isArray(snapshot.data?.items) ? snapshot.data.items.slice(0, 10) : [];
          selectedExecution = undefined;
          liveViews = {};
        } else {
          selectedExecution = args[2];
          liveViews = { [args[0]]: snapshot.data };
          tab = args[0] === "get" ? "details" : args[0];
        }
      }
    } catch {
      if (selected !== generation) return {};
      output = "Solis helper unavailable. Build the plugin and check Node/helper configuration.";
      connection = "error";
    }
    if (interactive) {
      try {
        const placed = await $.ui.open({ id: "solis-history", title: "Prismatic · read-only", focus: true, closeOnEscape: true });
        if (placed.isPlaced) { $.ui.invalidate("ui.render"); return {}; }
      } catch { /* Surfaces without panes use a model-invisible log. */ }
    }
    await $.ui.log(output.slice(0, 12000));
    return {};
  });
  on("ui.render", { component: "Pane" }, async ($, e, next) => {
    if (e.requestId !== "solis-history") return next(e);
    const { Box, Text, Button, Code } = $.ui.resolve(e);
    const redraw = () => $.ui.invalidate("ui.render");
    const detail = liveViews.get;
    const logs = Array.isArray(liveViews.logs?.items) ? liveViews.logs.items.slice(0, 10) : [];
    const sections = Array.isArray(liveViews.sections?.items) ? liveViews.sections.items.slice(0, 10) : [];
    const visibleLogs = selectedSection ? logs.filter((log) => log.sectionId === selectedSection) : logs;
    const narrow = (e.props.bodyColumns ?? e.viewport.columns ?? 60) < 54;
    const badge = (status) => {
      const value = statusOf(status);
      return Text({ color: value.color, weight: "semibold", children: [value.symbol + " " + value.label] });
    };
    const caption = (text) => Text({ color: "subtle", size: "caption", children: [text] });
    const card = (children, color = "promptBorder") => Box({
      borderStyle: "round", borderColor: color, paddingX: 1,
      flexDirection: "column", children,
    });
    const empty = (title, hint) => card([
      Text({ weight: "semibold", children: [title] }),
      caption(hint),
    ]);
    const sectionName = sections.find((section) => section.sectionId === selectedSection)?.label;
    const observing = ["live", "connecting", "starting flow test"].includes(connection);
    const connectionLabel = ({
      live: "● Live updates",
      connecting: "◌ Connecting",
      "starting flow test": "◌ Starting test",
      "watch ended": "Snapshot",
      "watch stopped": "Updates stopped",
      snapshot: "Snapshot",
      idle: "Ready",
      error: "Connection error",
    })[connection] ?? "Ready";
    const tabs = Box({
      flexDirection: "row", columnGap: 1, flexWrap: "wrap",
      children: [
        ["details", "Overview", "1"],
        ["sections", "Sections (" + sections.length + ")", "2"],
        ["logs", "Logs (" + visibleLogs.length + ")", "3"],
        ["payload", "Trigger payload", "4"],
      ].map(([name, label, hotkey]) => Button({
        key: "tab-" + name,
        label: hotkey + " " + label,
        hotkey,
        variant: tab === name ? "primary" : "secondary",
        dimColor: tab !== name,
        onPress: async () => {
          tab = name;
          selectedSection = undefined;
          redraw();
          if (name === "payload" && triggerState.status === "idle") await loadTrigger($);
        },
      })),
    });
    const overview = [
      card([
        Text({ weight: "semibold", children: ["Timing"] }),
        caption("Started    " + time(detail?.startedAt)),
        caption("Finished   " + (detail?.endedAt ? time(detail.endedAt) : "Not finished")),
        Text({ children: ["Duration   " + duration(detail?.startedAt, detail?.endedAt)] }),
      ]),
      card([
        Text({ weight: "semibold", children: ["Run identifiers"] }),
        caption("Execution"),
        Text({ mono: true, wrap: "truncate-middle", children: [clip(selectedExecution, 2048)] }),
        caption("Instance"),
        Text({ mono: true, wrap: "truncate-middle", children: [clip(currentInstance, 2048)] }),
      ]),
      ...(detail?.error ? [card([
        Text({ color: "error", weight: "semibold", children: ["Execution failed"] }),
        Text({ children: [clip(detail.error, 1000)] }),
      ], "error")] : []),
    ];
    const sectionView = [
      caption("Select a section to inspect its logs in the loaded page."),
      ...sections.map((section, index) => card([
        Box({
          flexDirection: "row", justifyContent: "space-between", columnGap: 1, flexWrap: "wrap",
          children: [
            Button({
              key: "section-" + index,
              label: (index + 1) + ". " + clip(section.label, 80),
              plain: true,
              onPress: () => { selectedSection = section.sectionId; tab = "logs"; redraw(); },
            }),
            badge(section.error ? "failed" : section.endedAt ? "succeeded" : "running"),
          ],
        }),
        caption(time(section.startedAt) + " · " + duration(section.startedAt, section.endedAt)),
        ...(section.warning ? [Text({ color: "warning", children: [clip(section.warning, 400)] })] : []),
        ...(section.error ? [Text({ color: "error", children: [clip(section.error, 600)] })] : []),
      ])),
      ...(sections.length === 0 ? [empty(
        liveViews.sections ? "No CNI sections recorded" : "Waiting for sections…",
        liveViews.sections ? "This run has no sections on the first page." : "Sections will appear as the execution progresses.",
      )] : []),
    ];
    const logView = [
      Box({
        flexDirection: "row", justifyContent: "space-between", columnGap: 1, flexWrap: "wrap",
        children: [
          Text({ weight: "semibold", children: [selectedSection ? clip(sectionName ?? "Selected section", 60) : "Execution logs"] }),
          ...(selectedSection ? [Button({
            key: "all-logs", label: "All logs", hotkey: "a", plain: true,
            onPress: () => { selectedSection = undefined; redraw(); },
          })] : []),
        ],
      }),
      caption(newestFirst ? "Latest 10 entries · newest first" : "First 10 entries · oldest first"),
      ...visibleLogs.map((log) => {
        const severity = typeof log.severity === "string" ? log.severity.toLowerCase() : "info";
        const color = ["error", "fatal"].includes(severity) ? "error" : severity === "warn" ? "warning" : "subtle";
        const prefix = [
          Box({ width: 8, flexShrink: 0, children: [caption(time(log.timestamp).slice(11, 19))] }),
          Box({ width: 5, flexShrink: 0, children: [Text({ color, children: [severity.toUpperCase().slice(0, 5)] })] }),
        ];
        return narrow
          ? Box({ flexDirection: "column", children: [
            Box({ flexDirection: "row", columnGap: 1, children: prefix }),
            Text({ children: [clip(log.message, 1200)] }),
          ] })
          : Box({ flexDirection: "row", columnGap: 1, children: [
            ...prefix,
            Box({ flexGrow: 1, flexShrink: 1, children: [Text({ children: [clip(log.message, 1200)] })] }),
          ] });
      }),
      ...(visibleLogs.length === 0 ? [empty(
        liveViews.logs ? "No matching logs" : "Waiting for logs…",
        selectedSection ? "This section has no logs in the loaded page. Try All logs." : "New log entries will appear here while updates are live.",
      )] : []),
    ];
    const payloadView = [
      Text({ weight: "semibold", children: ["Original trigger payload"] }),
      caption("Loaded from this execution's stored result, not inferred from chat."),
      ...(triggerState.status === "available" ? [
        caption(clip(triggerState.encoding, 20).toUpperCase() + " · " + triggerState.bytes + " stored bytes"),
        Code({ key: "trigger-payload-code", language: "json", source: triggerState.json }),
      ] : [empty(
        ({
          idle: "Payload not loaded", loading: "Loading trigger payload…",
          unavailable: "Payload unavailable", tooLarge: "Payload exceeds the preview limit",
          error: "Could not load trigger payload",
        })[triggerState.status] ?? "Payload unavailable",
        triggerState.status === "loading"
          ? "Fetching a fresh descriptor and reading storage directly."
          : "Preview is bounded to 16 KiB. Expired or missing results may be retried.",
      )]),
      ...(triggerState.status !== "loading" ? [Button({
        key: "reload-trigger", label: "Reload payload", plain: true, onPress: () => loadTrigger($),
      })] : []),
      caption("Private view · payload content is not returned to the model."),
    ];
    const body = !selectedExecution && connection === "starting flow test"
      ? [empty("Starting flow test…", "Waiting for the platform to return its execution ID. No automatic retries.")]
      : !selectedExecution
      ? [
        Text({ weight: "semibold", size: "heading", children: ["Execution history"] }),
        caption("Choose a run to follow its progress, sections and logs."),
        ...history.map((execution, index) => card([
          Box({ flexDirection: "row", justifyContent: "space-between", columnGap: 1, flexWrap: "wrap", children: [
            Button({
              key: "execution-" + index,
              label: (index + 1) + ". " + clip(execution.flow?.name, 60),
              hotkey: String((index + 1) % 10),
              plain: true,
              onPress: () => selectExecution($, "watch", historyInstance, execution.id),
            }),
            badge(execution.status),
          ] }),
          caption(time(execution.startedAt) + " · " + duration(execution.startedAt, execution.endedAt)),
        ])),
        ...(history.length === 0 ? [empty("No history loaded", "Use /solis-history list <instanceId> to choose a run.")] : []),
      ]
      : [
        Box({ flexDirection: "row", justifyContent: "space-between", children: [
          Button({ key: "back", label: "← History", hotkey: "b", plain: true, onPress: () => {
          generation += 1;
          active?.abort();
          selectedExecution = undefined;
          connection = "snapshot";
          triggerState = { status: "idle" };
          redraw();
          } }),
          ...(observing ? [Button({ key: "stop-watch", label: "Stop updates", hotkey: "s", plain: true, onPress: () => {
            generation += 1;
            active?.abort();
            connection = "watch stopped";
            if (triggerState.status === "loading") triggerState = { status: "idle" };
            redraw();
          } })] : []),
        ] }),
        card([
          Text({ size: "heading", weight: "semibold", children: [clip(detail?.flow?.name, 100)] }),
          Box({ flexDirection: "row", columnGap: 2, flexWrap: "wrap", children: [
            badge(detail?.status),
            caption(kindOf(detail?.codeKind) + (detail?.isTest ? " · Test" : "")),
            caption(duration(detail?.startedAt, detail?.endedAt)),
          ] }),
        ], statusOf(detail?.status).color),
        tabs,
        ...(tab === "details" ? overview : tab === "sections" ? sectionView : tab === "payload" ? payloadView : logView),
      ];
    return Box({ flexDirection: "column", padding: 1, gap: 1, children: [
      Box({ flexDirection: "row", justifyContent: "space-between", columnGap: 1, flexWrap: "wrap", children: [
        Text({ weight: "semibold", children: ["SOLIS  /  EXECUTIONS"] }),
        Text({ color: connection === "live" ? "success" : connection === "error" ? "error" : "subtle", children: [connectionLabel] }),
      ] }),
      ...body,
      ...(connection === "error" || connection === "idle" ? [Text({ children: [clip(output, 1000)] })] : []),
      caption(selectedExecution
        ? "1 Overview · 2 Sections · 3 Logs · 4 Payload · b History" + (observing ? " · s Stop" : "") + " · Esc close"
        : "Private view · 1–9 / 0 select a run · Tab / Enter navigate · Esc close"),
    ] });
  });
}
