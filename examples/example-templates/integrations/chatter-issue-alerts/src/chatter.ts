import type { Connection } from "@prismatic-io/spectral";

/**
 * A small client for Chatter, the pretend team chat app that Acme's backend
 * hosts at `/mock/chat`. It calls Chatter's API with the OAuth access token of
 * the customer's Chatter connection, so the integration needs no component.
 */

export interface Channel {
  id: string;
  name: string;
  isPrivate: boolean;
}

export interface ChatterApi {
  /** Chatter's API, such as `https://acme.example/mock/chat/api`. */
  apiUrl: string;
  token: string;
}

/**
 * Chatter's API URL and access token, from the customer's OAuth connection.
 * Chatter has no fixed host: it runs wherever Acme's backend runs. So the API
 * URL comes from the connection's token URL, `<app>/oauth/token`, which points
 * at the same app.
 */
export function chatterApi(connection: Connection | undefined): ChatterApi {
  const token = connection?.token?.access_token;
  if (typeof token !== "string" || !token) {
    throw new Error("The Chatter connection has no access token. Connect Chatter again.");
  }
  const tokenUrl = String(connection?.fields?.tokenUrl ?? "");
  if (!tokenUrl.endsWith("/oauth/token")) {
    throw new Error(`The Chatter connection's token URL must end in /oauth/token: "${tokenUrl}"`);
  }
  return { apiUrl: `${tokenUrl.slice(0, -"/oauth/token".length)}/api`, token };
}

async function chatter<T>(api: ChatterApi, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${api.apiUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${api.token}`,
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });
  if (!response.ok) {
    throw new Error(`Chatter returned ${response.status}: ${await response.text()}`);
  }
  return (await response.json()) as T;
}

/** The channels the customer can choose from, sorted by name. */
export async function listChannels(api: ChatterApi): Promise<Channel[]> {
  const { data } = await chatter<{ data: Channel[] }>(api, "/channels");
  return data
    .map(({ id, name, isPrivate }) => ({ id, name, isPrivate: !!isPrivate }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Posts a message to a channel, by ID or name, and returns the posted message. */
export async function postMessage(api: ChatterApi, channel: string, text: string) {
  return chatter<{ id: string; channel: string; ts: string; text: string }>(api, "/messages", {
    method: "POST",
    body: JSON.stringify({ channel, text }),
  });
}
