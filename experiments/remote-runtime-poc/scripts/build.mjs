import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile, rename } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../", import.meta.url));
export const build = async () => {
  const bytes = await readFile(`${root}server/runtime/score.mjs`);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  await mkdir(`${root}server/public/modules`, { recursive: true });
  await writeFile(`${root}server/public/modules/${sha256}.mjs`, bytes);
  const manifest = { host: 1, contract: 1, capabilities: ["score"], sha256,
    module: `/modules/${sha256}.mjs` };
  await writeFile(`${root}server/public/manifest.next`, JSON.stringify(manifest));
  await rename(`${root}server/public/manifest.next`, `${root}server/public/manifest.json`);
  return manifest;
};
if (process.argv[1] === fileURLToPath(import.meta.url)) await build();
