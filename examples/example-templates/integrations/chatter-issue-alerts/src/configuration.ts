import {
  configuration,
  customerActivatedConnection,
  organizationActivatedConnection,
  serverFunction,
} from "@prismatic-io/spectral";
import { z } from "zod";
import { chatterApi, listChannels } from "./chatter";

/**
 * The issue events a customer can announce. `issue.status_changed` is an
 * `issue.updated` event whose status changed; `issue.updated` is any update.
 */
export const ALERT_EVENTS = [
  "issue.created",
  "issue.status_changed",
  "issue.updated",
  "issue.deleted",
] as const;

export type AlertEvent = (typeof ALERT_EVENTS)[number];

export const ALERT_EVENT_LABELS: Record<AlertEvent, string> = {
  "issue.created": "Issue created",
  "issue.status_changed": "Status changed",
  "issue.updated": "Any update",
  "issue.deleted": "Issue deleted",
};

export const DEFAULT_EVENTS: AlertEvent[] = ["issue.created", "issue.status_changed"];

/**
 * The shape of the values an instance saves. The channel has no sensible
 * default, so after the customer connects Chatter, Acme asks them to choose one.
 */
export const configurationSchema = z.object({
  /** The ID of the channel to post to, such as `C0123456789`. */
  channelId: z.string().min(1).meta({ title: "Channel" }),
  /** The channel's name when it was chosen, for display only. */
  channelName: z.string().optional().meta({ title: "Channel name" }),
  /** The issue events to post about. */
  events: z
    .array(z.enum(ALERT_EVENTS))
    .min(1)
    .meta({ title: "Events", description: "The issue events to post to the channel" }),
});

export type Configuration = z.infer<typeof configurationSchema>;

/**
 * Names this shape of the configuration. Change it when the schema changes in a
 * way saved values can't satisfy, so `init` can tell which shape a saved value is in.
 */
export const CONFIGURATION_VERSION = "chatter-issue-alerts-v1";

/**
 * The customer's Chatter workspace: a customer-activated OAuth 2.0 connection
 * that your organization defines once and each customer authorizes. The stable
 * key must match that connection's stable key in Prismatic.
 */
export const chatterConnection = customerActivatedConnection({ stableKey: "chatter-oauth" });

/**
 * The customer's Acme account: an org-activated customer connection. Acme's
 * backend sets each customer's values (the API's base URL and the customer's
 * own API key), so customers never see or choose it.
 */
export const acmeConnection = organizationActivatedConnection({ stableKey: "acme-api" });

/** The channels a customer can choose from, read from their Chatter workspace. */
export const listChannelsFunction = serverFunction({
  label: "List channels",
  description: "The channels in the customer's Chatter workspace",
  inputSchema: z.object({}),
  outputSchema: z.array(z.object({ id: z.string(), name: z.string(), isPrivate: z.boolean() })),
  connections: ["instance.chatter"],
  perform: async ({ connections }) => listChannels(chatterApi(connections.instance.chatter)),
});

export const integrationConfiguration = configuration({
  instance: {
    schema: configurationSchema,
    version: CONFIGURATION_VERSION,
    connections: { chatter: chatterConnection, acme: acmeConnection },
  },
  serverFunctions: {
    listChannels: listChannelsFunction,
  },
  init: {
    /**
     * Returns the saved configuration when there is one. Otherwise it suggests
     * the default events and leaves the required channel empty, with a reason,
     * so Acme asks the customer to choose a channel before it saves.
     */
    perform: async (context) => {
      if (context.configurationVersion === CONFIGURATION_VERSION) {
        // A new instance arrives here too, with an empty `{}` configuration.
        const saved = configurationSchema.safeParse(context.configuration);
        if (saved.success) return { configuration: saved.data, unresolvedReasons: [] };
      }
      return {
        configuration: { channelId: "", events: DEFAULT_EVENTS },
        unresolvedReasons: ["Choose the Chatter channel Acme posts issue alerts to."],
      };
    },
  },
});

/**
 * Types `context.configuration` and `context.connections` in flow contexts
 * from the configuration above.
 */
declare module "@prismatic-io/spectral" {
  interface IntegrationDefinitionConfiguration extends TIntegrationConfiguration {}
}

type TIntegrationConfiguration = typeof integrationConfiguration;
