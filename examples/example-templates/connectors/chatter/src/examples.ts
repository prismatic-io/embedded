import type { Channel, Message } from "./types";

export const exampleChannels: Channel[] = [
  { id: "ch_general", name: "general", isPrivate: false },
  { id: "ch_support", name: "support", isPrivate: false },
];

export const exampleMessage: Message = {
  id: "msg_7c4m2q9x5v1b8n3k6t0p",
  channel: "ch_support",
  ts: "2026-12-08T15:04:05.000Z",
  text: "New urgent issue ACME-12: Checkout page times out",
};
