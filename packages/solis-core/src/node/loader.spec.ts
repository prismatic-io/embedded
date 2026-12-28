import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import {
  type CreateNodeClientOptions,
  createNodeClient,
  type NodeClient,
} from "../node.js";
import { RUNTIME_MANIFEST_PATH } from "../runtime/contract.js";

const scope = {
  instanceId: "fixture-instance",
  executionId: "fixture-execution",
};
const cleanup: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const release of cleanup.splice(0).reverse()) await release();
});
const hash = (source: string) =>
  createHash("sha256").update(source).digest("hex");

// Synthetic remotely delivered contract implementation, not SDK-owned platform logic.
const moduleSource = (
  label: string,
  marker: string,
  flowTests = false,
  connections = false,
) => `
  const stats = globalThis[${JSON.stringify(marker)}];
  stats.evaluations++;
  export const host = 1, contract = 1, capabilities = ${JSON.stringify(["executions", ...(flowTests ? ["flowTests"] : []), ...(connections ? ["connections"] : [])])};
  export async function createRuntime(context) {
    stats.factories++;
    let disposed = false;
    const observations = new Set();
    const get = async (input) => {
      context.session.assertLive();
      stats.tokens.push(await context.getAccessToken());
      context.session.assertLive();
      const snapshot = { id: input.executionId, instanceId: input.instanceId,
        flow: { id: "flow", name: ${JSON.stringify(label)}, stableKey: null },
        status: "running", codeKind: "code_native", startedAt: null, endedAt: null,
        error: null, isTest: true, invokedByExecutionId: null, retryOfExecutionId: null,
        triggerPayload: { available: null } };
      const readers = new Set();
      const observation = {
        state() {
          context.session.assertLive();
          return new ReadableStream({
            start(controller) { readers.add(controller); controller.enqueue(snapshot); },
            cancel() { readers.clear(); }
          });
        },
        async refresh() { context.session.assertLive(); return snapshot; },
        [Symbol.dispose]() { for (const reader of readers) reader.close(); readers.clear(); observations.delete(observation); }
      };
      observations.add(observation);
      return observation;
    };
    const runtime = {
      ${
        connections
          ? `connections: {
        async list() { context.session.assertLive(); return {items: []}; },
        async get({id}) { context.session.assertLive(); return {id}; },
        async authorize({id}) { context.session.assertLive(); return {status: "success", data: {url: "https://consent.example/" + id}}; }
      },`
          : ""
      }
      ${flowTests ? 'async runFlowTest(input) { context.session.assertLive(); stats.tests++; return { instanceId: input.instanceId, flowId: input.flowId, executionId: "new-test-execution" }; },' : ""}
      get, list: get, steps: get, sections: get, logs: get, async payload() { return null; },
      [Symbol.dispose]() {
        if (disposed) return;
        disposed = true; stats.disposals++;
        for (const observation of [...observations]) observation[Symbol.dispose]();
      }
    };
    stats.started = true;
    if (stats.factoryGate) await stats.factoryGate;
    if (!stats.skipRevoke) context.session.onRevoke(() => runtime[Symbol.dispose]());
    return runtime;
  }
`;

const delivery = async () => {
  const marker = `solis-loader-test-${randomUUID()}`;
  const stats = {
    evaluations: 0,
    factories: 0,
    disposals: 0,
    tokens: [] as string[],
    started: false,
    skipRevoke: false,
    tests: 0,
    factoryGate: undefined as Promise<void> | undefined,
  };
  (globalThis as Record<string, unknown>)[marker] = stats;
  cleanup.push(() => {
    delete (globalThis as Record<string, unknown>)[marker];
  });
  const modules = new Map<string, string>();
  let manifest: Record<string, unknown>;
  const publish = (label: string, flowTests = false, connections = false) => {
    const source = moduleSource(label, marker, flowTests, connections);
    const sha256 = hash(source);
    const module = `/headless/runtime/v1/modules/${sha256}.mjs`;
    modules.set(module, source);
    manifest = {
      host: 1,
      contract: 1,
      capabilities: [
        "executions",
        ...(flowTests ? ["flowTests"] : []),
        ...(connections ? ["connections"] : []),
      ],
      sha256,
      module,
    };
    return { sha256, module };
  };
  publish("release-A");
  let artifactGate: Promise<void> | undefined;
  const requests: { path: string; authorization: string | undefined }[] = [];
  const server = createServer(async (request, response) => {
    const path = request.url ?? "/";
    requests.push({
      path,
      authorization: request.headers.authorization,
    });
    response.setHeader("content-type", "application/json");
    if (path === RUNTIME_MANIFEST_PATH) response.end(JSON.stringify(manifest));
    else if (modules.has(path)) {
      await artifactGate;
      response.end(modules.get(path));
    } else response.writeHead(404).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  cleanup.push(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const cacheDir = await mkdtemp(join(tmpdir(), "solis-loader-"));
  cleanup.push(() => rm(cacheDir, { recursive: true, force: true }));
  const options = {
    prismaticUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    cacheDir,
    allowInsecureLocalhost: true,
    trustRemoteCode: true as const,
    session: {
      scope: "tenant-A:user-A",
      getAccessToken: async () => "fixture-token-A",
    },
  };
  const client = (
    overrides: Partial<CreateNodeClientOptions> = {},
  ): NodeClient => {
    const value = createNodeClient({ ...options, ...overrides });
    cleanup.push(() => value.dispose());
    return value;
  };
  return {
    options,
    client,
    publish,
    requests,
    modules,
    stats,
    holdArtifacts: (gate: Promise<void> | undefined) => {
      artifactGate = gate;
    },
    metadata: () => manifest,
    setMetadata: (value: Record<string, unknown>) => {
      manifest = value;
    },
  };
};
const readName = async (client: NodeClient) => {
  const observation = await client.executions.get(scope);
  const reader = observation.state().getReader();
  const value = (await reader.read()).value?.flow.name;
  await reader.cancel();
  observation[Symbol.dispose]();
  return value;
};

test("connections are optional, gated independently, and preserve old execution reads", async () => {
  const host = await delivery();
  const client = host.client();
  await expect(client.connections.list()).rejects.toMatchObject({
    code: "SOLIS_RUNTIME_INCOMPATIBLE",
  });
  expect(await readName(client)).toBe("release-A");
});

test("connections delegate lazily and held APIs revoke with the session", async () => {
  const host = await delivery();
  host.publish("connections", false, true);
  const client = host.client();
  expect(host.requests).toHaveLength(0);
  const held = client.connections;
  expect(await held.list()).toEqual({ items: [] });
  expect(await held.get({ id: "connection-id" })).toEqual({
    id: "connection-id",
  });
  expect(await held.authorize({ id: "connection-id" })).toEqual({
    status: "success",
    data: { url: "https://consent.example/connection-id" },
  });
  client.setSession({
    scope: "changed",
    getAccessToken: async () => "new-token",
  });
  await expect(held.list()).rejects.toMatchObject({
    code: "PRISMATIC_SESSION_REVOKED",
  });
  expect(await client.connections.list()).toEqual({ items: [] });
  client.dispose();
  await expect(client.connections.list()).rejects.toBeInstanceOf(Error);
});

test("lazy bootstrap is tokenless and verifies/caches an immutable artifact before import", async () => {
  const host = await delivery();
  const client = host.client();
  expect(host.requests).toHaveLength(0);
  const info = await client.runtimeInfo();
  expect(host.requests.map((request) => request.path)).toEqual([
    RUNTIME_MANIFEST_PATH,
    info.module,
  ]);
  expect(
    host.requests.every((request) => request.authorization === undefined),
  ).toBe(true);
  expect(host.stats.tokens).toEqual([]);
  expect(
    hash(
      await readFile(join(host.options.cacheDir, `${info.sha256}.mjs`), "utf8"),
    ),
  ).toBe(info.sha256);
  expect(await readName(client)).toBe("release-A");
  expect(host.stats.tokens).toEqual(["fixture-token-A"]);
});

test("fresh sessions get new frontend code while existing sessions retain digest and semantics", async () => {
  const host = await delivery();
  const old = host.client();
  const first = await old.runtimeInfo();
  expect(await readName(old)).toBe("release-A");
  host.publish("release-B");
  const fresh = host.client();
  expect((await fresh.runtimeInfo()).sha256).not.toBe(first.sha256);
  expect(await readName(fresh)).toBe("release-B");
  expect(await readName(old)).toBe("release-A");
  expect((await old.runtimeInfo()).sha256).toBe(first.sha256);
});

test("ABI1 read-only artifacts remain usable and reject only requested flow tests", async () => {
  const host = await delivery();
  const client = host.client();
  await expect(
    client.executions.runFlowTest({
      instanceId: scope.instanceId,
      flowId: "flow",
    }),
  ).rejects.toMatchObject({ code: "SOLIS_RUNTIME_INCOMPATIBLE" });
  expect(host.stats.tests).toBe(0);
  expect(await readName(client)).toBe("release-A");
});

test("older runtimes reject requested recent logs while preserving default logs", async () => {
  const host = await delivery();
  const client = host.client();
  await expect(
    client.executions.logs({ ...scope, newestFirst: true }),
  ).rejects.toMatchObject({ code: "SOLIS_RUNTIME_INCOMPATIBLE" });
  const observation = await client.executions.logs(scope);
  observation[Symbol.dispose]();
});

test("flow tests delegate only with both the capability and method", async () => {
  const host = await delivery();
  host.publish("tests", true);
  const client = host.client();
  const input = { instanceId: scope.instanceId, flowId: "flow" };
  await expect(client.executions.runFlowTest(input)).resolves.toEqual({
    ...input,
    executionId: "new-test-execution",
  });
  expect(host.stats.tests).toBe(1);
  const metadata = host.metadata();
  host.setMetadata({ ...metadata, capabilities: ["executions"] });
  await expect(
    host.client().executions.runFlowTest(input),
  ).rejects.toMatchObject({
    code: "SOLIS_RUNTIME_INCOMPATIBLE",
  });
  expect(host.stats.tests).toBe(1);
  host.publish("missing-method");
  host.setMetadata({
    ...host.metadata(),
    capabilities: ["executions", "flowTests"],
  });
  await expect(
    host.client().executions.runFlowTest(input),
  ).rejects.toMatchObject({
    code: "SOLIS_RUNTIME_INCOMPATIBLE",
  });
});

test("same-scope token refresh preserves the pinned artifact, scope change revokes and acquires latest", async () => {
  const host = await delivery();
  const client = host.client();
  const api = client.executions;
  const observation = await api.get(scope);
  const reader = observation.state().getReader();
  await reader.read();
  const before = await client.runtimeInfo();
  host.publish("release-B");
  client.setSession({
    scope: client.sessionScope,
    getAccessToken: async () => "fresh-fixture-token",
  });
  expect(client.executions).toBe(api);
  expect(await readName(client)).toBe("release-A");
  expect(host.stats.tokens.at(-1)).toBe("fresh-fixture-token");
  expect((await client.runtimeInfo()).sha256).toBe(before.sha256);
  client.setSession({
    scope: "tenant-B:user-B",
    getAccessToken: async () => "fixture-token-B",
  });
  expect(await reader.read()).toEqual({ done: true, value: undefined });
  await expect(api.get(scope)).rejects.toMatchObject({
    code: "PRISMATIC_SESSION_REVOKED",
  });
  expect(await readName(client)).toBe("release-B");
  expect((await client.runtimeInfo()).sha256).not.toBe(before.sha256);
});

test.each([
  { host: 2 },
  { contract: 2 },
  { capabilities: [] },
  { capabilities: ["other"] },
])("incompatible metadata %j is rejected before code executes", async (patch) => {
  const host = await delivery();
  host.setMetadata({ ...host.metadata(), ...patch });
  await expect(host.client().runtimeInfo()).rejects.toMatchObject({
    code: "SOLIS_RUNTIME_INCOMPATIBLE",
  });
  expect(host.requests).toHaveLength(1);
  expect(host.stats.evaluations).toBe(0);
});

test("tampered network bytes never execute", async () => {
  const host = await delivery();
  host.modules.set(
    host.metadata().module as string,
    `globalThis.badSolisCode = true;`,
  );
  await expect(host.client().runtimeInfo()).rejects.toMatchObject({
    code: "SOLIS_RUNTIME_INTEGRITY",
  });
  expect((globalThis as Record<string, unknown>).badSolisCode).toBeUndefined();
  expect(host.stats.evaluations).toBe(0);
});

test("cache hits reverify bytes even when Node already has the ESM module in memory", async () => {
  const host = await delivery();
  const first = await host.client().runtimeInfo();
  await host.client().runtimeInfo();
  expect(
    host.requests.filter(({ path }) => path === first.module),
  ).toHaveLength(1);
  expect(host.stats.evaluations).toBe(1);
  await writeFile(
    join(host.options.cacheDir, `${first.sha256}.mjs`),
    "globalThis.badSolisCache = true;",
  );
  await expect(host.client().runtimeInfo()).rejects.toMatchObject({
    code: "SOLIS_RUNTIME_INTEGRITY",
  });
  expect((globalThis as Record<string, unknown>).badSolisCache).toBeUndefined();
});

test("dispose during async runtime acquisition releases the late runtime", async () => {
  const host = await delivery();
  let finish!: () => void;
  host.stats.factoryGate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  host.stats.skipRevoke = true;
  const client = host.client();
  const acquiring = client.runtimeInfo();
  const rejected = expect(acquiring).rejects.toMatchObject({
    code: "PRISMATIC_ACTION_DISPOSED",
  });
  await vi.waitFor(() => expect(host.stats.started).toBe(true));
  client.dispose();
  await rejected;
  expect(host.stats.disposals).toBe(0);
  finish();
  await vi.waitFor(() => expect(host.stats.disposals).toBe(1));
  expect(host.stats.disposals).toBe(1);
});

test("late token delivery cannot resume an operation from a revoked scope", async () => {
  const host = await delivery();
  let finish!: (token: string) => void;
  const token = new Promise<string>((resolve) => {
    finish = resolve;
  });
  let started!: () => void;
  const waiting = new Promise<void>((resolve) => {
    started = resolve;
  });
  const client = host.client({
    session: {
      scope: "A",
      getAccessToken: () => {
        started();
        return token;
      },
    },
  });
  await client.runtimeInfo();
  const reading = client.executions.get(scope);
  const rejected = expect(reading).rejects.toMatchObject({
    code: "PRISMATIC_SESSION_REVOKED",
  });
  await waiting;
  client.setSession({ scope: "B", getAccessToken: async () => "new-token" });
  await rejected;
  finish("old-token");
  expect(host.stats.tokens).toEqual([]);
});

test("scope change aborts an in-flight artifact delivery and acquires the new manifest", async () => {
  const host = await delivery();
  let release!: () => void;
  host.holdArtifacts(
    new Promise<void>((resolve) => {
      release = resolve;
    }),
  );
  const client = host.client();
  const oldModule = host.metadata().module;
  const pending = client.runtimeInfo();
  const rejected = expect(pending).rejects.toMatchObject({
    code: "PRISMATIC_SESSION_REVOKED",
  });
  await vi.waitFor(() =>
    expect(host.requests.some(({ path }) => path === oldModule)).toBe(true),
  );
  client.setSession({
    scope: "another-user",
    getAccessToken: async () => "another-token",
  });
  await rejected;
  expect(host.stats.evaluations).toBe(0);
  const published = host.publish("release-B");
  host.holdArtifacts(undefined);
  release();
  expect((await client.runtimeInfo()).sha256).toBe(published.sha256);
  expect(await readName(client)).toBe("release-B");
});

test("oversized metadata and non-content-addressed module URLs fail before code executes", async () => {
  const host = await delivery();
  const original = { ...host.metadata() };
  host.setMetadata({
    ...original,
    module: "https://other-origin.invalid/runtime.mjs",
  });
  await expect(host.client().runtimeInfo()).rejects.toMatchObject({
    code: "SOLIS_RUNTIME_INTEGRITY",
  });
  host.setMetadata({ ...original, padding: "x".repeat(65 * 1024) });
  await expect(host.client().runtimeInfo()).rejects.toMatchObject({
    code: "SOLIS_RUNTIME_INTEGRITY",
  });
  expect(host.stats.evaluations).toBe(0);
});

test("trust is explicit and insecure non-loopback delivery is rejected", async () => {
  const host = await delivery();
  expect(() => host.client({ trustRemoteCode: false as true })).toThrow(
    "trustRemoteCode",
  );
  expect(() =>
    host.client({
      prismaticUrl: "http://untrusted.example",
      allowInsecureLocalhost: true,
    }),
  ).toThrow("HTTPS");
  expect(host.requests).toHaveLength(0);
});
