/**
 * Outgoing webhooks: subscriptions, signing, and delivery.
 *
 * Every create, update, or delete of a contact or issue calls `emit`, which
 * stores one delivery per matching subscription and sends it in the
 * background, so the API response never waits on a subscriber. A delivery
 * is tried up to 3 times (after 1s, then 5s); any 2xx response is success.
 *
 * Each request carries `X-Acme-Signature: sha256=<hex>`, an HMAC-SHA256 of
 * the raw body keyed with the subscription's secret. Receivers recompute it
 * to check that the request came from Acme (see `signPayload`).
 */

import { createHmac } from "node:crypto";
import { type Database, newId, now, type Row, randomString } from "./db.ts";

export const WEBHOOK_EVENTS = [
  "contact.created",
  "contact.updated",
  "contact.deleted",
  "issue.created",
  "issue.updated",
  "issue.deleted",
] as const;

export type RecordEvent = (typeof WEBHOOK_EVENTS)[number];
export type WebhookEvent = RecordEvent | "ping";

export interface WebhookSubscription {
  id: string;
  url: string;
  /** Event names, or `"*"` for all of them. */
  events: string[];
  description: string | null;
  createdAt: string;
  /** Only returned when the subscription is created. */
  secret?: string;
}

export type DeliveryStatus = "pending" | "succeeded" | "failed";

export interface WebhookDelivery {
  id: string;
  subscriptionId: string;
  /** The subscription's URL, or null if it has since been deleted. */
  url: string | null;
  event: WebhookEvent;
  payload: WebhookPayload;
  status: DeliveryStatus;
  attempts: number;
  responseStatus: number | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The JSON body of every webhook request. */
export interface WebhookPayload {
  id: string;
  event: WebhookEvent;
  occurredAt: string;
  tenantId: string;
  /** The record after the change (before it, for deletes). */
  data: unknown;
  /** The record before an update. */
  previous?: unknown;
}

/** The `X-Acme-Signature` value for a raw request body. */
export function signPayload(secret: string, rawBody: string): string {
  const hex = createHmac("sha256", secret).update(rawBody).digest("hex");
  return `sha256=${hex}`;
}

/** How many deliveries to keep per tenant. Older ones are deleted. */
const DELIVERIES_KEPT = 200;

export interface WebhookOptions {
  /** Wait before each retry. Its length + 1 is the number of attempts. */
  retryDelaysMs?: number[];
  /** How long to wait for a subscriber to respond. */
  timeoutMs?: number;
}

const toSubscription = (row: Row): WebhookSubscription => ({
  id: row.id as string,
  url: row.url as string,
  events: JSON.parse(row.events as string),
  description: row.description as string | null,
  createdAt: row.created_at as string,
});

const toDelivery = (row: Row): WebhookDelivery => ({
  id: row.id as string,
  subscriptionId: row.subscription_id as string,
  url: (row.url as string | null) ?? null,
  event: row.event as WebhookEvent,
  payload: JSON.parse(row.payload as string),
  status: row.status as DeliveryStatus,
  attempts: row.attempts as number,
  responseStatus: row.response_status as number | null,
  error: row.error as string | null,
  createdAt: row.created_at as string,
  updatedAt: row.updated_at as string,
});

export class Webhooks {
  private readonly retryDelaysMs: number[];
  private readonly timeoutMs: number;
  private readonly timers = new Set<NodeJS.Timeout>();
  /** Deliveries waiting for an attempt or in the middle of one. */
  private active = 0;
  private idleWaiters: (() => void)[] = [];

  private readonly db: Database;

  constructor(db: Database, options: WebhookOptions = {}) {
    this.db = db;
    this.retryDelaysMs = options.retryDelaysMs ?? [1000, 5000];
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  // --- Subscriptions -------------------------------------------------------

  listSubscriptions(tenantId: string): WebhookSubscription[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM webhook_subscriptions WHERE tenant_id = ? ORDER BY created_at DESC, rowid DESC",
      )
      .all(tenantId) as Row[];
    return rows.map(toSubscription);
  }

  getSubscription(
    tenantId: string,
    id: string,
  ): WebhookSubscription | undefined {
    const row = this.db
      .prepare(
        "SELECT * FROM webhook_subscriptions WHERE tenant_id = ? AND id = ?",
      )
      .get(tenantId, id) as Row | undefined;
    return row && toSubscription(row);
  }

  createSubscription(
    tenantId: string,
    input: { url: string; events: string[]; description?: string | null },
  ): WebhookSubscription & { secret: string } {
    const subscription = {
      id: newId("whk"),
      url: input.url,
      events: input.events,
      description: input.description ?? null,
      createdAt: now(),
      secret: `whsec_${randomString(32)}`,
    };
    this.db
      .prepare(
        `INSERT INTO webhook_subscriptions (id, tenant_id, url, events, secret, description, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        subscription.id,
        tenantId,
        subscription.url,
        JSON.stringify(subscription.events),
        subscription.secret,
        subscription.description,
        subscription.createdAt,
      );
    return subscription;
  }

  /** Returns false if there was no such subscription. */
  deleteSubscription(tenantId: string, id: string): boolean {
    const result = this.db
      .prepare(
        "DELETE FROM webhook_subscriptions WHERE tenant_id = ? AND id = ?",
      )
      .run(tenantId, id);
    return result.changes > 0;
  }

  listDeliveries(tenantId: string, limit = 50): WebhookDelivery[] {
    const rows = this.db
      .prepare(
        `SELECT d.*, s.url FROM webhook_deliveries d
         LEFT JOIN webhook_subscriptions s ON s.id = d.subscription_id
         WHERE d.tenant_id = ? ORDER BY d.created_at DESC, d.rowid DESC LIMIT ?`,
      )
      .all(tenantId, limit) as Row[];
    return rows.map(toDelivery);
  }

  getDelivery(id: string): WebhookDelivery | undefined {
    const row = this.db
      .prepare(
        `SELECT d.*, s.url FROM webhook_deliveries d
         LEFT JOIN webhook_subscriptions s ON s.id = d.subscription_id
         WHERE d.id = ?`,
      )
      .get(id) as Row | undefined;
    return row && toDelivery(row);
  }

  // --- Sending -------------------------------------------------------------

  /**
   * Queues one delivery of `event` to every subscription in the tenant that
   * listens for it. Returns right away; delivery happens in the background.
   */
  emit(
    tenantId: string,
    event: RecordEvent,
    data: unknown,
    previous?: unknown,
  ): void {
    for (const subscription of this.listSubscriptions(tenantId)) {
      const { events } = subscription;
      if (events.includes(event) || events.includes("*")) {
        this.queue(tenantId, subscription.id, event, data, previous);
      }
    }
  }

  /** Sends a `ping` to one subscription and returns the queued delivery. */
  ping(tenantId: string, subscription: WebhookSubscription): WebhookDelivery {
    const id = this.queue(tenantId, subscription.id, "ping", {
      message: "This is a test webhook from Acme.",
      subscriptionId: subscription.id,
    });
    return this.getDelivery(id) as WebhookDelivery;
  }

  /** Re-queues deliveries left pending when the server last stopped. */
  resumePending(): void {
    const rows = this.db
      .prepare("SELECT id FROM webhook_deliveries WHERE status = 'pending'")
      .all() as Row[];
    for (const row of rows) this.schedule(row.id as string, 0);
  }

  /** Resolves once every queued delivery has finished (for tests). */
  idle(): Promise<void> {
    if (this.active === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  /** Cancels queued retries, such as on shutdown. They resume on restart. */
  close(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.active = 0;
    this.notifyIfIdle();
  }

  private queue(
    tenantId: string,
    subscriptionId: string,
    event: WebhookEvent,
    data: unknown,
    previous?: unknown,
  ): string {
    const id = newId("dlv");
    const occurredAt = now();
    const payload: WebhookPayload = {
      id,
      event,
      occurredAt,
      tenantId,
      data,
      ...(previous !== undefined && { previous }),
    };
    this.db
      .prepare(
        `INSERT INTO webhook_deliveries (id, subscription_id, tenant_id, event, payload, status, attempts, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?)`,
      )
      .run(
        id,
        subscriptionId,
        tenantId,
        event,
        JSON.stringify(payload),
        occurredAt,
        occurredAt,
      );
    this.prune(tenantId);
    this.schedule(id, 0);
    return id;
  }

  private prune(tenantId: string): void {
    this.db
      .prepare(
        `DELETE FROM webhook_deliveries WHERE tenant_id = ? AND id NOT IN (
           SELECT id FROM webhook_deliveries WHERE tenant_id = ?
           ORDER BY created_at DESC, rowid DESC LIMIT ?)`,
      )
      .run(tenantId, tenantId, DELIVERIES_KEPT);
  }

  private schedule(deliveryId: string, delayMs: number): void {
    this.active++;
    const timer = setTimeout(async () => {
      this.timers.delete(timer);
      try {
        await this.attempt(deliveryId);
      } catch (error) {
        console.error(`[webhooks] ${deliveryId}:`, error);
      } finally {
        this.active = Math.max(0, this.active - 1);
        this.notifyIfIdle();
      }
    }, delayMs);
    this.timers.add(timer);
  }

  private notifyIfIdle(): void {
    if (this.active > 0) return;
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const resolve of waiters) resolve();
  }

  /** Makes one attempt and records the outcome, scheduling a retry if due. */
  private async attempt(deliveryId: string): Promise<void> {
    const row = this.db
      .prepare(
        `SELECT d.id, d.event, d.payload, d.attempts, s.url, s.secret
         FROM webhook_deliveries d
         LEFT JOIN webhook_subscriptions s ON s.id = d.subscription_id
         WHERE d.id = ? AND d.status = 'pending'`,
      )
      .get(deliveryId) as Row | undefined;
    if (!row) return; // Pruned, or already finished.

    const attempts = (row.attempts as number) + 1;
    let responseStatus: number | null = null;
    let error: string | null = null;

    if (row.url === null) {
      error = "The subscription was deleted.";
    } else {
      const body = row.payload as string;
      try {
        const response = await fetch(row.url as string, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "Acme-Webhooks/1.0",
            "X-Acme-Event": row.event as string,
            "X-Acme-Delivery": deliveryId,
            "X-Acme-Signature": signPayload(row.secret as string, body),
          },
          body,
          redirect: "manual",
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        responseStatus = response.status;
        await response.body?.cancel();
        if (!response.ok)
          error = `The subscriber responded ${response.status}.`;
      } catch (cause) {
        error = cause instanceof Error ? cause.message : String(cause);
      }
    }

    const canRetry =
      error !== null &&
      row.url !== null &&
      attempts <= this.retryDelaysMs.length;
    const status: DeliveryStatus =
      error === null ? "succeeded" : canRetry ? "pending" : "failed";

    this.db
      .prepare(
        `UPDATE webhook_deliveries
         SET status = ?, attempts = ?, response_status = ?, error = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(status, attempts, responseStatus, error, now(), deliveryId);

    if (canRetry) {
      this.schedule(deliveryId, this.retryDelaysMs[attempts - 1]);
    }
  }
}
