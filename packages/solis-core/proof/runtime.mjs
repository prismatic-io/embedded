// Builds only frontend-owned runtime code between reads by an unchanged Node child.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const frontendRoot = process.env.SOLIS_FRONTEND_ROOT;
assert(
  frontendRoot,
  "Set SOLIS_FRONTEND_ROOT to the attached frontend repository root.",
);
const { buildSolisRuntime } = await import(
  pathToFileURL(resolve(frontendRoot, "frontend/scripts/buildSolisRuntime.mjs"))
    .href
);
const temp = await mkdtemp(join(tmpdir(), "solis-remote-proof-"));
const sourceTree = join(temp, "frontend");
const sourceRoot = join(sourceTree, "src/headless/runtime");
const outputRoot = join(temp, "public");
const consumer = join(temp, "consumer", "consumer.mjs");
const installed = join(
  dirname(consumer),
  "node_modules",
  "@prismatic-io",
  "solis-core",
);
const digest = (value) => createHash("sha256").update(value).digest("hex");
const sdkDigest = async (root) => {
  const names = (await readdir(join(root, "dist"))).sort();
  return digest(
    Buffer.concat([
      await readFile(join(root, "package.json")),
      ...(await Promise.all(
        names.map(async (name) =>
          Buffer.concat([
            Buffer.from(name),
            await readFile(join(root, "dist", name)),
          ]),
        ),
      )),
    ]),
  );
};
let child;
let server;
let commonJSClient;
try {
  await cp(
    resolve(frontendRoot, "frontend/src/headless"),
    join(sourceTree, "src/headless"),
    {
      recursive: true,
    },
  );
  for (const file of [
    "utils/globalId.ts",
    "features/auth/customerMarketplaceRole.ts",
  ]) {
    const target = join(sourceTree, "src", file);
    await mkdir(dirname(target), { recursive: true });
    await cp(resolve(frontendRoot, "frontend/src", file), target);
  }
  await symlink(
    resolve(frontendRoot, "frontend/node_modules"),
    join(sourceTree, "node_modules"),
  );
  await cp(join(packageRoot, "dist"), join(installed, "dist"), {
    recursive: true,
  });
  await cp(join(packageRoot, "package.json"), join(installed, "package.json"));
  await cp(join(packageRoot, "proof/consumer.mjs"), consumer);
  const beforeConsumer = digest(await readFile(consumer));
  const beforeSDK = await sdkDigest(installed);
  const nodeLoader = await readFile(join(installed, "dist/node.mjs"), "utf8");
  assert(
    !nodeLoader.includes("Authorization") &&
      !nodeLoader.includes("Bearer ") &&
      !nodeLoader.includes('"/api"'),
    "SDK loader constructs platform operations",
  );
  const modules = (await readdir(join(installed, "dist"))).filter(
    (name) => name.endsWith(".mjs") || name.endsWith(".cjs"),
  );
  for (const name of modules) {
    const code = await readFile(join(installed, "dist", name), "utf8");
    assert(
      !/query\s+headlessExecution/.test(code),
      "Consumer distribution contains a domain query",
    );
    assert(
      !code.includes("Step execution failed."),
      "Consumer distribution contains execution mapping rules",
    );
  }
  const first = await buildSolisRuntime({ sourceRoot, outputRoot });
  const requests = [];
  server = createServer(async (request, response) => {
    try {
      const path = new URL(request.url, "http://localhost").pathname;
      requests.push({ path, authorization: request.headers.authorization });
      if (path === "/api") {
        assert.equal(request.headers.authorization, "Bearer proof-only-token");
        for await (const _ of request) {
          /* Drain the frontend-authored GraphQL request. */
        }
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            data: {
              executionResults: {
                nodes: [
                  {
                    id: "execution",
                    instance: { id: "system-instance" },
                    flow: { id: "flow", name: "CNI test", stableId: null },
                    integration: { isCodeNative: true },
                    status: "SUCCESS",
                    startedAt: "2026-01-01T12:00:00Z",
                    endedAt: "2026-01-01T12:00:01Z",
                    error: null,
                    isTestExecution: true,
                    retryForExecution: null,
                    lineage: { invokedBy: null },
                  },
                ],
              },
            },
          }),
        );
        return;
      }
      assert.equal(
        request.headers.authorization,
        undefined,
        "Runtime delivery must not carry tokens",
      );
      const manifest = path === "/headless/runtime/v1/manifest.json";
      const match =
        /^\/headless\/runtime\/v1\/modules\/([a-f0-9]{64})\.mjs$/.exec(path);
      if (!manifest && !match) {
        response.writeHead(404).end();
        return;
      }
      response.setHeader(
        "content-type",
        manifest ? "application/json" : "text/javascript",
      );
      response.end(
        await readFile(
          join(
            outputRoot,
            manifest ? "manifest.json" : `modules/${match[1]}.mjs`,
          ),
        ),
      );
    } catch {
      response.writeHead(500).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  child = fork(consumer, [], {
    env: {
      ...process.env,
      SOLIS_PROOF_ORIGIN: origin,
      SOLIS_PROOF_CACHE: join(temp, "cache"),
    },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  let stderr = "";
  child.stderr.on("data", (bytes) => {
    stderr += bytes;
  });
  let sequence = 0;
  const call = (operation, session) =>
    new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        child.off("message", receive);
        reject(new Error(`Consumer timed out: ${stderr}`));
      }, 15_000);
      const receive = (message) => {
        if (message.id !== id) return;
        clearTimeout(timer);
        child.off("message", receive);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.value);
      };
      child.on("message", receive);
      child.send({ id, operation, session });
    });
  const oldInfo = await call("open", "old");
  const oldResult = await call("read", "old");
  assert.equal(oldInfo.sha256, first.manifest.sha256);
  assert.equal(oldResult.flow.name, "CNI test");
  console.log(
    "1. Plain Node child fetched frontend manifest + immutable ESM; SDK has no execution queries/mappers.",
  );

  const mapper = join(sourceRoot, "mapping.ts");
  const original = await readFile(mapper, "utf8");
  const rule = "name: node.flow.name,";
  assert.equal(original.split(rule).length, 2);
  await writeFile(
    mapper,
    // biome-ignore lint/suspicious/noTemplateCurlyInString: This is a literal edit to temporary frontend source.
    original.replace(rule, "name: `Updated ${node.flow.name}`,"),
  );
  const second = await buildSolisRuntime({ sourceRoot, outputRoot });
  assert.notEqual(first.manifest.sha256, second.manifest.sha256);
  const newInfo = await call("open", "new");
  const newResult = await call("read", "new");
  assert.equal(newInfo.sha256, second.manifest.sha256);
  assert.equal(newResult.flow.name, "Updated CNI test");
  assert.equal((await call("read", "old")).flow.name, "CNI test");
  assert.equal((await call("open", "third")).sha256, second.manifest.sha256);
  const require = createRequire(consumer);
  commonJSClient = require("@prismatic-io/solis-core/node").createNodeClient({
    prismaticUrl: origin,
    cacheDir: join(temp, "cache"),
    trustRemoteCode: true,
    allowInsecureLocalhost: true,
    session: {
      scope: "commonjs",
      getAccessToken: async () => "proof-only-token",
    },
  });
  const commonJSObservation = await commonJSClient.executions.get({
    instanceId: "system-instance",
    executionId: "execution",
  });
  const commonJSReader = commonJSObservation.state().getReader();
  assert.equal(
    (await commonJSReader.read()).value.flow.name,
    newResult.flow.name,
  );
  await commonJSReader.cancel();
  commonJSObservation[Symbol.dispose]();
  assert.equal(digest(await readFile(consumer)), beforeConsumer);
  assert.equal(await sdkDigest(installed), beforeSDK);
  await readFile(first.artifact); // Previous artifacts survive publication.
  console.log(
    "2. Only frontend mapping source changed; same Node process and unchanged consumer/SDK now see new behavior.",
  );
  console.log(
    "3. Old session remains pinned; fresh sessions acquire the new digest. No consumer install or rebuild.",
  );
  assert(requests.some(({ path }) => path === "/api"));
  console.log(
    JSON.stringify(
      {
        result: "PASS",
        nodeVersion: process.version,
        backend: "loopback fixture, not live Prismatic",
        before: oldResult.flow.name,
        after: newResult.flow.name,
        oldDigest: oldInfo.sha256,
        newDigest: newInfo.sha256,
        consumerUnchanged: true,
        sdkUnchanged: true,
        oldSessionPinned: true,
        frontendOwnsPlatformRequests: true,
        commonJS: true,
      },
      null,
      2,
    ),
  );
} finally {
  commonJSClient?.dispose();
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    if (child.connected) child.disconnect();
    const deadline = setTimeout(() => child.kill("SIGTERM"), 5_000);
    try {
      await exited;
    } finally {
      clearTimeout(deadline);
    }
  }
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  await rm(temp, { recursive: true, force: true });
}
