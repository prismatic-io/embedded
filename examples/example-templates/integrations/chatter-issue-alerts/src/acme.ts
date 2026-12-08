import { createHmac, timingSafeEqual } from "node:crypto";
import type { ActionContext, Connection, TriggerPayload } from "@prismatic-io/spectral";

/**
 * A small client for the Acme API. It authenticates with the `acme-api`
 * connection: an org-activated customer connection whose values (the API's
 * base URL and the customer's own Acme API key) Acme's backend sets for each
 * customer, so customers never enter a key.
 */

export type IssueStatus = "todo" | "in_progress" | "done" | "canceled";
export type IssuePriority = "none" | "low" | "medium" | "high" | "urgent";

export interface Issue {
  id: string;
  key: string;
  title: string;
  description: string;
  status: IssueStatus;
  priority: IssuePriority;
  assigneeEmail: string | null;
  contactId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The body of every webhook request Acme sends. */
export interface WebhookEvent<T> {
  id: string;
  event: string;
  occurredAt: string;
  tenantId: string;
  data: T;
  /** The record before an update. Only `*.updated` events have it. */
  previous?: T;
}

export interface WebhookSubscription {
  id: string;
  url: string;
  events: string[];
  secret?: string;
  description?: string;
}

/** The connection's key in this integration's configuration. */
const CONNECTION_KEY = "acme";

/**
 * The instance's Acme connection. Flows get it as `context.connections`.
 * Webhook lifecycle handlers get only the raw config variables, where the
 * connection's key is its scoped name, `instance.acme`.
 */
export function acmeConnection(context: Pick<ActionContext, "connections" | "configVars">) {
  const connections = context.connections as
    | { instance?: Record<string, Connection | undefined> }
    | undefined;
  return (
    connections?.instance?.[CONNECTION_KEY] ??
    (context.configVars?.[`instance.${CONNECTION_KEY}`] as Connection | undefined)
  );
}

export interface AcmeClient {
  /** The Acme API's base URL, such as `https://acme.example.com/api`. */
  baseUrl: string;
  request<T>(method: string, path: string, body?: unknown): Promise<T>;
}

export function acmeClient(connection: Connection | undefined): AcmeClient {
  const baseUrl = String(connection?.fields?.baseUrl ?? "").replace(/\/+$/, "");
  const apiKey = String(connection?.fields?.apiKey ?? "");
  if (!baseUrl || !apiKey) {
    throw new Error("The Acme API connection (acme-api) needs a base URL and an API key.");
  }

  return {
    baseUrl,
    async request<T>(method: string, path: string, body?: unknown): Promise<T> {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Acme API ${method} ${path} returned ${response.status}: ${text}`);
      }
      return (response.status === 204 ? undefined : await response.json()) as T;
    },
  };
}

/** The web address of Acme's app, for links: the API's base URL without `/api`. */
export function appUrl(connection: Connection | undefined): string | undefined {
  const baseUrl = String(connection?.fields?.baseUrl ?? "").replace(/\/+$/, "");
  return baseUrl ? baseUrl.replace(/\/api$/, "") : undefined;
}

/** Where a flow keeps its Acme webhook subscription, in cross-flow state. */
const subscriptionKey = (context: Pick<ActionContext, "flow">) =>
  `${context.flow.stableId}-acme-subscription`;

/**
 * Subscribes the current flow's webhook URL to Acme events, and returns the
 * state to persist. Use it as a flow's `webhookLifecycleHandlers.create`, which
 * Prismatic runs on every deploy, so it first removes any subscription it made
 * before for the same URL.
 */
export async function subscribeFlow(context: ActionContext, events: string[], description: string) {
  const client = acmeClient(acmeConnection(context));
  const url = context.webhookUrls[context.flow.name];

  const { data: existing } = await client.request<{ data: WebhookSubscription[] }>(
    "GET",
    "/webhooks",
  );
  for (const subscription of existing.filter((s) => s.url === url)) {
    await client.request("DELETE", `/webhooks/${subscription.id}`);
  }

  const subscription = await client.request<WebhookSubscription>("POST", "/webhooks", {
    url,
    events,
    description,
  });
  context.logger.info(`Subscribed ${url} to Acme events: ${events.join(", ")}`);
  return {
    crossFlowState: {
      [subscriptionKey(context)]: { id: subscription.id, secret: subscription.secret },
    },
  };
}

/** Removes the subscription `subscribeFlow` made. Use it as `webhookLifecycleHandlers.delete`. */
export async function unsubscribeFlow(context: ActionContext) {
  const saved = context.crossFlowState[subscriptionKey(context)] as { id?: string } | undefined;
  if (!saved?.id) return;
  const client = acmeClient(acmeConnection(context));
  try {
    await client.request("DELETE", `/webhooks/${saved.id}`);
  } catch (error) {
    // Already gone, perhaps deleted from Acme's Developer page. Nothing to clean up.
    if (!String(error).includes("404")) throw error;
  }
  return { crossFlowState: { [subscriptionKey(context)]: null } };
}

/** The request body exactly as Acme sent it, for checking its signature. */
function rawBodyText(payload: TriggerPayload): string {
  const data = payload.rawBody.data as unknown;
  if (typeof data === "string") return data;
  if (Buffer.isBuffer(data)) return data.toString("utf8");
  if (data && typeof data === "object" && Array.isArray((data as { data?: unknown }).data)) {
    return Buffer.from((data as { data: number[] }).data).toString("utf8");
  }
  return JSON.stringify(payload.body.data);
}

/**
 * Checks the `X-Acme-Signature` header: `sha256=` and the hex HMAC-SHA256 of
 * the raw body, keyed with the subscription's secret. Throws when the signature
 * is wrong. Requests are accepted unchecked only when there is no saved secret,
 * such as a test request to an instance that hasn't subscribed.
 */
export function verifyAcmeSignature(
  context: Pick<ActionContext, "flow" | "crossFlowState" | "logger">,
  payload: TriggerPayload,
): void {
  const saved = context.crossFlowState[subscriptionKey(context)] as { secret?: string } | undefined;
  if (!saved?.secret) {
    context.logger.warn("No Acme webhook secret is saved, so the signature was not checked.");
    return;
  }

  const header = Object.entries(payload.headers).find(
    ([name]) => name.toLowerCase() === "x-acme-signature",
  )?.[1];
  const expected = `sha256=${createHmac("sha256", saved.secret).update(rawBodyText(payload)).digest("hex")}`;
  const valid =
    typeof header === "string" &&
    header.length === expected.length &&
    timingSafeEqual(Buffer.from(header), Buffer.from(expected));
  if (!valid) {
    throw new Error("The request's X-Acme-Signature does not match. It did not come from Acme.");
  }
}
