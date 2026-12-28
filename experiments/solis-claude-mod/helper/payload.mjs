import { decode } from "../dist/payload-codec.mjs";

export const MAX_PAYLOAD_BYTES = 16384;

/** Only transport validation belongs here; the fixture flow owns its input rules. */
export const readTestInput = async (stream) => {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of stream) {
    bytes += Buffer.byteLength(chunk);
    if (bytes > MAX_PAYLOAD_BYTES) throw new Error("input-bound");
    chunks.push(Buffer.from(chunk));
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text.trim()) return undefined;
  const input = JSON.parse(text);
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some((key) => key !== "payload")) throw new Error("input");
  if (!Object.hasOwn(input, "payload")) return undefined;
  if (!input.payload || typeof input.payload !== "object" || Array.isArray(input.payload))
    throw new Error("payload-object");
  return input.payload;
};

export const loadTriggerPayload = async ({ client, input, signal, request = fetch }) => {
  const descriptor = await client.executions.payload({ ...input, source: { kind: "trigger" } });
  if (!descriptor) return { status: "unavailable" };
  const response = await request(descriptor.get.url, {
    method: "GET", headers: descriptor.get.headers, credentials: "omit",
    redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  });
  if ([403, 404].includes(response.status)) return { status: "unavailable" };
  if (!response.ok) throw new Error("payload-fetch");
  const declared = Number(response.headers.get("content-length"));
  if (declared > MAX_PAYLOAD_BYTES) {
    await response.body?.cancel();
    return { status: "tooLarge", limit: MAX_PAYLOAD_BYTES };
  }
  const reader = response.body?.getReader();
  if (!reader) return { status: "unavailable" };
  const chunks = [];
  let bytes = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const result = await reader.read();
      if (result.done) break;
      bytes += result.value.byteLength;
      if (bytes > MAX_PAYLOAD_BYTES) return { status: "tooLarge", limit: MAX_PAYLOAD_BYTES };
      chunks.push(result.value);
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
  if (!bytes) return { status: "unavailable" };
  const raw = Buffer.concat(chunks);
  const contentType = response.headers.get("content-type") ?? descriptor.contentType ?? "";
  const body = descriptor.encoding === "json" || contentType.includes("json")
    ? JSON.parse(raw.toString("utf8")) : decode(raw);
  const json = JSON.stringify(body, (_key, value) =>
    typeof value === "bigint" ? value.toString()
      : value instanceof Uint8Array ? `[binary: ${value.byteLength} bytes]` : value, 2);
  if (json.length > 12000) return { status: "tooLarge", limit: MAX_PAYLOAD_BYTES };
  return { status: "available", json, bytes, encoding: descriptor.encoding };
};
