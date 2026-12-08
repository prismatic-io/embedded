/**
 * `/api/webhooks`: the tenant's webhook subscriptions and recent deliveries.
 *
 * The Acme connector's triggers create and delete subscriptions here when a
 * flow is deployed or removed, and the frontend's Developer page lists them.
 */

import { Hono } from "hono";
import { z } from "zod";
import type { AppDeps, AppEnv } from "../app.ts";
import { requireTenant } from "../auth.ts";
import { notFound, readBody } from "../http.ts";
import { WEBHOOK_EVENTS } from "../webhooks.ts";

const EVENT_NAMES = [...WEBHOOK_EVENTS, "*"] as const;

const createSubscriptionSchema = z.object({
  url: z
    .url({
      protocol: /^https?$/,
      error: "Enter an http:// or https:// URL.",
    })
    .max(2000),
  events: z
    .array(
      z.enum(EVENT_NAMES, {
        error: `Events must be from: ${EVENT_NAMES.join(", ")}.`,
      }),
      { error: "Events must be a list of event names." },
    )
    .min(1, "Choose at least one event."),
  description: z.string().trim().max(500).nullish(),
});

export function webhookRoutes(deps: AppDeps) {
  const { webhooks } = deps;

  return new Hono<AppEnv>()
    .use(requireTenant(deps))
    .get("/", (c) => {
      return c.json({ data: webhooks.listSubscriptions(c.var.tenant.id) });
    })
    .post("/", async (c) => {
      const input = await readBody(c, createSubscriptionSchema);
      // Only this response includes the signing secret.
      const subscription = webhooks.createSubscription(c.var.tenant.id, {
        ...input,
        events: [...new Set(input.events)],
      });
      return c.json(subscription, 201);
    })
    .get("/deliveries", (c) => {
      return c.json({ data: webhooks.listDeliveries(c.var.tenant.id, 50) });
    })
    .delete("/:id", (c) => {
      if (!webhooks.deleteSubscription(c.var.tenant.id, c.req.param("id"))) {
        throw notFound("Webhook subscription");
      }
      return c.body(null, 204);
    })
    .post("/:id/test", (c) => {
      const tenantId = c.var.tenant.id;
      const subscription = webhooks.getSubscription(
        tenantId,
        c.req.param("id"),
      );
      if (!subscription) throw notFound("Webhook subscription");
      return c.json(webhooks.ping(tenantId, subscription));
    });
}
