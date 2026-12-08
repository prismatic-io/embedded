/**
 * A small typed client for Pipeline CRM's API. It sends the connection's OAuth
 * access token as a bearer token. The API lives on the same host as the token
 * URL: https://<host>/mock/crm/oauth/token -> https://<host>/mock/crm/api.
 */

import { type Connection, util } from "@prismatic-io/spectral";
import { createClient, type HttpClient } from "@prismatic-io/spectral/http";
import type { CrmContact, CrmContactInput } from "./types";

/** The API base URL, derived from the connection's token URL. */
export const crmApiUrl = (connection: Connection): string => {
  const tokenUrl = util.types.toString(connection.fields.tokenUrl).trim();
  const base = tokenUrl.replace(/\/oauth\/token\/?(\?.*)?$/, "");
  if (base === tokenUrl) {
    throw new Error(
      `Pipeline CRM's token URL should end in /oauth/token, such as https://<host>/mock/crm/oauth/token. Received "${tokenUrl}".`,
    );
  }
  return `${base}/api`;
};

const toError = (error: any): unknown => {
  if (!error?.isAxiosError) return error;
  const status = error.response?.status;
  if (!status) return new Error(`Could not reach Pipeline CRM: ${error.message}`);
  const body = error.response.data?.error;
  const detail =
    typeof body === "string"
      ? body
      : (body?.message ?? error.response.data?.message ?? error.message);
  const hint = status === 401 ? " Reconnect Pipeline CRM to refresh access." : "";
  return Object.assign(new Error(`Pipeline CRM API error ${status}: ${detail}.${hint}`), {
    status,
  });
};

/** Lists may come back as `{ data: [...] }` or a bare array. */
const unwrapList = <T>(body: { data: T[] } | T[]): T[] => (Array.isArray(body) ? body : body.data);

const enc = encodeURIComponent;

export const createCrmClient = (connection: Connection) => {
  const accessToken = util.types.toString(connection.token?.access_token);
  const http: HttpClient = createClient({
    baseUrl: crmApiUrl(connection),
    responseType: "json",
    headers: { Accept: "application/json", Authorization: `Bearer ${accessToken}` },
  });
  http.interceptors.response.use(undefined, (error) => Promise.reject(toError(error)));

  const searchContacts = async (params: { query?: string; email?: string }) =>
    unwrapList(
      (await http.get<{ data: CrmContact[] } | CrmContact[]>("/contacts", { params })).data,
    );

  const createContact = async (input: CrmContactInput) =>
    (await http.post<CrmContact>("/contacts", input)).data;

  const updateContact = async (id: string, input: CrmContactInput) =>
    (await http.patch<CrmContact>(`/contacts/${enc(id)}`, input)).data;

  return {
    http,
    searchContacts,
    getContact: async (id: string) => (await http.get<CrmContact>(`/contacts/${enc(id)}`)).data,
    createContact,
    updateContact,
    /** Update the contact with this email address, or create one if there is none. */
    upsertContactByEmail: async (input: CrmContactInput & { email: string }) => {
      const email = input.email.trim().toLowerCase();
      const existing = (await searchContacts({ email })).find(
        (contact) => contact.email.toLowerCase() === email,
      );
      // Leave the stored email as it is; it already matches.
      const { email: _email, ...changes } = input;
      return existing
        ? { result: "updated" as const, contact: await updateContact(existing.id, changes) }
        : { result: "created" as const, contact: await createContact(input) };
    },
  };
};
