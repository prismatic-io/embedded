/**
 * App-event webhook triggers. When a workflow is enabled (or a builder starts
 * Listening Mode), `webhookLifecycleHandlers.create` subscribes the flow's
 * webhook URL to the chosen Acme events. Acme then POSTs each event to the
 * flow, and `perform` checks the signature and hands the event to the flow's
 * steps. When the workflow is disabled or deleted (or Listening Mode ends),
 * `delete` removes the subscription.
 *
 * https://prismatic.io/docs/custom-connectors/triggers/#app-event-webhook-triggers
 */

import {
  type ActionContext,
  input,
  type TriggerPayload,
  trigger,
  util,
} from "@prismatic-io/spectral";
import { createAcmeClient, isNotFound } from "../client";
import { connectionInput } from "../inputs";
import type { Contact, Issue, WebhookDelivery } from "../types";
import { verifySignature } from "./signature";

/** What `create` stores in cross-flow state for one flow. */
export interface StoredSubscription {
  subscriptionId: string;
  secret?: string;
  events: string[];
}

/**
 * Lifecycle handlers can't use flow-specific state, so they share
 * `crossFlowState`. The flow's stable ID keeps each flow's subscription
 * separate, and stays the same across versions and renames.
 */
export const subscriptionStateKey = (context: Pick<ActionContext, "flow">): string =>
  `${context.flow.stableId}-acme-webhook`;

const readSubscription = (context: Pick<ActionContext, "crossFlowState" | "flow">) =>
  context.crossFlowState?.[subscriptionStateKey(context)] as StoredSubscription | undefined;

/** Remove a subscription, treating "already gone" as success. */
const removeSubscription = async (
  acme: ReturnType<typeof createAcmeClient>,
  subscriptionId: string,
) => {
  try {
    await acme.deleteWebhook(subscriptionId);
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
};

/** Parse the delivery body. Prismatic may already have parsed it into `body.data`. */
const parseDelivery = (payload: TriggerPayload): WebhookDelivery => {
  const parsed = payload.body?.data;
  if (parsed && typeof parsed === "object" && !Buffer.isBuffer(parsed)) {
    return parsed as WebhookDelivery;
  }
  const text = Buffer.isBuffer(payload.rawBody?.data)
    ? payload.rawBody.data.toString("utf8")
    : util.types.toString(payload.rawBody?.data ?? parsed);
  try {
    return JSON.parse(text) as WebhookDelivery;
  } catch {
    throw new Error("Rejected Acme webhook: the request body is not valid JSON.");
  }
};

type Resource = "contact" | "issue";

/**
 * The event as a flow's steps see it, in `body.data` of the trigger's result.
 * The record is under `contact` or `issue`, so steps can reference fields such
 * as `body.data.issue.title`.
 */
export type AcmeEventData<R extends Resource> = {
  /** The Acme event, such as `issue.created` (or `ping` for a test delivery). */
  event: string;
  /** The part after the dot: `created`, `updated`, `deleted`, or `ping`. */
  action: string;
  deliveryId: string;
  occurredAt: string;
  tenantId: string;
  /** The record before an update; null for other events. */
  previous: (R extends "contact" ? Contact : Issue) | null;
} & { [K in R]: (R extends "contact" ? Contact : Issue) | null };

interface AcmeEventTriggerOptions<R extends Resource> {
  resource: R;
  label: string;
  description: string;
  /** Event choices for the Events input; all are selected by default. */
  events: readonly string[];
  example: R extends "contact" ? Contact : Issue;
}

export const acmeEventTrigger = <R extends Resource>({
  resource,
  label,
  description,
  events,
  example,
}: AcmeEventTriggerOptions<R>) => {
  const eventChoices = events.map((value) => ({
    label: value.split(".")[1].replace(/^./, (c) => c.toUpperCase()),
    value,
  }));

  const exampleData = {
    event: `${resource}.updated`,
    action: "updated",
    deliveryId: "dlv_7c4m2q9x5v1b8n3k6t0p",
    occurredAt: "2026-12-08T15:04:05.000Z",
    tenantId: "ten_4h8k2m6q9w3e7r1t5y0u",
    [resource]: example,
    previous: example,
  } as AcmeEventData<R>;

  return trigger({
    display: { label, description },
    inputs: {
      connection: connectionInput,
      events: input({
        label: "Events",
        type: "string",
        collection: "valuelist",
        required: true,
        model: eventChoices,
        default: [...events],
        comments: `The ${resource} events that start this flow.`,
        clean: (value): string[] => {
          // Prismatic passes a list. Also accept "a,b" text, as from a reference or a test harness.
          const items = Array.isArray(value) ? value : util.types.toString(value).split(",");
          const list = items.map((item) => util.types.toString(item).trim()).filter(Boolean);
          const unknown = list.filter((item) => !events.includes(item));
          if (unknown.length > 0) {
            throw new Error(`Unknown Acme event: ${unknown.join(", ")}. Use ${events.join(", ")}.`);
          }
          return list;
        },
      }),
    },
    // Acme only calls this flow's webhook URL. It doesn't wait for a custom response.
    scheduleSupport: "invalid",
    synchronousResponseSupport: "invalid",

    webhookLifecycleHandlers: {
      create: async (context, { connection, events: selected }) => {
        if (selected.length === 0) throw new Error("Choose at least one Acme event.");
        const acme = createAcmeClient(connection);
        const url = context.webhookUrls[context.flow.name];
        if (!url) {
          throw new Error(`Prismatic has no webhook URL for the flow "${context.flow.name}".`);
        }

        // Make create safe to run twice: replace this flow's earlier subscription, if any.
        const existing = readSubscription(context);
        if (existing?.subscriptionId) await removeSubscription(acme, existing.subscriptionId);

        const subscription = await acme.createWebhook({
          url,
          events: selected,
          description: `Prismatic: ${context.instance?.name ?? "instance"} / ${context.flow.name}`,
        });
        context.logger.info(`Subscribed ${url} to Acme events: ${selected.join(", ")}`);

        const stored: StoredSubscription = {
          subscriptionId: subscription.id,
          secret: subscription.secret,
          events: selected,
        };
        return { crossFlowState: { [subscriptionStateKey(context)]: stored } };
      },

      delete: async (context, { connection }) => {
        const existing = readSubscription(context);
        if (!existing?.subscriptionId) return;
        await removeSubscription(createAcmeClient(connection), existing.subscriptionId);
        // Returning null removes the key from cross-flow state.
        return { crossFlowState: { [subscriptionStateKey(context)]: null } };
      },
    },

    perform: async (context, payload) => {
      // Verify that Acme sent this request. Test runs with sample data have no real signature.
      const secret = readSubscription(context)?.secret;
      if (secret && !context.isSimulatedTestExecution) {
        verifySignature(payload, secret);
      } else if (!secret) {
        context.logger.warn(
          "No Acme webhook secret is stored for this flow, so the signature was not checked.",
        );
      }

      const delivery = parseDelivery(payload);
      const data = {
        event: delivery.event,
        action: delivery.event.split(".").pop() ?? delivery.event,
        deliveryId: delivery.id,
        occurredAt: delivery.occurredAt,
        tenantId: delivery.tenantId,
        [resource]: delivery.data ?? null,
        previous: delivery.previous ?? null,
      } as AcmeEventData<R>;

      return { payload: { ...payload, body: { data, contentType: "application/json" } } };
    },

    examplePayload: {
      payload: {
        headers: {
          "content-type": "application/json",
          "user-agent": "Acme-Webhooks/1.0",
          "x-acme-event": `${resource}.updated`,
          "x-acme-delivery": "dlv_7c4m2q9x5v1b8n3k6t0p",
          "x-acme-signature": "sha256=<hex>",
        },
        queryParameters: {},
        rawBody: { data: "<the JSON body Acme sent>", contentType: "application/json" },
        body: { data: exampleData, contentType: "application/json" },
        pathFragment: "",
        webhookUrls: { "Flow 1": "https://hooks.prismatic.io/trigger/EXAMPLE" },
        webhookApiKeys: {},
        invokeUrl: "https://hooks.prismatic.io/trigger/EXAMPLE",
        executionId: "SW5zdGFuY2VFeGVjdXRpb25SZXN1bHQ6EXAMPLE",
        customer: {
          id: "Q3VzdG9tZXI6EXAMPLE",
          name: "Wayne Logistics",
          externalId: exampleData.tenantId,
        },
        instance: { id: "SW5zdGFuY2U6EXAMPLE", name: "Acme Workflows" },
        user: { id: "", email: "", name: "", externalId: "" },
        integration: {
          id: "SW50ZWdyYXRpb246EXAMPLE",
          name: "My Workflow",
          versionSequenceId: "1",
          externalVersion: "",
        },
        flow: { id: "SW50ZWdyYXRpb25GbG93OkEXAMPLE", name: "Flow 1", stableId: "EXAMPLE" },
        startedAt: "2026-12-08T15:04:05.123Z",
        globalDebug: false,
      },
    },
  });
};
