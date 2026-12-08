import { flow } from "@prismatic-io/spectral";
import {
  appUrl,
  type Issue,
  subscribeFlow,
  unsubscribeFlow,
  verifyAcmeSignature,
  type WebhookEvent,
} from "./acme";
import { alertHeading, issueMessage } from "./alerts";
import { chatterApi, postMessage } from "./chatter";
import { DEFAULT_EVENTS } from "./configuration";

/**
 * Acme events this flow's webhook subscribes to. Webhook lifecycle handlers
 * don't receive the saved configuration, so the flow subscribes to every issue
 * event and posts only the ones the customer chose.
 */
const ISSUE_EVENTS = ["issue.created", "issue.updated", "issue.deleted"];

export const issueAlerts = flow({
  name: "Issue Alerts",
  stableKey: "issue-alerts",
  description: "Posts Acme issue events to the configured Chatter channel",
  /** On deploy, subscribe this flow's webhook URL to Acme's issue events; on delete, remove it. */
  webhookLifecycleHandlers: {
    create: async (context) => subscribeFlow(context, ISSUE_EVENTS, "Chatter Issue Alerts"),
    delete: async (context) => unsubscribeFlow(context),
  },
  onTrigger: async (context, payload) => {
    verifyAcmeSignature(context, payload);
    return { payload };
  },
  onExecution: async (context, params) => {
    const { configuration, connections } = context;
    if (!configuration?.channelId) {
      throw new Error("This instance has no saved channel.");
    }

    const event = params.onTrigger.results.body.data as WebhookEvent<Issue>;
    const heading = alertHeading(event, configuration.events ?? DEFAULT_EVENTS);
    if (!heading) {
      context.logger.info(`Skipped ${event.event}: not one of the instance's chosen events.`);
      return { data: { posted: false, event: event.event } };
    }

    const text = issueMessage(heading, event.data, appUrl(connections?.instance?.acme));
    const api = chatterApi(connections?.instance?.chatter);
    const message = await postMessage(api, configuration.channelId, text);
    context.logger.info(
      `Posted ${event.data.key} to #${configuration.channelName ?? configuration.channelId}`,
    );
    return { data: { posted: true, event: event.event, channel: message.channel, ts: message.ts } };
  },
});

/**
 * A tool for AI agents, such as Acme's assistant: Prismatic's MCP flow server
 * offers it to agents acting for this customer. The invocation schema tells
 * the agent what the tool does and what to send.
 */
export const postChatterMessage = flow({
  name: "Post Chatter Message",
  stableKey: "post-chatter-message",
  description: "Post a message to a Chatter channel in the customer's workspace",
  isAgentFlow: true,
  isSynchronous: true,
  schemas: {
    invoke: {
      title: "post-chatter-message",
      $comment:
        "Post a message to a Chatter channel in the customer's workspace. Without a channel, it posts to the channel chosen for Acme's issue alerts.",
      properties: {
        text: { type: "string", description: "The message to post" },
        channel: {
          type: "string",
          description: "Optional. A channel name, such as general, or a channel ID",
        },
      },
      required: ["text"],
    },
  },
  onExecution: async (context, params) => {
    const { text, channel } = (params.onTrigger.results.body.data ?? {}) as {
      text?: string;
      channel?: string;
    };
    if (!text) throw new Error("Send the message as `text`.");

    // Chatter accepts a channel ID or name.
    const target = channel?.replace(/^#/, "") || context.configuration?.channelId;
    if (!target) throw new Error("Name a channel: this instance has no default channel.");

    const api = chatterApi(context.connections?.instance?.chatter);
    const message = await postMessage(api, target, text);
    return { data: { channel: message.channel, ts: message.ts } };
  },
});

export default [issueAlerts, postChatterMessage];
