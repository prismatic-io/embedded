/**
 * A small typed client for Chatter's API. It sends the connection's OAuth
 * access token as a bearer token. Chatter's API lives on the same host as its
 * token URL: https://<host>/mock/chat/oauth/token -> https://<host>/mock/chat/api.
 */

import { type Connection, util } from "@prismatic-io/spectral";
import { createClient, type HttpClient } from "@prismatic-io/spectral/http";
import type { Channel, Message } from "./types";

/** The API base URL, derived from the connection's token URL. */
export const chatterApiUrl = (connection: Connection): string => {
  const tokenUrl = util.types.toString(connection.fields.tokenUrl).trim();
  const base = tokenUrl.replace(/\/oauth\/token\/?(\?.*)?$/, "");
  if (base === tokenUrl) {
    throw new Error(
      `Chatter's token URL should end in /oauth/token, such as https://<host>/mock/chat/oauth/token. Received "${tokenUrl}".`,
    );
  }
  return `${base}/api`;
};

const errorMessage = (error: any): unknown => {
  if (!error?.isAxiosError) return error;
  const status = error.response?.status;
  if (!status) return new Error(`Could not reach Chatter: ${error.message}`);
  const body = error.response.data?.error;
  const detail =
    typeof body === "string"
      ? body
      : (body?.message ?? error.response.data?.message ?? error.message);
  const hint = status === 401 ? " Reconnect Chatter to refresh access." : "";
  return Object.assign(new Error(`Chatter API error ${status}: ${detail}.${hint}`), { status });
};

export const createChatterClient = (connection: Connection) => {
  const accessToken = util.types.toString(connection.token?.access_token);
  const http: HttpClient = createClient({
    baseUrl: chatterApiUrl(connection),
    responseType: "json",
    headers: { Accept: "application/json", Authorization: `Bearer ${accessToken}` },
  });
  http.interceptors.response.use(undefined, (error) => Promise.reject(errorMessage(error)));

  return {
    http,
    listChannels: async () => (await http.get<{ data: Channel[] }>("/channels")).data.data,
    /** Post to a channel by ID or name. */
    postMessage: async (body: { channel: string; text: string; blocks?: unknown }) =>
      (await http.post<Message>("/messages", body)).data,
  };
};
