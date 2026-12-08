/** Shared test setup: an app on an in-memory database, and a cookie-aware client. */

import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { type AppDeps, createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { openDatabase } from "../src/db.ts";
import { PrismaticProvisioner } from "../src/prismatic/provision.ts";
import { type WebhookOptions, Webhooks } from "../src/webhooks.ts";

export const BASE_ENV = {
  PUBLIC_URL: "http://localhost:8080",
  SESSION_SECRET: "test-session-secret",
};

export function createTestApp(
  env: Record<string, string> = {},
  webhookOptions: WebhookOptions = { retryDelaysMs: [20, 40], timeoutMs: 2000 },
) {
  const config = loadConfig({ ...BASE_ENV, ...env });
  const db = openDatabase(":memory:");
  const webhooks = new Webhooks(db, webhookOptions);
  const provisioner = new PrismaticProvisioner(config, db);
  const deps: AppDeps = { config, db, webhooks, provisioner };
  const app = createApp(deps);

  /** Sends a request to the app. `body` objects are sent as JSON. */
  const request = async (
    method: string,
    path: string,
    options: {
      body?: unknown;
      headers?: Record<string, string>;
      cookie?: string;
    } = {},
  ) => {
    const headers: Record<string, string> = { ...options.headers };
    if (options.cookie) headers.Cookie = options.cookie;
    let body: string | undefined;
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body =
        typeof options.body === "string"
          ? options.body
          : JSON.stringify(options.body);
    }
    const response = await app.request(path, { method, headers, body });
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      // biome-ignore lint/suspicious/noExplicitAny: test responses are checked field by field.
      json: (text ? JSON.parse(text) : undefined) as any,
    };
  };

  /** Signs in and returns the session cookie and `Me`. */
  const login = async (email: string) => {
    const response = await request("POST", "/api/auth/login", {
      body: { email, password: "anything" },
    });
    const setCookie = response.headers.get("set-cookie") ?? "";
    return { ...response, cookie: setCookie.split(";")[0] };
  };

  return { app, deps, request, login };
}

export interface ReceivedRequest {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  body: string;
}

/**
 * A local HTTP server that records requests. `respond` picks each response's
 * status code (by request number, starting at 1).
 */
export async function startRecorder(
  respond: (
    requestNumber: number,
    request: ReceivedRequest,
  ) => number | { status: number; body: unknown } = () => 200,
) {
  const received: ReceivedRequest[] = [];
  const server: Server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const request = {
      method: req.method ?? "",
      url: req.url ?? "",
      headers: req.headers,
      body: Buffer.concat(chunks).toString(),
    };
    received.push(request);
    const result = respond(received.length, request);
    const { status, body } =
      typeof result === "number"
        ? { status: result, body: { ok: true } }
        : result;
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    received,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        // fetch keeps connections alive; drop them so close() finishes.
        server.closeAllConnections();
      }),
  };
}
