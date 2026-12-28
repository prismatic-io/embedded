import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { encode } from "../dist/payload-codec.mjs";
import { createDemoFlow } from "./demo-flow.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
assert(process.env.SOLIS_FRONTEND_ROOT, "Set SOLIS_FRONTEND_ROOT to the frontend repository root.");
const frontend = resolve(process.env.SOLIS_FRONTEND_ROOT, "frontend");
const temp = await mkdtemp(join(root, ".fixture-"));
const token = randomBytes(32).toString("hex");
const requests = [];
const flow = createDemoFlow();
let server;
let origin;
let requestFailure;
let mutationCount = 0;
const page = (items, size = 100) => ({
  nodes: items.slice(0, size),
  pageInfo: { endCursor: items.length > size ? "older" : null, hasNextPage: items.length > size },
});
try {
  // Build the same frontend source used by real clients, without altering it.
  const publisher = join(temp, "publisher.mjs");
  await copyFile(join(frontend, "scripts/buildSolisRuntime.mjs"), publisher);
  assert.deepEqual(await readFile(publisher), await readFile(join(frontend, "scripts/buildSolisRuntime.mjs")));
  const { buildSolisRuntime } = await import(pathToFileURL(publisher).href);
  const published = await buildSolisRuntime({
    sourceRoot: join(frontend, "src/headless/runtime"), outputRoot: join(temp, "public"),
  });
  server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, "http://127.0.0.1").pathname;
      requests.push(path);
      if (path === "/api") {
        assert.equal(req.headers.authorization, `Bearer ${token}`);
        let text = "";
        for await (const bytes of req) text += bytes;
        const { query, variables } = JSON.parse(text);
        res.setHeader("content-type", "application/json");
        if (query.includes("mutation headlessRunFlowTest")) {
          assert.equal(variables.flowId, "flow");
          assert(query.includes("asynchronous: true"));
          assert(!variables.contentType || variables.contentType === "application/json");
          mutationCount += 1;
          const payload = variables.payload === undefined ? null : JSON.parse(variables.payload);
          const id = flow.start(payload);
          res.end(JSON.stringify({ data: { testIntegrationFlow: {
            errors: [], testIntegrationFlowResult: {
              statusCode: 202, execution: { id, instance: { id: "system-instance" }, flow: { id: "flow" } },
            },
          } } }));
          return;
        }
        assert.match(query, /^\s*query/);
        assert.equal(variables.instanceId, "system-instance");
        if (query.includes("query headlessFlowTestScope")) {
          res.end(JSON.stringify({ data: { instance: {
            isSystem: true, flowConfigs: { nodes: [{ flow: { id: "flow" } }] },
          } } }));
          return;
        }
        const records = variables.executionId
          ? [flow.snapshot(variables.executionId)].filter(Boolean) : flow.list();
        const nodes = records.map((run) => {
          const storedUrl = `${origin}/stored/${encodeURIComponent(run.id)}`;
          const logs = run.logs.nodes
            .filter((log) => !variables.sectionId || log.sectionId === variables.sectionId)
            .sort((a, b) => variables.direction === "DESC"
              ? b.timestamp.localeCompare(a.timestamp) : a.timestamp.localeCompare(b.timestamp));
          return {
            ...run,
            logs: page(logs, variables.pageSize),
            executionSections: page(run.executionSections.nodes, variables.pageSize),
            ...(query.includes("headlessTriggerPayload") ? {
              requestPayloadUrl: storedUrl, requestPayloadMetadataUrl: storedUrl,
            } : {}),
          };
        });
        res.end(JSON.stringify({ data: { executionResults: {
          nodes: nodes.slice(0, variables.pageSize ?? 100),
          pageInfo: { endCursor: null, hasNextPage: false },
        } } }));
      } else {
        assert.equal(req.headers.authorization, undefined);
        if (path.startsWith("/stored/")) {
          const stored = flow.payload(decodeURIComponent(path.slice("/stored/".length)));
          if (!stored.found) { res.writeHead(404).end(); return; }
          const bytes = encode(stored.body);
          res.setHeader("content-type", "application/msgpack");
          res.setHeader("content-length", bytes.byteLength);
          res.end(req.method === "HEAD" ? undefined : bytes);
          return;
        }
        assert([published.manifest.module, "/headless/runtime/v1/manifest.json"].includes(path));
        res.end(await readFile(join(temp, "public", path.endsWith("manifest.json")
          ? "manifest.json" : `modules/${published.manifest.sha256}.mjs`)));
      }
    } catch (error) {
      requestFailure = error;
      res.writeHead(500).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  const env = {
    PATH: process.env.PATH, HOME: process.env.HOME,
    SOLIS_FRONTEND_ORIGIN: origin, SOLIS_SESSION_SCOPE: "local-fixture-only",
    SOLIS_ACCESS_TOKEN: token, SOLIS_TRUST_REMOTE_CODE: "true",
    SOLIS_ALLOW_LOCALHOST: "true", SOLIS_CACHE_DIR: join(temp, "cache"),
  };
  const invoke = (command, args, interactive = false) => new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: root, env: interactive ? { ...process.env, ...env } : env,
      stdio: interactive ? "inherit" : ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    if (!interactive) {
      child.stdout.on("data", (bytes) => { stdout += bytes; });
      child.stderr.resume();
    }
    child.on("error", reject);
    child.on("exit", (code) => code === 0 ? resolve(stdout)
      : reject(new Error("Fixture child failed; remote details withheld.")));
  });
  const watchTest = (payload, expectedStatus) => new Promise((resolveEvents, reject) => {
    const child = spawn(process.execPath, [
      join(root, "helper/main.mjs"), "run-flow-test", "system-instance", "flow",
    ], { cwd: root, env, stdio: ["pipe", "pipe", "pipe"] });
    child.stdin.end(JSON.stringify({ payload }));
    const observed = [];
    let pending = "";
    let stopping = false;
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Live fixture timed out"));
    }, 20000);
    child.on("error", reject);
    child.stderr.resume();
    child.stdout.on("data", (bytes) => {
      try {
        pending += bytes.toString();
        let newline;
        while ((newline = pending.indexOf("\n")) >= 0) {
          const line = pending.slice(0, newline);
          pending = pending.slice(newline + 1);
          assert(!line.includes(token));
          observed.push(JSON.parse(line));
        }
        const terminal = observed.some((event) =>
          event.operation === "get" && event.data.status === expectedStatus);
        const completeSections = observed.some((event) =>
          event.operation === "sections" && event.data.items.length &&
          event.data.items.every((section) => section.endedAt));
        const expectedLogs = observed.some((event) => event.operation === "logs" &&
          event.data.items.some((log) => expectedStatus === "failed"
            ? log.severity === "error" : log.message.startsWith("Completed ")));
        if (!stopping && terminal && completeSections && expectedLogs) {
          stopping = true;
          child.kill("SIGTERM");
        }
      } catch (error) {
        child.kill("SIGKILL");
        clearTimeout(timeout);
        reject(error);
      }
    });
    child.on("exit", (code) => {
      clearTimeout(timeout);
      code === 0 ? resolveEvents(observed) : reject(new Error("Live fixture child failed"));
    });
  });
  console.log(`Local-only fixture origin: ${origin}`);
  console.log(`Actual frontend artifact: ${published.manifest.sha256}`);
  for (const operation of ["list", "get", "sections", "logs"]) {
    const text = await invoke(process.execPath, [
      join(root, "helper/main.mjs"), operation, "system-instance",
      ...(operation === "list" ? [] : ["execution"]),
    ]);
    assert(!text.includes(token));
    const result = JSON.parse(text);
    assert.equal(result.runtimeInfo.sha256, published.manifest.sha256);
    assert(result.runtimeInfo.capabilities.includes("executions"));
    console.log(`${operation}: frontend-backed snapshot passed`);
  }
  for (const [payload, outcome] of [
    [{ records: 14, verbose: true, warn: true, delayMs: 250 }, "succeeded"],
    [{ records: 2, failAt: "fetch", delayMs: 250 }, "failed"],
  ]) {
    const events = await watchTest(payload, outcome);
    const executionId = events.find((event) => event.type === "started").executionId;
    const states = events.filter((event) => event.operation === "get").map((event) => event.data.status);
    assert.equal(states[0], "running");
    assert.equal(states.at(-1), outcome);
    assert.equal(events.at(-1).type, "closed");
    const sectionEvents = events.filter((event) => event.operation === "sections");
    assert.equal(sectionEvents[0].data.items[0].endedAt, null);
    assert(sectionEvents.at(-1).data.items.every((section) => section.endedAt));
    const logs = events.filter((event) => event.operation === "logs").at(-1).data.items;
    if (outcome === "succeeded") {
      assert.equal(logs.length, 10);
      assert(logs.some((log) => log.message === "Fetched record 14 of 14."));
      assert(!logs.some((log) => log.message === "Fetched record 1 of 14."));
    } else {
      assert(logs.some((log) => log.severity === "error"));
      assert(!sectionEvents.at(-1).data.items.some((section) => section.label === "Enrich records"));
    }
    const trigger = JSON.parse(await invoke(process.execPath, [
      join(root, "helper/main.mjs"), "trigger", "system-instance", executionId,
    ]));
    assert.equal(trigger.data.status, "available");
    assert.deepEqual(JSON.parse(trigger.data.json), payload);
    console.log(`${executionId}: running → ${outcome}, conditional sections/logs, stored trigger payload round-trip passed`);
  }
  assert.equal(mutationCount, 2);
  assert(!requestFailure, "Fixture server assertion failed");
  assert(requests.includes("/api") && requests.includes(published.manifest.module));
  console.log("PASS: actual remote runtime, two payload-driven tests, recent logs, exact stored MessagePack payloads, cancellation, no live platform.");
  if (process.argv.includes("--claude")) {
    console.log("Opening scoped Claude session. Fixture stays local until exit; handle trust/login prompts yourself.");
    await invoke("claude", ["--plugin-dir", root], true);
  }
} finally {
  server?.closeAllConnections();
  if (server) await new Promise((resolve) => server.close(resolve));
  await rm(temp, { recursive: true, force: true });
}
