import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { fileURLToPath } from "node:url";

export const connectStdio = async (
  env: Record<string, string>,
  entry: "server.ts" | "demo.ts" = "server.ts",
) => {
  const client = new Client({ name: "solis-fixture-host", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      "--import",
      fileURLToPath(
        new URL("./node_modules/tsx/dist/loader.mjs", import.meta.url),
      ),
      fileURLToPath(new URL(`./${entry}`, import.meta.url)),
    ],
    env: { PATH: process.env.PATH ?? "", ...env },
    cwd: "/",
    stderr: "pipe",
  });
  let stderr = "";
  transport.stderr?.on("data", (chunk) => {
    stderr += String(chunk);
  });
  await client.connect(transport);
  return { client, stderr: () => stderr, close: () => client.close() };
};
