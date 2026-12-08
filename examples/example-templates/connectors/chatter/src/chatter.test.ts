import { createConnection, createHarness } from "@prismatic-io/spectral/testing";
import { chatterApiUrl } from "./client";
import { chatterOAuth } from "./connections";
import { exampleChannels } from "./examples";
import myComponent from "./index";
import { type MockServer, startMockServer } from "./test/mockServer";

const harness = createHarness(myComponent);
let server: MockServer;
let connection: ReturnType<typeof createConnection>;

beforeEach(async () => {
  server = await startMockServer((req) => {
    if (req.headers.authorization !== "Bearer access-123") {
      return { status: 401, body: { error: { message: "Invalid access token" } } };
    }
    if (req.method === "GET" && req.path === "/mock/chat/api/channels") {
      return {
        status: 200,
        body: {
          data: [...exampleChannels, { id: "ch_eng", name: "engineering", isPrivate: true }],
        },
      };
    }
    if (req.method === "POST" && req.path === "/mock/chat/api/messages") {
      return {
        status: 201,
        body: {
          id: "msg_1",
          channel: "ch_support",
          ts: "2026-12-08T15:04:05.000Z",
          text: req.body.text,
        },
      };
    }
    return { status: 404, body: { error: { message: "Not found" } } };
  });
  connection = createConnection(
    chatterOAuth,
    {
      authorizeUrl: `${server.origin}/mock/chat/oauth/authorize`,
      tokenUrl: `${server.origin}/mock/chat/oauth/token`,
      scopes: "channels:read chat:write",
      clientId: "acme-demo-client",
      clientSecret: "acme-demo-secret",
    },
    { access_token: "access-123", refresh_token: "refresh-123", token_type: "Bearer" },
  );
});
afterEach(() => server.close());

test("derives the API URL from the token URL", () => {
  expect(chatterApiUrl(connection)).toBe(`${server.origin}/mock/chat/api`);
  const bad = createConnection(chatterOAuth, { tokenUrl: "https://example.com/token" });
  expect(() => chatterApiUrl(bad)).toThrow("should end in /oauth/token");
});

test("listChannels returns the workspace's channels, with the bearer token", async () => {
  const result = await harness.action("listChannels", { connection });
  expect(server.requests[0].headers.authorization).toBe("Bearer access-123");
  expect(result?.data).toHaveLength(3);
  expect(result?.data).toEqual(expect.arrayContaining(exampleChannels));
});

test("selectChannel lists channels as picklist options", async () => {
  const { result } = await harness.dataSource("selectChannel", { connection });
  expect(result).toEqual([
    { key: "ch_general", label: "#general" },
    { key: "ch_support", label: "#support" },
    { key: "ch_eng", label: "#engineering (private)" },
  ]);
});

test("postMessage posts text to a channel by name", async () => {
  const result = await harness.action("postMessage", {
    connection,
    channel: "#support",
    text: "Hello from Acme",
  });
  expect(server.requests[0]).toMatchObject({ method: "POST", path: "/mock/chat/api/messages" });
  expect(server.requests[0].body).toEqual({ channel: "support", text: "Hello from Acme" });
  expect(result?.data).toMatchObject({ id: "msg_1", text: "Hello from Acme" });
});

test("postMessage sends blocks when given", async () => {
  await harness.action("postMessage", {
    connection,
    channel: "ch_support",
    text: "Hi",
    blocks: '[{"type":"section","text":"Hi"}]',
  });
  expect(server.requests[0].body.blocks).toEqual([{ type: "section", text: "Hi" }]);
});

test("explains an expired or revoked token", async () => {
  const expired = { ...connection, token: { access_token: "old" } };
  await expect(harness.action("listChannels", { connection: expired })).rejects.toThrow(
    "Chatter API error 401: Invalid access token. Reconnect Chatter to refresh access.",
  );
});
