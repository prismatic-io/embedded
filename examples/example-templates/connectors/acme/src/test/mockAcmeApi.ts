/**
 * A tiny in-memory stand-in for the Acme API, served over real HTTP on a random
 * local port, so tests exercise the connector's actual HTTP client and headers.
 */

import { once } from "node:events";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { exampleContact, exampleIssue } from "../examples";
import type { Contact, Issue, WebhookSubscription } from "../types";

export interface RecordedRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: IncomingHttpHeaders;
  body: any;
}

export interface MockAcmeApi {
  /** The API base URL, such as http://127.0.0.1:1234/api. */
  baseUrl: string;
  requests: RecordedRequest[];
  contacts: Map<string, Contact>;
  issues: Map<string, Issue>;
  webhooks: Map<string, WebhookSubscription>;
  close: () => Promise<void>;
}

const json = (status: number, body?: unknown) => ({ status, body });
const notFound = () => json(404, { error: { code: "not_found", message: "Not found" } });

export const startMockAcmeApi = async (): Promise<MockAcmeApi> => {
  const contacts = new Map<string, Contact>([[exampleContact.id, { ...exampleContact }]]);
  const issues = new Map<string, Issue>([[exampleIssue.id, { ...exampleIssue }]]);
  const webhooks = new Map<string, WebhookSubscription>();
  const requests: RecordedRequest[] = [];
  let seq = 0;

  const route = (req: RecordedRequest) => {
    const [, api, resource, id, sub] = req.path.split("/");
    if (api !== "api") return notFound();
    const now = new Date().toISOString();

    if (resource === "contacts") {
      if (!id && req.method === "GET") {
        const data = [...contacts.values()];
        return json(200, { data, total: data.length, limit: 50, offset: 0 });
      }
      if (!id && req.method === "POST") {
        if (!req.body?.lastName || !req.body?.email) {
          return json(422, {
            error: {
              code: "validation_failed",
              message: "Invalid contact",
              fields: { lastName: "is required" },
            },
          });
        }
        const contact: Contact = {
          ...exampleContact,
          phone: null,
          company: null,
          title: null,
          status: "lead",
          ...req.body,
          id: `con_${++seq}`,
          createdAt: now,
          updatedAt: now,
        };
        contacts.set(contact.id, contact);
        return json(201, contact);
      }
      const contact = contacts.get(id);
      if (!contact) return notFound();
      if (req.method === "GET") return json(200, contact);
      if (req.method === "PATCH") {
        const updated = { ...contact, ...req.body, updatedAt: now };
        contacts.set(id, updated);
        return json(200, updated);
      }
      if (req.method === "DELETE") {
        contacts.delete(id);
        return json(204);
      }
    }

    if (resource === "issues" && !id && req.method === "GET") {
      const data = [...issues.values()];
      return json(200, { data, total: data.length, limit: 50, offset: 0 });
    }

    if (resource === "webhooks" && !sub) {
      if (!id && req.method === "POST") {
        const subscription: WebhookSubscription = {
          id: `whk_${++seq}`,
          url: req.body.url,
          events: req.body.events,
          description: req.body.description ?? null,
          createdAt: now,
        };
        webhooks.set(subscription.id, subscription);
        return json(201, { ...subscription, secret: `whsec_test_${seq}` });
      }
      if (id && req.method === "DELETE") {
        if (!webhooks.delete(id)) return notFound();
        return json(204);
      }
    }

    return notFound();
  };

  const server: Server = createServer((incoming, res) => {
    const chunks: Buffer[] = [];
    incoming.on("data", (chunk) => chunks.push(chunk));
    incoming.on("end", () => {
      const url = new URL(incoming.url ?? "/", "http://localhost");
      const text = Buffer.concat(chunks).toString("utf8");
      const req: RecordedRequest = {
        method: incoming.method ?? "GET",
        path: url.pathname,
        query: url.searchParams,
        headers: incoming.headers,
        body: text ? JSON.parse(text) : undefined,
      };
      requests.push(req);
      const { status, body } = route(req);
      res.writeHead(status, body === undefined ? {} : { "content-type": "application/json" });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    });
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}/api`,
    requests,
    contacts,
    issues,
    webhooks,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
};
