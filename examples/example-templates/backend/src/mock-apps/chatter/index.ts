/**
 * Chatter: a pretend team chat app at /mock/chat, so the Chatter Issue
 * Alerts integration can post somewhere real without a Slack account.
 *
 * API (Bearer access token from Chatter's OAuth):
 *   GET  /mock/chat/api/me
 *   GET  /mock/chat/api/channels                → { data: Channel[] }
 *   GET  /mock/chat/api/channels/:id/messages   → { data: Message[] }, newest first
 *   POST /mock/chat/api/messages { channel, text, blocks? } → Message
 *
 * `channel` and `:id` accept a channel ID or name, with or without "#".
 */

import { z } from "zod";
import { type Database, now, type Row, randomString } from "../../db.ts";
import { notFound, readBody } from "../../http.ts";
import { html } from "../shared/html.ts";
import type { MockAppDefinition } from "../shared/routes.ts";
import type { Account } from "../shared/store.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS mock_chat_channels (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL REFERENCES mock_accounts(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  is_private  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  UNIQUE (account_id, name)
);

CREATE TABLE IF NOT EXISTS mock_chat_messages (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL REFERENCES mock_accounts(id) ON DELETE CASCADE,
  channel_id  TEXT NOT NULL REFERENCES mock_chat_channels(id) ON DELETE CASCADE,
  author      TEXT NOT NULL,
  text        TEXT NOT NULL,
  blocks      TEXT,
  ts          TEXT NOT NULL
);
`;

export interface Channel {
  id: string;
  name: string;
  isPrivate: boolean;
}

export interface Message {
  id: string;
  channel: string;
  ts: string;
  text: string;
  author: string;
  blocks?: unknown[];
}

const toChannel = (row: Row): Channel => ({
  id: row.id as string,
  name: row.name as string,
  isPrivate: row.is_private === 1,
});

const toMessage = (row: Row): Message => ({
  id: row.id as string,
  channel: row.channel_id as string,
  ts: row.ts as string,
  text: row.text as string,
  author: row.author as string,
  ...(row.blocks ? { blocks: JSON.parse(row.blocks as string) } : {}),
});

function listChannels(db: Database, accountId: string): Channel[] {
  const rows = db
    .prepare(
      "SELECT * FROM mock_chat_channels WHERE account_id = ? ORDER BY name",
    )
    .all(accountId) as Row[];
  return rows.map(toChannel);
}

/** Finds a channel by ID or name ("support" or "#support"). */
function findChannel(
  db: Database,
  accountId: string,
  idOrName: string,
): Channel | undefined {
  const name = idOrName.replace(/^#/, "").toLowerCase();
  const row = db
    .prepare(
      "SELECT * FROM mock_chat_channels WHERE account_id = ? AND (id = ? OR name = ?)",
    )
    .get(accountId, idOrName, name) as Row | undefined;
  return row && toChannel(row);
}

function listMessages(
  db: Database,
  accountId: string,
  channelId: string,
  limit = 50,
): Message[] {
  const rows = db
    .prepare(
      "SELECT * FROM mock_chat_messages WHERE account_id = ? AND channel_id = ? ORDER BY ts DESC, rowid DESC LIMIT ?",
    )
    .all(accountId, channelId, limit) as Row[];
  return rows.map(toMessage);
}

function postMessage(
  db: Database,
  accountId: string,
  channelId: string,
  input: { text: string; author: string; blocks?: unknown[]; ts?: string },
): Message {
  const message: Message = {
    id: `msg_${randomString(20)}`,
    channel: channelId,
    ts: input.ts ?? now(),
    text: input.text,
    author: input.author,
    ...(input.blocks ? { blocks: input.blocks } : {}),
  };
  db.prepare(
    "INSERT INTO mock_chat_messages (id, account_id, channel_id, author, text, blocks, ts) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(
    message.id,
    accountId,
    channelId,
    message.author,
    message.text,
    input.blocks ? JSON.stringify(input.blocks) : null,
    message.ts,
  );
  return message;
}

const SEED_CHANNELS = ["general", "support", "engineering", "customer-success"];

const SEED_MESSAGES: [channel: string, author: string, text: string][] = [
  [
    "general",
    "Priya Shah",
    "Welcome to Chatter! This is where the whole team hangs out.",
  ],
  ["general", "Marcus Lee", "Reminder: all-hands is Thursday at 10."],
  [
    "support",
    "Dana Kim",
    "Heads up, a few customers are asking about invoice exports.",
  ],
  ["support", "Marcus Lee", "I'll take the SSO login ticket."],
  [
    "engineering",
    "Ravi Patel",
    "Deploy is done. Release notes are in the wiki.",
  ],
  ["customer-success", "Elena Rossi", "Renewal call with Bluebird went well."],
];

function seed(db: Database, account: Account) {
  const ids = new Map<string, string>();
  for (const name of SEED_CHANNELS) {
    const id = `ch_${randomString(20)}`;
    ids.set(name, id);
    db.prepare(
      "INSERT INTO mock_chat_channels (id, account_id, name, is_private, created_at) VALUES (?, ?, ?, 0, ?)",
    ).run(id, account.id, name, now());
  }
  SEED_MESSAGES.forEach(([channel, author, text], index) => {
    const ts = new Date(
      Date.now() - (SEED_MESSAGES.length - index) * 3_600_000,
    ).toISOString();
    postMessage(db, account.id, ids.get(channel) as string, {
      text,
      author,
      ts,
    });
  });
}

/** Turns Slack-like blocks into lines of text for the viewer. */
function blockLines(blocks: unknown[] | undefined): string[] {
  return (blocks ?? []).flatMap((block) => {
    const b = block as {
      text?: string | { text?: string };
      fields?: { text?: string }[];
    };
    const text = typeof b.text === "string" ? b.text : b.text?.text;
    return [text, ...(b.fields ?? []).map((f) => f.text)].filter(
      (t): t is string => Boolean(t),
    );
  });
}

const postMessageSchema = z.object({
  channel: z
    .string({ error: "channel is required." })
    .trim()
    .min(1, "channel is required."),
  text: z
    .string({ error: "text is required." })
    .min(1, "text is required.")
    .max(40_000),
  blocks: z.array(z.unknown()).optional(),
});

export const chatter: MockAppDefinition = {
  slug: "chat",
  brand: { name: "Chatter", color: "#4f46e5", logo: "C", tagline: "Team chat" },
  scopes: {
    "channels:read": "See the channels in your workspace",
    "chat:write": "Post messages as the Acme app",
  },
  defaultScopes: ["channels:read", "chat:write"],
  schema: SCHEMA,
  seed,
  refreshSeconds: 5,

  viewer(db, account, c) {
    const channels = listChannels(db, account.id);
    const selected =
      channels.find((ch) => ch.id === c.req.query("channel")) ??
      channels.find((ch) => ch.name === "general") ??
      channels[0];
    const messages = selected
      ? listMessages(db, account.id, selected.id, 100).reverse()
      : [];
    return html`<div class="layout">
      <nav class="card sidebar">
        <div class="muted">Channels</div>
        ${channels.map(
          (ch) =>
            html`<a href="/mock/chat?channel=${ch.id}" class="${ch.id === selected?.id ? "active" : ""}"># ${ch.name}</a>`,
        )}
      </nav>
      <section class="card">
        <h1># ${selected?.name ?? ""}</h1>
        <p class="muted">Refreshes every 5 seconds.</p>
        ${messages.length === 0 ? html`<p class="muted">No messages yet.</p>` : ""}
        ${messages.map(
          (m) => html`<div class="message">
            <span class="author">${m.author}</span>
            ${m.author === "Acme" ? html`<span class="pill brand">APP</span>` : ""}
            <span class="muted">${new Date(m.ts).toLocaleString("en-US")}</span>
            <div style="white-space: pre-line">${m.text}</div>
            ${blockLines(m.blocks).map((line) => html`<div class="muted">${line}</div>`)}
          </div>`,
        )}
      </section>
    </div>`;
  },

  api(router, db) {
    router.get("/channels", (c) =>
      c.json({ data: listChannels(db, c.var.account.id) }),
    );

    router.get("/channels/:id/messages", (c) => {
      const channel = findChannel(db, c.var.account.id, c.req.param("id"));
      if (!channel) throw notFound("Channel");
      const limit = Math.min(
        Math.max(Number(c.req.query("limit")) || 50, 1),
        200,
      );
      return c.json({
        data: listMessages(db, c.var.account.id, channel.id, limit),
      });
    });

    router.post("/messages", async (c) => {
      const input = await readBody(c, postMessageSchema);
      const channel = findChannel(db, c.var.account.id, input.channel);
      if (!channel) throw notFound(`Channel ${input.channel}`);
      const message = postMessage(db, c.var.account.id, channel.id, {
        text: input.text,
        blocks: input.blocks,
        author: "Acme",
      });
      return c.json(message, 201);
    });
  },
};
