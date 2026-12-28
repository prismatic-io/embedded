import assert from "node:assert/strict";
import { test } from "node:test";
import { startFixture, fixtureToken } from "./fixture.js";
import { connectStdio } from "./protocol.js";
import { resourceUri } from "./server.js";
import { listSchema } from "./src/schema.js";

test("exact demo launch works from / with no platform credentials", async () => {
  assert(process.env.SOLIS_FRONTEND_ROOT);
  const host = await connectStdio(
    { SOLIS_FRONTEND_ROOT: process.env.SOLIS_FRONTEND_ROOT },
    "demo.ts",
  );
  try {
    const result = await host.client.callTool({
      name: "list_connections",
      arguments: {},
    });
    assert.equal(
      listSchema.parse(result._meta?.connections).items[0].label,
      "Fixture OAuth",
    );
    assert.equal(host.stderr(), "");
  } finally {
    await host.close();
  }
});

test("actual stdio tools/resource use frontend-published remote runtime without exposing sessions", async () => {
  const fixture = await startFixture();
  const host = await connectStdio(fixture.env);
  try {
    const { client } = host;
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(({ name }) => name).sort(), [
      "authorize_connection",
      "list_connections",
      "open_connections",
    ]);
    for (const name of ["authorize_connection", "list_connections"])
      assert.deepEqual(
        (
          tools.find((tool) => tool.name === name)?._meta?.ui as {
            visibility: string[];
          }
        ).visibility,
        ["app"],
      );
    assert.equal(
      (
        tools.find(({ name }) => name === "open_connections")?._meta?.ui as {
          resourceUri: string;
        }
      ).resourceUri,
      resourceUri,
    );
    assert.equal(
      fixture.requests.length,
      0,
      "Loading remains lazy until app reads.",
    );
    const opened = await client.callTool({
      name: "open_connections",
      arguments: {},
    });
    assert(!JSON.stringify(opened).includes(fixtureToken));
    const denied = await client.callTool({
      name: "authorize_connection",
      arguments: { id: fixture.id },
    });
    assert.equal(
      denied.isError,
      true,
      "An ID must first be offered to this app.",
    );
    const listed = await client.callTool({
      name: "list_connections",
      arguments: {},
    });
    assert.deepEqual(listed.content, []);
    assert.equal(listed.structuredContent, undefined);
    const page = listSchema.parse(listed._meta?.connections);
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0].id, fixture.id);
    assert.equal(page.items[0].connect.allowed, true);
    for (const forbidden of [
      "inputs",
      "oAuthRedirectConfig",
      "meta",
      fixtureToken,
    ])
      assert(!JSON.stringify(page).includes(forbidden));
    assert(fixture.requests.some(({ path }) => path.endsWith("manifest.json")));
    assert(fixture.requests.some(({ path }) => path.endsWith(".mjs")));
    assert(fixture.requests.some(({ path }) => path === "/api"));
    const authorization = await client.callTool({
      name: "authorize_connection",
      arguments: { id: fixture.id },
    });
    assert.deepEqual(authorization.content, []);
    assert.equal(authorization.structuredContent, undefined);
    assert.equal(
      new URL(authorization._meta?.authorizationUrl as string).protocol,
      "https:",
    );
    fixture.completeConsent();
    const refreshed = await client.callTool({
      name: "list_connections",
      arguments: {},
    });
    assert.equal(
      listSchema.parse(refreshed._meta?.connections).items[0].status,
      "ACTIVE",
    );
    const activeDenied = await client.callTool({
      name: "authorize_connection",
      arguments: { id: fixture.id },
    });
    assert.equal(activeDenied.isError, true);
    const extraInput = await client.callTool({
      name: "list_connections",
      arguments: { customerId: "other" },
    });
    assert.equal(extraInput.isError, true);
    const foreign = await client.callTool({
      name: "authorize_connection",
      arguments: { id: "unoffered" },
    });
    assert.equal(foreign.isError, true);
    const resource = await client.readResource({ uri: resourceUri });
    assert.deepEqual(resource.contents[0]._meta?.ui, {
      prefersBorder: true,
      csp: { connectDomains: [], resourceDomains: [], frameDomains: [] },
    });
    assert("text" in resource.contents[0]);
    const html = resource.contents[0].text;
    assert(!/<iframe\b/i.test(html));
    assert(!html.includes(fixtureToken));
    assert(!html.includes(fixture.url));
    assert(!html.includes("createNodeClient"));
    fixture.setFailure(true);
    const failure = await client.callTool({
      name: "list_connections",
      arguments: {},
    });
    assert.equal(failure.isError, true);
    assert(!JSON.stringify(failure).includes(fixtureToken));
    assert(!host.stderr().includes(fixtureToken));
  } finally {
    await host.close();
    await fixture.close();
  }
});
