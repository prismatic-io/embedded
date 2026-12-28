import { createNodeClient } from "../dist/solis-node.mjs";
import { fileURLToPath } from "node:url";
import { realpathSync } from "node:fs";
import { loadTriggerPayload, readTestInput } from "./payload.mjs";

export const parseCommand = (args) => {
  const [operation = "help", instanceId, executionId, extra] = args;
  if (operation === "help" && args.length <= 1) return { operation };
  if (!["list", "get", "sections", "logs", "trigger"].includes(operation) ||
      !instanceId || (operation !== "list" && !executionId) ||
      extra || (operation === "list" && executionId)) throw new Error("usage");
  return { operation, instanceId, executionId };
};

export const snapshot = async (observation) => {
  let reader;
  try {
    reader = observation.state().getReader();
    const result = await reader.read();
    if (result.done) throw new Error("empty");
    return result.value;
  } finally {
    try { await reader?.cancel(); }
    finally { observation[Symbol.dispose](); }
  }
};

export const watchExecution = async ({ client, input, emit, signal, newestFirst = false }) => {
  const observations = [];
  const readers = [];
  let closed = false;
  const stop = () => {
    for (const reader of readers) void reader.cancel().catch(() => {});
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    await Promise.all(["get", "sections", "logs"].map(async (operation) => {
      const observation = await client.executions[operation]({
        ...input, ...(operation === "get" ? {} : { pageSize: 10 }),
        ...(operation === "logs" && newestFirst ? { newestFirst: true } : {}),
      });
      if (closed) { observation[Symbol.dispose](); return; }
      observations.push(observation);
      if (signal.aborted) return;
      const reader = observation.state().getReader();
      readers.push(reader);
      while (!signal.aborted) {
        const result = await reader.read();
        if (result.done) break;
        emit({ type: "state", operation, ...input, data: result.value });
      }
    }));
  } finally {
    closed = true;
    signal.removeEventListener("abort", stop);
    await Promise.all(readers.map((reader) => reader.cancel().catch(() => {})));
    for (const observation of observations) observation[Symbol.dispose]();
  }
};

const run = async () => {
  const args = process.argv.slice(2);
  const live = ["watch", "run-flow-test"].includes(args[0]);
  const command = live
    ? { operation: args[0], instanceId: args[1], executionId: args[2] }
    : parseCommand(args);
  if (live && (args.length !== 3 || !args[1] || !args[2])) throw new Error("usage");
  if (command.operation === "help") return { usage: "list <instanceId> | get|sections|logs <instanceId> <executionId>", readOnly: true };
  const env = process.env;
  if (env.SOLIS_TRUST_REMOTE_CODE !== "true" || !env.SOLIS_FRONTEND_ORIGIN ||
      !env.SOLIS_SESSION_SCOPE || !env.SOLIS_ACCESS_TOKEN) throw new Error("configuration");
  const client = createNodeClient({
    prismaticUrl: env.SOLIS_FRONTEND_ORIGIN,
    trustRemoteCode: true,
    allowInsecureLocalhost: env.SOLIS_ALLOW_LOCALHOST === "true",
    cacheDir: env.SOLIS_CACHE_DIR,
    session: { scope: env.SOLIS_SESSION_SCOPE, getAccessToken: async () => env.SOLIS_ACCESS_TOKEN },
  });
  const controller = new AbortController();
  const stop = () => { controller.abort(); client.dispose(); };
  const deadline = setTimeout(stop, live ? 120000 : 18000);
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  try {
    const runtimeInfo = await client.runtimeInfo();
    if (live) {
      const emit = (event) => {
        const serialized = JSON.stringify(event);
        if (serialized.includes(env.SOLIS_ACCESS_TOKEN)) throw new Error("credential-in-output");
        if (serialized.length > 24000) throw new Error("output-bound");
        process.stdout.write(serialized + "\n");
      };
      let input = { instanceId: command.instanceId, executionId: command.executionId };
      if (command.operation === "run-flow-test") {
        if (!runtimeInfo.capabilities.includes("flowTests")) throw new Error("unsupported");
        const payload = await readTestInput(process.stdin);
        const result = await client.executions.runFlowTest({
          instanceId: command.instanceId, flowId: command.executionId,
          ...(payload === undefined ? {} : { payload: JSON.stringify(payload), contentType: "application/json" }),
        });
        if (result.instanceId !== command.instanceId || typeof result.executionId !== "string" || !result.executionId) throw new Error("identity");
        input = { instanceId: result.instanceId, executionId: result.executionId };
        emit({ type: "started", ...input });
      }
      const newestFirst = runtimeInfo.capabilities.includes("recentExecutionLogs");
      emit({ type: "ready", runtimeInfo, newestFirst, ...input });
      await watchExecution({ client, input, emit, signal: controller.signal, newestFirst });
      emit({ type: "closed", ...input });
      return;
    }
    const input = { instanceId: command.instanceId, ...(command.operation === "list" ? {} : { executionId: command.executionId }) };
    if (command.operation === "trigger") {
      const data = await loadTriggerPayload({ client, input, signal: controller.signal });
      const result = { operation: "trigger", data };
      if (JSON.stringify(result).includes(env.SOLIS_ACCESS_TOKEN)) throw new Error("credential-in-output");
      return result;
    }
    const observation = command.operation === "list"
      ? await client.executions.list({ ...input, pageSize: 10 })
      : command.operation === "get" ? await client.executions.get(input)
      : command.operation === "sections" ? await client.executions.sections({ ...input, pageSize: 10 })
      : await client.executions.logs({ ...input, pageSize: 10 });
    const data = await snapshot(observation);
    const result = { runtimeInfo, operation: command.operation, data };
    const serialized = JSON.stringify(result);
    if (serialized.includes(env.SOLIS_ACCESS_TOKEN)) throw new Error("credential-in-output");
    if (serialized.length > 24000) return { runtimeInfo, operation: command.operation, error: "Snapshot exceeds 24000 characters; omitted for privacy and output bounds." };
    return result;
  } finally {
    clearTimeout(deadline);
    process.removeListener("SIGTERM", stop);
    process.removeListener("SIGINT", stop);
    client.dispose();
  }
};

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) {
  try { const result = await run(); if (result !== undefined) console.log(JSON.stringify(result)); }
  catch { process.stderr.write("Solis snapshot failed. Check command, helper environment, authorization and frontend runtime compatibility. Remote error details omitted.\n"); process.exitCode = 1; }
}
