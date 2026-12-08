/**
 * A small typed client for the Acme REST API, shared by actions, data sources,
 * and triggers.
 *
 * Every request sends `Authorization: Bearer <API key>` from the connection.
 * The key is the customer's own Acme API key (`acme_tk_...`), which tells Acme
 * which account to act on.
 */

import { type Connection, util } from "@prismatic-io/spectral";
import { createClient, type HttpClient } from "@prismatic-io/spectral/http";
import type {
  Contact,
  ContactInput,
  Issue,
  IssueInput,
  IssueListParams,
  ListParams,
  ListResponse,
  WebhookSubscription,
} from "./types";

/** Headers for every Acme request: JSON, and bearer auth with the connection's API key. */
export const acmeHeaders = (connection: Connection): Record<string, string> => ({
  Accept: "application/json",
  Authorization: `Bearer ${util.types.toString(connection.fields.apiKey).trim()}`,
});

/** The connection's API base URL without a trailing slash, such as `https://acme.example.com/api`. */
export const acmeBaseUrl = (connection: Connection): string =>
  util.types.toString(connection.fields.baseUrl).trim().replace(/\/+$/, "");

/** An error response from Acme, `{ error: { code, message, fields? } }`, with its HTTP status. */
export class AcmeApiError extends Error {
  constructor(
    readonly status: number | undefined,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = "AcmeApiError";
  }
}

interface AxiosLikeError {
  isAxiosError: true;
  message: string;
  config?: { baseURL?: string };
  response?: { status: number; data?: any };
}

const isAxiosError = (error: unknown): error is AxiosLikeError =>
  typeof error === "object" && error !== null && "isAxiosError" in error;

const toAcmeApiError = (error: unknown): unknown => {
  if (!isAxiosError(error)) return error;
  const status = error.response?.status;
  const body = error.response?.data?.error;
  if (!status) {
    return new AcmeApiError(
      undefined,
      "network_error",
      `Could not reach the Acme API at ${error.config?.baseURL ?? "the connection's base URL"}: ${error.message}`,
    );
  }
  const code = typeof body?.code === "string" ? body.code : "http_error";
  const fields = body?.fields as Record<string, string> | undefined;
  const details = fields
    ? ` (${Object.entries(fields)
        .map(([field, problem]) => `${field}: ${problem}`)
        .join("; ")})`
    : "";
  const message = typeof body?.message === "string" ? body.message : error.message;
  return new AcmeApiError(
    status,
    code,
    `Acme API error ${status} ${code}: ${message}${details}`,
    fields,
  );
};

/** True when Acme answered 404, such as deleting a webhook that is already gone. */
export const isNotFound = (error: unknown): boolean =>
  error instanceof AcmeApiError && error.status === 404;

const enc = encodeURIComponent;

/** Build an Acme client from an Acme connection. */
export const createAcmeClient = (connection: Connection) => {
  const http: HttpClient = createClient({
    baseUrl: acmeBaseUrl(connection),
    headers: acmeHeaders(connection),
    responseType: "json",
  });
  http.interceptors.response.use(undefined, (error) => Promise.reject(toAcmeApiError(error)));

  return {
    /** The underlying HTTP client (axios), for requests the helpers below don't cover. */
    http,

    listContacts: async (params: ListParams = {}) =>
      (await http.get<ListResponse<Contact>>("/contacts", { params })).data,
    getContact: async (id: string) => (await http.get<Contact>(`/contacts/${enc(id)}`)).data,
    createContact: async (input: ContactInput) =>
      (await http.post<Contact>("/contacts", input)).data,
    updateContact: async (id: string, input: ContactInput) =>
      (await http.patch<Contact>(`/contacts/${enc(id)}`, input)).data,
    deleteContact: async (id: string) => {
      await http.delete(`/contacts/${enc(id)}`);
    },

    listIssues: async (params: IssueListParams = {}) =>
      (await http.get<ListResponse<Issue>>("/issues", { params })).data,
    /** Get an issue by its `iss_...` ID or its `ACME-12` key. */
    getIssue: async (idOrKey: string) => (await http.get<Issue>(`/issues/${enc(idOrKey)}`)).data,
    createIssue: async (input: IssueInput) => (await http.post<Issue>("/issues", input)).data,
    updateIssue: async (idOrKey: string, input: IssueInput) =>
      (await http.patch<Issue>(`/issues/${enc(idOrKey)}`, input)).data,
    deleteIssue: async (idOrKey: string) => {
      await http.delete(`/issues/${enc(idOrKey)}`);
    },

    /** Subscribe a URL to events. The response includes the signing `secret`. */
    createWebhook: async (body: { url: string; events: string[]; description?: string }) =>
      (await http.post<WebhookSubscription>("/webhooks", body)).data,
    deleteWebhook: async (id: string) => {
      await http.delete(`/webhooks/${enc(id)}`);
    },
  };
};

export type AcmeClient = ReturnType<typeof createAcmeClient>;
