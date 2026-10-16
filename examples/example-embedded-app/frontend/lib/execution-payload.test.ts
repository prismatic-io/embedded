import assert from "node:assert/strict";
import { createServer, type RequestListener } from "node:http";
import { test } from "node:test";
import { encode } from "@msgpack/msgpack";
import type { ExecutionPayloadDescriptor } from "@prismatic-io/solis-core/protocol";
import {
  fetchExecutionPayload,
  MAX_PAYLOAD_PREVIEW_BYTES,
  payloadView,
  readBounded,
} from "./execution-payload";

const descriptor = (
  encoding: ExecutionPayloadDescriptor["encoding"],
): ExecutionPayloadDescriptor => ({
  get: { url: "https://storage.invalid/payload", method: "GET" },
  head: null,
  encoding,
  contentType: null,
  expiresAt: null,
});

async function withStorage(
  handler: RequestListener,
  run: (url: string) => Promise<void>,
) {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert(address && typeof address !== "string");
  try {
    await run(`http://127.0.0.1:${address.port}/payload`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

test("MessagePack preserves PDF and opaque binary bytes as downloadable files", async () => {
  const pdf = new TextEncoder().encode("%PDF-1.7\nexample");
  const binary = new Uint8Array([0, 255, 128, 7]);
  const bytes = encode(
    { invoice: pdf, nested: { binary }, integer: 9223372036854775807n },
    { useBigInt64: true },
  );
  const view = payloadView(bytes, descriptor("msgpack"));
  assert.equal(view.bytes, bytes.length);
  assert(view.text?.includes("9223372036854775807n"));
  assert(view.text?.includes('"binary": "attachment-1.pdf"'));
  assert.equal(view.files[1].blob.type, "application/pdf");
  assert.deepEqual(new Uint8Array(await view.files[1].blob.arrayBuffer()), pdf);
  assert.deepEqual(
    new Uint8Array(await view.files[2].blob.arrayBuffer()),
    binary,
  );
  assert.deepEqual(
    new Uint8Array(await view.files[0].blob.arrayBuffer()),
    bytes,
  );
});

test("raw PDF is detected without assuming JSON; JSON remains readable", () => {
  const pdf = payloadView(
    new TextEncoder().encode("%PDF-1.4\n"),
    descriptor("binary"),
  );
  assert.equal(pdf.text, null);
  assert.equal(pdf.files[0].label, "payload.pdf");
  assert.equal(pdf.files[0].blob.type, "application/pdf");
  const json = payloadView(
    new TextEncoder().encode('{"ok":true}'),
    descriptor("json"),
  );
  assert.equal(json.text, '{\n  "ok": true\n}');
  assert.throws(() =>
    payloadView(new Uint8Array([193]), descriptor("msgpack")),
  );
});

test("bounded reads reject oversized content lengths and chunked streams and release the reader", async () => {
  const signal = new AbortController().signal;
  await assert.rejects(
    readBounded(
      new Response("{}", {
        headers: { "content-length": String(MAX_PAYLOAD_PREVIEW_BYTES + 1) },
      }),
      signal,
    ),
    /20 MiB/,
  );
  let canceled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(MAX_PAYLOAD_PREVIEW_BYTES + 1));
    },
    cancel() {
      canceled = true;
    },
  });
  await assert.rejects(readBounded(new Response(stream), signal), /20 MiB/);
  assert.equal(canceled, true);
  assert.equal(stream.locked, false);
});

test("host fetch uses independent signed HEAD and GET descriptors and headers, only when requested", async () => {
  const requests: string[] = [];
  await withStorage(
    (request, response) => {
      requests.push(`${request.method} ${request.headers["x-signed-method"]}`);
      assert.equal(request.headers.cookie, undefined);
      assert.equal(request.headers.authorization, undefined);
      response.setHeader("content-type", "application/json");
      response.end('{"ok":true}');
    },
    async (url) => {
      const signed: ExecutionPayloadDescriptor = {
        ...descriptor("json"),
        get: { url, method: "GET", headers: { "x-signed-method": "get" } },
        head: { url, method: "HEAD", headers: { "x-signed-method": "head" } },
      };
      assert.deepEqual(requests, []);
      const view = await fetchExecutionPayload({
        descriptor: signed,
        signal: new AbortController().signal,
      });
      assert.deepEqual(requests, ["HEAD head", "GET get"]);
      assert(view?.text?.includes('"ok": true'));
    },
  );
});

test("403 and 404 report unavailable or expired without claiming which; HEAD failure never fetches GET", async () => {
  for (const status of [403, 404]) {
    const methods: string[] = [];
    await withStorage(
      (request, response) => {
        methods.push(request.method ?? "");
        response.statusCode = status;
        response.end();
      },
      async (url) => {
        const signed: ExecutionPayloadDescriptor = {
          ...descriptor("json"),
          get: { url, method: "GET" },
          head: { url, method: "HEAD" },
        };
        await assert.rejects(
          fetchExecutionPayload({
            descriptor: signed,
            signal: new AbortController().signal,
          }),
          /unavailable.*expired/,
        );
        assert.deepEqual(methods, ["HEAD"]);
        await assert.rejects(
          fetchExecutionPayload({
            descriptor: { ...signed, head: null },
            signal: new AbortController().signal,
          }),
          /unavailable.*expired/,
        );
        assert.deepEqual(methods, ["HEAD", "GET"]);
      },
    );
  }
});

test("empty payload and canceled requests do not produce stale data", async () => {
  await withStorage(
    (_request, response) => response.end(),
    async (url) => {
      const signed = {
        ...descriptor("binary"),
        get: { url, method: "GET" as const },
      };
      assert.equal(
        await fetchExecutionPayload({
          descriptor: signed,
          signal: new AbortController().signal,
        }),
        null,
      );
      const controller = new AbortController();
      controller.abort();
      await assert.rejects(
        fetchExecutionPayload({
          descriptor: signed,
          signal: controller.signal,
        }),
        { name: "AbortError" },
      );
    },
  );
});

test("explicit download bypasses preview limit and preserves the original file without decoding", async () => {
  const bytes = new Uint8Array(MAX_PAYLOAD_PREVIEW_BYTES + 1);
  await withStorage(
    (_request, response) => {
      response.setHeader("content-length", bytes.length);
      response.end(bytes);
    },
    async (url) => {
      const signed: ExecutionPayloadDescriptor = {
        ...descriptor("msgpack"),
        get: { url, method: "GET" },
      };
      await assert.rejects(
        fetchExecutionPayload({
          descriptor: signed,
          signal: new AbortController().signal,
        }),
        /20 MiB/,
      );
      const view = await fetchExecutionPayload({
        descriptor: signed,
        signal: new AbortController().signal,
        downloadOnly: true,
      });
      assert.equal(view?.text, null);
      assert.equal(view?.files[0].label, "payload.msgpack");
      assert.equal(view?.files[0].blob.size, bytes.length);
    },
  );
});
