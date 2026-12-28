import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const origin = "http://127.0.0.1:4317";
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const openSession = async ({ cache = ".cache", request = fetch } = {}) => {
  const get = async (path) => {
    console.error(`GET ${origin}${path}`);
    const response = await request(`${origin}${path}`, {
      signal: AbortSignal.timeout(5000), redirect: "error",
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  };
  const metadata = await (await get("/manifest.json")).json();
  if (metadata.host !== 1 || metadata.contract !== 1 ||
      JSON.stringify(metadata.capabilities) !== '["score"]') throw new Error("Incompatible contract");
  if (!/^[a-f0-9]{64}$/.test(metadata.sha256) ||
      metadata.module !== `/modules/${metadata.sha256}.mjs`) throw new Error("Invalid module address");
  const bytes = Buffer.from(await (await get(metadata.module)).arrayBuffer());
  if (bytes.length > 65536 || digest(bytes) !== metadata.sha256) throw new Error("Artifact digest rejected");
  await mkdir(cache, { recursive: true });
  const file = resolve(cache, `${metadata.sha256}.mjs`);
  try {
    await writeFile(file, bytes, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  if (digest(await readFile(file)) !== metadata.sha256) throw new Error("Cached digest rejected");
  const runtime = await import(pathToFileURL(file).href);
  return { version: runtime.version, score: runtime.score };
};
