/** Chatter actions. */

import { action, input, util } from "@prismatic-io/spectral";
import { createChatterClient } from "./client";
import { exampleChannels, exampleMessage } from "./examples";
import { connectionInput } from "./inputs";

export const listChannels = action({
  display: {
    label: "List Channels",
    description: "List the channels in the connected Chatter workspace.",
  },
  inputs: { connection: connectionInput },
  perform: async (_context, { connection }) => ({
    data: await createChatterClient(connection).listChannels(),
  }),
  examplePayload: { data: exampleChannels },
});

export const postMessage = action({
  display: {
    label: "Post Message",
    description: "Post a message to a Chatter channel.",
  },
  inputs: {
    connection: connectionInput,
    channel: input({
      label: "Channel",
      type: "string",
      required: true,
      dataSource: "selectChannel",
      example: "support",
      comments:
        "The channel to post in. Pick one, or enter a channel ID or name (such as support).",
      clean: (value) => util.types.toString(value).trim().replace(/^#/, ""),
    }),
    text: input({
      label: "Message",
      type: "text",
      required: true,
      example: "New urgent issue ACME-12: Checkout page times out",
      comments: "The message text.",
      clean: (value) => util.types.toString(value),
    }),
    blocks: input({
      label: "Blocks",
      type: "code",
      language: "json",
      required: false,
      comments: "Optional rich-layout blocks, as a JSON array. Leave blank to post plain text.",
      clean: (value) => {
        const text = util.types.toString(value).trim();
        if (!text) return undefined;
        const parsed = typeof value === "string" ? JSON.parse(text) : value;
        if (!Array.isArray(parsed)) throw new Error("Blocks must be a JSON array.");
        return parsed;
      },
    }),
  },
  perform: async (_context, { connection, channel, text, blocks }) => {
    if (!text.trim()) throw new Error("Enter a message to post.");
    const message = await createChatterClient(connection).postMessage({
      channel,
      text,
      ...(blocks ? { blocks } : {}),
    });
    return { data: message };
  },
  examplePayload: { data: exampleMessage },
});

export default { listChannels, postMessage };
