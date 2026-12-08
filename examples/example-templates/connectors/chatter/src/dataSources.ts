/** Picklists. `postMessage`'s Channel input uses `selectChannel` for a dropdown. */

import { dataSource, type Element } from "@prismatic-io/spectral";
import { createChatterClient } from "./client";
import { connectionInput } from "./inputs";

export const selectChannel = dataSource({
  display: {
    label: "Select Channel",
    description: "Choose a channel in the connected Chatter workspace.",
  },
  dataSourceType: "picklist",
  inputs: { connection: connectionInput },
  perform: async (_context, { connection }) => {
    const channels = await createChatterClient(connection).listChannels();
    const result: Element[] = channels.map((channel) => ({
      key: channel.id,
      label: `#${channel.name.replace(/^#/, "")}${channel.isPrivate ? " (private)" : ""}`,
    }));
    return { result };
  },
  examplePayload: {
    result: [
      { key: "ch_general", label: "#general" },
      { key: "ch_support", label: "#support" },
    ],
  },
});

export default { selectChannel };
