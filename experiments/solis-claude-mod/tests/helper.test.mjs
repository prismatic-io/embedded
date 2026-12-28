import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCommand, snapshot, watchExecution } from "../helper/main.mjs";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { loadTriggerPayload, MAX_PAYLOAD_BYTES, readTestInput } from "../helper/payload.mjs";
import { encode } from "../dist/payload-codec.mjs";

const exec = promisify(execFile);

test("live observations retain transitions and cancel all readers on abort", async () => {
  const controller = new AbortController();
  const events = [];
  let disposed = 0;
  let canceled = 0;
  const executions = Object.fromEntries(["get", "sections", "logs"].map((operation) => [operation, async () => ({
    state: () => new ReadableStream({
      start(stream) {
        stream.enqueue({ status: "running" });
        stream.enqueue({ status: "succeeded" });
      },
      cancel() { canceled += 1; },
    }),
    [Symbol.dispose]() { disposed += 1; },
  })]));
  await watchExecution({
    client: { executions }, input: { instanceId: "i", executionId: "e" }, signal: controller.signal,
    emit(event) { events.push(event); if (events.length === 6) controller.abort(); },
  });
  assert.equal(events.length, 6);
  assert.equal(disposed, 3);
  assert.equal(canceled, 3);
  assert.deepEqual(new Set(events.map((event) => event.operation)), new Set(["get", "sections", "logs"]));
});

test("live malformed runtime stream rejects and disposes sibling observations", async () => {
  let disposed = 0;
  const executions = Object.fromEntries(["get", "sections", "logs"].map((operation) => [operation, async () => ({
    state: () => new ReadableStream({
      start(stream) { if (operation === "get") stream.error(new Error("private failure")); },
    }),
    [Symbol.dispose]() { disposed += 1; },
  })]));
  await assert.rejects(watchExecution({
    client: { executions }, input: { instanceId: "i", executionId: "e" },
    signal: new AbortController().signal, emit() {},
  }));
  assert.equal(disposed, 3);
});

test("pre-aborted watch disposes observations without reading or emitting", async () => {
  const controller = new AbortController();
  controller.abort();
  let disposed = 0;
  const executions = Object.fromEntries(["get", "sections", "logs"].map((operation) => [operation, async () => ({
    state() { assert.fail("must not read"); },
    [Symbol.dispose]() { disposed += 1; },
  })]));
  await watchExecution({
    client: { executions }, input: { instanceId: "i", executionId: "e" },
    signal: controller.signal, emit() { assert.fail("must not emit"); },
  });
  assert.equal(disposed, 3);
});

test("newest-first request is opt-in and applies only to logs", async () => {
  const inputs = [];
  const executions = Object.fromEntries(["get", "sections", "logs"].map((operation) => [operation, async (input) => {
    inputs.push({ operation, input });
    return {
      state: () => new ReadableStream({ start(stream) { stream.close(); } }),
      [Symbol.dispose]() {},
    };
  }]));
  for (const newestFirst of [false, true]) {
    inputs.length = 0;
    await watchExecution({
      client: { executions }, input: { instanceId: "i", executionId: "e" },
      signal: new AbortController().signal, newestFirst, emit() {},
    });
    assert.equal(inputs.find((call) => call.operation === "logs").input.newestFirst, newestFirst ? true : undefined);
    assert(inputs.filter((call) => call.operation !== "logs").every((call) => call.input.newestFirst === undefined));
  }
});

test("strict read-only argv parsing", () => {
  for (const args of [["deploy", "x"], ["list"], ["get", "x"], ["list", "x", "y"], ["logs", "a", "b", "c"]])
    assert.throws(() => parseCommand(args));
  assert.equal(parseCommand(["sections", "a", "b"]).operation, "sections");
});
test("reader canceled and observation disposed after snapshot", async () => {
  let canceled = false, disposed = false;
  const value = await snapshot({
    state: () => new ReadableStream({ start(c) { c.enqueue({ ok: true }); }, cancel() { canceled = true; } }),
    [Symbol.dispose]() { disposed = true; },
  });
  assert.deepEqual(value, { ok: true });
  assert(canceled && disposed);
});
test("observation disposed if stream creation fails", async () => {
  let disposed = false;
  await assert.rejects(snapshot({
    state() { throw new Error("fixture"); },
    [Symbol.dispose]() { disposed = true; },
  }));
  assert(disposed);
});

test("packaged helper runs from paths with spaces and Unicode, independent of cwd", async () => {
  const temp = await mkdtemp(join(tmpdir(), "solis helper ü "));
  try {
    await mkdir(join(temp, "helper"));
    await mkdir(join(temp, "dist"));
    await cp(new URL("../helper/main.mjs", import.meta.url), join(temp, "helper/main.mjs"));
    await cp(new URL("../helper/payload.mjs", import.meta.url), join(temp, "helper/payload.mjs"));
    await cp(new URL("../dist/solis-node.mjs", import.meta.url), join(temp, "dist/solis-node.mjs"));
    await cp(new URL("../dist/payload-codec.mjs", import.meta.url), join(temp, "dist/payload-codec.mjs"));
    const result = await exec(process.execPath, [join(temp, "helper/main.mjs"), "help"], {
      cwd: tmpdir(), env: { PATH: process.env.PATH },
    });
    assert.equal(JSON.parse(result.stdout).readOnly, true);
    assert.equal(result.stderr, "");
  } finally { await rm(temp, { recursive: true, force: true }); }
});

test("missing explicit trust fails closed without exposing credentials", async () => {
  const { randomBytes } = await import("node:crypto");
  const token = randomBytes(32).toString("hex");
  await assert.rejects(
    exec(process.execPath, [fileURLToPath(new URL("../helper/main.mjs", import.meta.url)), "list", "instance"], {
      env: { PATH: process.env.PATH, SOLIS_ACCESS_TOKEN: token },
    }),
    (error) => error.code === 1 && error.stdout === "" &&
      !error.stderr.includes(token) && error.stderr.includes("details omitted"),
  );
});

test("JSON test bodies arrive intact over bounded stdin, including split UTF-8", async () => {
  const payload = { message: "café 🌿", records: 4 };
  const bytes = Buffer.from(JSON.stringify({ payload }));
  assert.deepEqual(await readTestInput(Readable.from([...bytes].map((byte) => Buffer.from([byte])))), payload);
  assert.equal(await readTestInput(Readable.from([])), undefined);
  for (const input of ["{", "[]", '{"payload":[]}', '{"payload":"text"}', '{"other":true}'])
    await assert.rejects(readTestInput(Readable.from([Buffer.from(input)])));
  await assert.rejects(readTestInput(Readable.from([Buffer.alloc(MAX_PAYLOAD_BYTES + 1, 32)])));
});

test("trigger view reads the stored descriptor with no platform bearer and decodes MessagePack", async () => {
  const body = { records: 3, failAt: "fetch" };
  let requested;
  let lookup;
  const value = await loadTriggerPayload({
    client: { executions: { payload: async (input) => {
      lookup = input;
      return { get: { url: "https://storage.invalid/body", headers: { "x-signed": "value" } }, encoding: "msgpack" };
    } } },
    input: { instanceId: "i", executionId: "e" },
    signal: new AbortController().signal,
    request: async (url, init) => {
      requested = { url, init };
      return new Response(encode(body), { headers: { "content-type": "application/msgpack" } });
    },
  });
  assert.deepEqual(lookup, { instanceId: "i", executionId: "e", source: { kind: "trigger" } });
  assert.equal(value.status, "available");
  assert.deepEqual(JSON.parse(value.json), body);
  assert.equal(requested.init.credentials, "omit");
  assert.deepEqual(requested.init.headers, { "x-signed": "value" });
});

test("trigger previews distinguish unavailable and oversized results", async () => {
  const client = { executions: { payload: async () => ({ get: { url: "https://storage.invalid" }, encoding: "json" }) } };
  const options = { client, input: { instanceId: "i", executionId: "e" }, signal: new AbortController().signal };
  assert.equal((await loadTriggerPayload({ ...options, request: async () => new Response(null, { status: 404 }) })).status, "unavailable");
  assert.equal((await loadTriggerPayload({ ...options, request: async () => new Response("{}", { headers: {
    "content-length": String(MAX_PAYLOAD_BYTES + 1),
  } }) })).status, "tooLarge");
  assert.equal((await loadTriggerPayload({ ...options, request: async () => new Response("x".repeat(MAX_PAYLOAD_BYTES + 1)) })).status, "tooLarge");
  assert.equal((await loadTriggerPayload({
    ...options, client: { executions: { payload: async () => null } },
    request: () => assert.fail("must not fetch without a descriptor"),
  })).status, "unavailable");
});
