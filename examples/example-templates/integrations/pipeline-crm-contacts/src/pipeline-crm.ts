import type { Connection } from "@prismatic-io/spectral";
import type { Contact } from "./acme";

/**
 * A small client for Pipeline CRM, the pretend sales CRM that Acme's backend
 * hosts at `/mock/crm`. It calls Pipeline CRM's API with the OAuth access token
 * of the customer's Pipeline CRM connection, so the integration needs no
 * component.
 */

export interface PipelineContact {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  company: string | null;
  jobTitle: string | null;
  lifecycleStage?: string | null;
  source?: string | null;
}

export interface PipelineCrmApi {
  /** Pipeline CRM's API, such as `https://acme.example/mock/crm/api`. */
  apiUrl: string;
  token: string;
}

/**
 * Pipeline CRM's API URL and access token, from the customer's OAuth
 * connection. Pipeline CRM has no fixed host: it runs wherever Acme's backend
 * runs. So the API URL comes from the connection's token URL,
 * `<app>/oauth/token`, which points at the same app.
 */
export function pipelineCrmApi(connection: Connection | undefined): PipelineCrmApi {
  const token = connection?.token?.access_token;
  if (typeof token !== "string" || !token) {
    throw new Error("The Pipeline CRM connection has no access token. Connect Pipeline CRM again.");
  }
  const tokenUrl = String(connection?.fields?.tokenUrl ?? "");
  if (!tokenUrl.endsWith("/oauth/token")) {
    throw new Error(
      `The Pipeline CRM connection's token URL must end in /oauth/token: "${tokenUrl}"`,
    );
  }
  return { apiUrl: `${tokenUrl.slice(0, -"/oauth/token".length)}/api`, token };
}

async function pipelineCrm<T>(api: PipelineCrmApi, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${api.apiUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${api.token}`,
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });
  if (!response.ok) {
    throw new Error(`Pipeline CRM returned ${response.status}: ${await response.text()}`);
  }
  return (await response.json()) as T;
}

/** Pipeline CRM's fields for an Acme contact. Empty fields are left out. */
export function toPipelineContact(contact: Partial<Contact>): Partial<PipelineContact> {
  const fields: Record<string, string | null | undefined> = {
    email: contact.email,
    firstName: contact.firstName,
    lastName: contact.lastName,
    phone: contact.phone,
    company: contact.company,
    jobTitle: contact.title,
  };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => !!value));
}

/** Searches contacts by name, email, or company. */
export async function searchContacts(
  api: PipelineCrmApi,
  filter: { query?: string; email?: string },
): Promise<PipelineContact[]> {
  const params = new URLSearchParams(
    Object.entries(filter).filter((entry): entry is [string, string] => !!entry[1]),
  );
  const { data } = await pipelineCrm<{ data: PipelineContact[] }>(api, `/contacts?${params}`);
  return data;
}

/**
 * Creates or updates the Pipeline CRM contact with an Acme contact's email.
 * Returns the contact and whether it was created.
 */
export async function upsertContact(
  api: PipelineCrmApi,
  contact: Partial<Contact> & { email: string },
): Promise<{ contact: PipelineContact; created: boolean }> {
  const fields = toPipelineContact(contact);
  const [existing] = await searchContacts(api, { email: contact.email });
  if (existing) {
    const updated = await pipelineCrm<PipelineContact>(api, `/contacts/${existing.id}`, {
      method: "PATCH",
      body: JSON.stringify(fields),
    });
    return { contact: updated, created: false };
  }
  const created = await pipelineCrm<PipelineContact>(api, "/contacts", {
    method: "POST",
    body: JSON.stringify(fields),
  });
  return { contact: created, created: true };
}
