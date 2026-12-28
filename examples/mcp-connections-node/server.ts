import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import {
  createNodeClient,
  type NodeClient,
} from "@prismatic-io/solis-core/node";
import { z } from "zod";
import { connectionSchema } from "./src/schema.js";

export const resourceUri = "ui://solis/connections-node.html";
const unavailable = () => ({
  isError: true as const,
  content: [
    {
      type: "text" as const,
      text: "Connection request failed. Check the server session and try again.",
    },
  ],
});

/** Single-user stdio process. Scope and credentials never come from tool input. */
export const createServer = (client: NodeClient) => {
  const server = new McpServer({
    name: "solis-connections-node",
    version: "0.1.0",
  });
  let offered = new Set<string>();
  const scope = client.sessionScope;
  registerAppTool(
    server,
    "open_connections",
    {
      description:
        "Display the connection manager. Authorize accounts in the app, never paste credentials into chat.",
      inputSchema: z.object({}).strict(),
      _meta: { ui: { resourceUri } },
    },
    async () => ({
      content: [
        {
          type: "text",
          text: "Use the connection manager to review accounts and authorize in your browser. An MCP Apps-capable host is required.",
        },
      ],
    }),
  );
  registerAppTool(
    server,
    "list_connections",
    {
      description: "Read connection summaries for the app.",
      inputSchema: z.object({}).strict(),
      _meta: { ui: { visibility: ["app"] } },
    },
    async () => {
      try {
        if (client.sessionScope !== scope) throw new Error("scope");
        const page = await client.connections.list({});
        const items = page.items.slice(0, 100).map((state) =>
          connectionSchema.parse({
            id: state.id,
            label: state.label.slice(0, 300),
            component: state.component.label.slice(0, 300),
            status: state.status,
            connect: state.permissions.connect,
          }),
        );
        offered = new Set(items.map(({ id }) => id));
        return {
          content: [],
          _meta: {
            connections: { items, truncated: page.items.length > items.length },
          },
        };
      } catch {
        offered.clear();
        return unavailable();
      }
    },
  );
  registerAppTool(
    server,
    "authorize_connection",
    {
      description:
        "Issue an authorization link for an account selected in the app.",
      inputSchema: z.object({ id: z.string().min(1).max(512) }).strict(),
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ id }) => {
      try {
        if (client.sessionScope !== scope || !offered.has(id))
          throw new Error("not offered");
        // The runtime re-reads ownership and eligibility; the MCP server owns no connection rules.
        const result = await client.connections.authorize({ id });
        if (result.status !== "success") return unavailable();
        const url = new URL(result.data.url);
        if (
          url.protocol !== "https:" ||
          url.username ||
          url.password ||
          url.href.length > 8192
        )
          return unavailable();
        return { content: [], _meta: { authorizationUrl: url.href } };
      } catch {
        return unavailable();
      }
    },
  );
  registerAppResource(
    server,
    "connections",
    resourceUri,
    { mimeType: RESOURCE_MIME_TYPE },
    async () => ({
      contents: [
        {
          uri: resourceUri,
          mimeType: RESOURCE_MIME_TYPE,
          text: await readFile(
            new URL("./dist/mcp-app.html", import.meta.url),
            "utf8",
          ),
          _meta: {
            ui: {
              prefersBorder: true,
              csp: {
                connectDomains: [],
                resourceDomains: [],
                frameDomains: [],
              },
            },
          },
        },
      ],
    }),
  );
  return server;
};

export const createConfiguredClient = () => {
  const prismaticUrl = process.env.PRISMATIC_URL;
  const token = process.env.PRISMATIC_ACCESS_TOKEN;
  if (!prismaticUrl || !token)
    throw new Error(
      "Set PRISMATIC_URL and a server-side PRISMATIC_ACCESS_TOKEN. See README.",
    );
  return createNodeClient({
    prismaticUrl,
    trustRemoteCode: true,
    allowInsecureLocalhost: process.env.SOLIS_FIXTURE === "1",
    cacheDir: process.env.SOLIS_RUNTIME_CACHE_DIR,
    session: { scope: "local-stdio-user", getAccessToken: async () => token },
  });
};

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const client = createConfiguredClient();
    const server = createServer(client);
    const dispose = () => client.dispose();
    process.once("SIGTERM", dispose);
    process.once("SIGINT", dispose);
    server.server.onclose = dispose;
    await server.connect(new StdioServerTransport());
  } catch {
    console.error(
      "Could not start the connections server. Check local configuration; no credential details are logged.",
    );
    process.exitCode = 1;
  }
}
