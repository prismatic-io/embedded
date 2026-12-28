import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

if (!process.env.SOLIS_FRONTEND_ROOT)
  throw new Error("Set SOLIS_FRONTEND_ROOT first.");
console.log(
  JSON.stringify(
    {
      mcpServers: {
        "solis-connections-node-demo": {
          command: process.execPath,
          args: [
            "--import",
            fileURLToPath(
              new URL("./node_modules/tsx/dist/loader.mjs", import.meta.url),
            ),
            fileURLToPath(new URL("./demo.ts", import.meta.url)),
          ],
          env: {
            SOLIS_FRONTEND_ROOT: resolve(process.env.SOLIS_FRONTEND_ROOT),
          },
        },
      },
    },
    null,
    2,
  ),
);
