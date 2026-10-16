import { decode } from "@msgpack/msgpack";
import type { ExecutionPayloadDescriptor } from "@prismatic-io/solis-core/protocol";

export const MAX_PAYLOAD_PREVIEW_BYTES = 20 * 1024 * 1024;
export type PayloadView = {
  text: string | null;
  files: { label: string; blob: Blob }[];
  bytes: number;
};

const isPdf = (bytes: Uint8Array) =>
  bytes[0] === 37 &&
  bytes[1] === 80 &&
  bytes[2] === 68 &&
  bytes[3] === 70 &&
  bytes[4] === 45;

export async function readBounded(response: Response, signal: AbortSignal) {
  if (
    Number(response.headers.get("content-length")) > MAX_PAYLOAD_PREVIEW_BYTES
  ) {
    await response.body?.cancel();
    throw new Error("Payload exceeds the 20 MiB demo inspection limit.");
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_PAYLOAD_PREVIEW_BYTES)
        throw new Error("Payload exceeds the 20 MiB demo inspection limit.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export function payloadView(
  bytes: Uint8Array,
  descriptor: ExecutionPayloadDescriptor,
): PayloadView {
  const files: PayloadView["files"] = [];
  const blobOf = (value: Uint8Array, type: string) =>
    new Blob([new Uint8Array(value)], { type });
  if (descriptor.encoding === "binary") {
    files.push({
      label: isPdf(bytes) ? "payload.pdf" : "payload.bin",
      blob: blobOf(
        bytes,
        isPdf(bytes)
          ? "application/pdf"
          : (descriptor.contentType ?? "application/octet-stream"),
      ),
    });
    return { bytes: bytes.length, text: null, files };
  }
  const value: unknown =
    descriptor.encoding === "msgpack"
      ? decode(bytes, { useBigInt64: true })
      : JSON.parse(new TextDecoder().decode(bytes));
  const text =
    JSON.stringify(
      value,
      (_key, entry: unknown) => {
        if (entry instanceof Uint8Array) {
          const label = `attachment-${files.length + 1}${isPdf(entry) ? ".pdf" : ".bin"}`;
          files.push({
            label,
            blob: blobOf(
              entry,
              isPdf(entry) ? "application/pdf" : "application/octet-stream",
            ),
          });
          return { binary: label, bytes: entry.byteLength };
        }
        if (typeof entry === "bigint") return `${entry}n`;
        return entry;
      },
      2,
    ) ?? String(value);
  files.unshift({
    label:
      descriptor.encoding === "msgpack" ? "payload.msgpack" : "payload.json",
    blob: blobOf(
      bytes,
      descriptor.encoding === "msgpack"
        ? "application/msgpack"
        : "application/json",
    ),
  });
  return { bytes: bytes.length, text, files };
}

export async function fetchExecutionPayload({
  descriptor,
  signal,
  downloadOnly = false,
}: {
  descriptor: ExecutionPayloadDescriptor;
  signal: AbortSignal;
  downloadOnly?: boolean;
}): Promise<PayloadView | null> {
  if (descriptor.head) {
    const response = await fetch(descriptor.head.url, {
      method: descriptor.head.method,
      headers: descriptor.head.headers,
      credentials: "omit",
      cache: "no-store",
      signal,
    });
    if (!response.ok)
      throw new Error(
        `Payload metadata request returned ${response.status}. Data may be unavailable or its signed link may have expired. Retry to acquire a fresh link.`,
      );
    if (
      !downloadOnly &&
      Number(response.headers.get("content-length")) > MAX_PAYLOAD_PREVIEW_BYTES
    )
      throw new Error("Payload exceeds the 20 MiB demo inspection limit.");
  }
  const response = await fetch(descriptor.get.url, {
    method: descriptor.get.method,
    headers: descriptor.get.headers,
    credentials: "omit",
    cache: "no-store",
    signal,
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(
      `Payload request returned ${response.status}. Data may be unavailable or its signed link may have expired. Retry to acquire a fresh link.`,
    );
  }
  if (downloadOnly) {
    const blob = await response.blob();
    signal.throwIfAborted();
    return {
      text: null,
      bytes: blob.size,
      files: [
        {
          label:
            descriptor.encoding === "msgpack"
              ? "payload.msgpack"
              : descriptor.encoding === "json"
                ? "payload.json"
                : descriptor.contentType === "application/pdf"
                  ? "payload.pdf"
                  : "payload.bin",
          blob,
        },
      ],
    };
  }
  const bytes = await readBounded(response, signal);
  signal.throwIfAborted();
  return bytes.length ? payloadView(bytes, descriptor) : null;
}
