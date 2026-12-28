import { createHash, randomUUID } from "node:crypto";
import {
  link,
  lstat,
  mkdir,
  readFile,
  unlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  type RemoteRuntimeManifest,
  type RemoteRuntimeModule,
  RUNTIME_CONTRACT,
  RUNTIME_HOST_ABI,
  RUNTIME_MANIFEST_PATH,
} from "../runtime/contract.js";
import { RuntimeLoadError } from "./errors.js";

const digest = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const fail: (message: string) => never = (message) => {
  throw new RuntimeLoadError("SOLIS_RUNTIME_INTEGRITY", message);
};

/** Stop waiting on code acquisition; this cannot unload or sandbox evaluated ESM. */
export const abortable = <T>(
  pending: Promise<T>,
  signal: AbortSignal,
  releaseLate?: (value: T) => void,
): Promise<T> =>
  new Promise((resolve, reject) => {
    const aborted = () => {
      signal.removeEventListener("abort", aborted);
      reject(signal.reason);
    };
    signal.addEventListener("abort", aborted, { once: true });
    if (signal.aborted) aborted();
    pending.then(
      (value) => {
        signal.removeEventListener("abort", aborted);
        if (signal.aborted) {
          try {
            releaseLate?.(value);
          } catch {
            /* Cancellation must release other resources too. */
          }
          return;
        }
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", aborted);
        if (!signal.aborted) reject(error);
      },
    );
  });

export interface RuntimeLoaderOptions {
  prismaticUrl: string;
  cacheDir?: string;
  fetch?: typeof globalThis.fetch;
  /** Development only. HTTP remains forbidden except loopback. */
  allowInsecureLocalhost?: boolean;
}

export const runtimeOrigin = (options: RuntimeLoaderOptions) => {
  const url = new URL(options.prismaticUrl);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && loopback && options.allowInsecureLocalhost))
  )
    throw new RuntimeLoadError(
      "SOLIS_RUNTIME_LOAD_FAILED",
      "Runtime delivery requires a trusted HTTPS origin (or explicitly enabled loopback HTTP).",
    );
  return url.origin;
};

const readBounded = async (response: Response, limit: number) => {
  if (Number(response.headers.get("content-length")) > limit) {
    await response.body?.cancel();
    fail("Runtime response exceeds its size limit.");
  }
  const reader = response.body?.getReader();
  if (!reader) fail("Runtime response has no body.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) fail("Runtime response exceeds its size limit.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
};

const validate = (value: unknown): RemoteRuntimeManifest => {
  if (!value || typeof value !== "object")
    throw new RuntimeLoadError(
      "SOLIS_RUNTIME_INCOMPATIBLE",
      "Invalid runtime manifest.",
    );
  const manifest = value as Partial<RemoteRuntimeManifest>;
  if (
    manifest.host !== RUNTIME_HOST_ABI ||
    manifest.contract !== RUNTIME_CONTRACT ||
    !Array.isArray(manifest.capabilities) ||
    !manifest.capabilities.every((name) => typeof name === "string") ||
    !manifest.capabilities.includes("executions")
  )
    throw new RuntimeLoadError(
      "SOLIS_RUNTIME_INCOMPATIBLE",
      "The frontend runtime does not support this host, contract, or executions capability.",
    );
  if (
    typeof manifest.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(manifest.sha256) ||
    manifest.module !== `/headless/runtime/v1/modules/${manifest.sha256}.mjs`
  )
    fail("Runtime artifact must have a content-addressed module URL.");
  return Object.freeze({
    host: 1,
    contract: 1,
    capabilities: Object.freeze([...manifest.capabilities]),
    sha256: manifest.sha256,
    module: manifest.module,
  });
};

const loadCache = async (
  file: string,
  sha256: string,
): Promise<Buffer | undefined> => {
  try {
    const stat = await lstat(file);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      (process.getuid && stat.uid !== process.getuid())
    )
      fail("Runtime cache file is not a trusted regular file.");
    if (stat.size > 2 * 1024 * 1024)
      fail("Cached runtime exceeds its size limit.");
    const bytes = await readFile(file);
    if (digest(bytes) !== sha256) fail("Cached runtime digest was rejected.");
    return bytes;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
};

/** Only distribution and host-contract logic. No platform requests or domain implementation. */
export const loadRemoteRuntime = async (
  options: RuntimeLoaderOptions,
  signal: AbortSignal,
): Promise<{
  manifest: RemoteRuntimeManifest;
  module: RemoteRuntimeModule;
}> => {
  const origin = runtimeOrigin(options);
  const request = options.fetch ?? globalThis.fetch;
  const get = async (path: string, limit: number) => {
    const response = await request(new URL(path, origin), {
      method: "GET",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
    });
    if (!response.ok)
      throw new RuntimeLoadError(
        "SOLIS_RUNTIME_LOAD_FAILED",
        `Runtime download failed (${response.status}).`,
      );
    return readBounded(response, limit);
  };
  const manifest = validate(
    JSON.parse((await get(RUNTIME_MANIFEST_PATH, 64 * 1024)).toString("utf8")),
  );
  const cache =
    options.cacheDir ??
    join(homedir(), ".cache", "prismatic", "solis-runtime-v1");
  await mkdir(cache, { recursive: true, mode: 0o700 });
  const directory = await lstat(cache);
  if (
    !directory.isDirectory() ||
    directory.isSymbolicLink() ||
    (process.getuid && directory.uid !== process.getuid())
  )
    fail("Runtime cache directory is not trusted.");
  const file = join(cache, `${manifest.sha256}.mjs`);
  if (!(await loadCache(file, manifest.sha256))) {
    const bytes = await get(manifest.module, 2 * 1024 * 1024);
    if (digest(bytes) !== manifest.sha256)
      fail("Downloaded runtime digest was rejected.");
    const temporary = join(cache, `.${manifest.sha256}.${randomUUID()}.tmp`);
    await writeFile(temporary, bytes, { flag: "wx", mode: 0o600 });
    try {
      // Link a complete file without overwriting an existing cache entry.
      try {
        await link(temporary, file);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    } finally {
      await unlink(temporary);
    }
  }
  if (!(await loadCache(file, manifest.sha256)))
    fail("Runtime cache entry disappeared before import.");
  signal.throwIfAborted();
  const module = await abortable(
    import(
      /* @vite-ignore */ pathToFileURL(file).href
    ) as Promise<RemoteRuntimeModule>,
    signal,
  );
  signal.throwIfAborted();
  if (
    module.host !== manifest.host ||
    module.contract !== manifest.contract ||
    !Array.isArray(module.capabilities) ||
    !module.capabilities.includes("executions") ||
    typeof module.createRuntime !== "function"
  )
    throw new RuntimeLoadError(
      "SOLIS_RUNTIME_INCOMPATIBLE",
      "Runtime exports do not implement the declared host contract.",
    );
  return { manifest, module };
};
