import { build } from "esbuild";
import { mkdir, readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const outfile = new URL("../dist/solis-node.mjs", import.meta.url);
await mkdir(new URL("../dist/", import.meta.url), { recursive: true });
await build({
  entryPoints: [fileURLToPath(new URL("../../../packages/solis-core/src/node.ts", import.meta.url))],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
});
await build({
  stdin: {
    contents: 'export { decode, encode } from "@msgpack/msgpack";',
    resolveDir: fileURLToPath(new URL("../", import.meta.url)),
    loader: "js",
  },
  outfile: fileURLToPath(new URL("../dist/payload-codec.mjs", import.meta.url)),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
});
const code = await readFile(outfile, "utf8");
assert(!/query\s+headlessExecution|Step execution failed\.|Bearer |Authorization/.test(code), "Thin loader boundary violated");
console.log("Built actual thin Node SDK; domain-query/mapping boundary assertion passed.");
