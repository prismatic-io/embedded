import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const fixtureToken = "fixture-only-not-a-platform-token";

/** Publishes the actual frontend source. No SDK/runtime replacement or live platform requests. */
export const startFixture = async () => {
  const frontendRoot = process.env.SOLIS_FRONTEND_ROOT;
  assert(
    frontendRoot,
    "Set SOLIS_FRONTEND_ROOT to the attached frontend repository root.",
  );
  const { buildSolisRuntime } = await import(
    pathToFileURL(
      resolve(frontendRoot, "frontend/scripts/buildSolisRuntime.mjs"),
    ).href
  );
  const fixture = await import(
    pathToFileURL(
      resolve(
        frontendRoot,
        "frontend/src/headless/runtime/connections.fixture.ts",
      ),
    ).href
  );
  const directory = await mkdtemp(join(tmpdir(), "solis-mcp-fixture-"));
  const outputRoot = join(directory, "public/headless/runtime/v1");
  await buildSolisRuntime({ outputRoot });
  const requests: { path: string; authorization?: string; query?: string }[] =
    [];
  let active = false;
  let fail = false;
  const updateStatus = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(updateStatus);
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          key === "status" && active && item === "PENDING"
            ? "ACTIVE"
            : updateStatus(item),
        ]),
      );
    return value;
  };
  const server = createServer(async (request, response) => {
    try {
      const path = request.url ?? "/";
      const entry = {
        path,
        authorization: request.headers.authorization,
        query: undefined as string | undefined,
      };
      requests.push(entry);
      if (path === "/api" && request.method === "POST") {
        assert.equal(request.headers.authorization, `Bearer ${fixtureToken}`);
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(Buffer.from(chunk));
        const body = JSON.parse(Buffer.concat(chunks).toString());
        entry.query = body.query;
        if (fail) {
          response.writeHead(503).end();
          return;
        }
        const data = fixture.connectionFixtureData(body.query);
        assert(data, "Unexpected query in fixture backend.");
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ data: updateStatus(data) }));
        return;
      }
      assert(
        request.method === "GET" &&
          /^\/headless\/runtime\/v1\/(?:manifest\.json|modules\/[a-f0-9]{64}\.mjs)$/.test(
            path,
          ),
        "Unexpected fixture request.",
      );
      assert.equal(
        request.headers.authorization,
        undefined,
        "Runtime delivery must be tokenless.",
      );
      response.setHeader(
        "content-type",
        path.endsWith(".json") ? "application/json" : "text/javascript",
      );
      response.end(await readFile(join(directory, "public", path)));
    } catch {
      response.writeHead(400).end("Fixture request rejected");
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url,
    id: fixture.connectionFixtureId as string,
    requests,
    env: {
      PRISMATIC_URL: url,
      PRISMATIC_ACCESS_TOKEN: fixtureToken,
      SOLIS_FIXTURE: "1",
      SOLIS_RUNTIME_CACHE_DIR: join(directory, "cache"),
    },
    completeConsent: () => {
      active = true;
    },
    setFailure: (value: boolean) => {
      fail = value;
    },
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
      await rm(directory, { recursive: true, force: true });
    },
  };
};
