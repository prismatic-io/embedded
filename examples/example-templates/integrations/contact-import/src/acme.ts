import type { Connection } from "@prismatic-io/spectral";
import type { CrmRecord } from "./legacy-crm";

/**
 * The fields of a contact in Acme, the app this integration imports into.
 * Each one is mapped from a field of the customer's chosen Legacy CRM record type.
 */
export const ACME_CONTACT_FIELDS = [
  { key: "email", label: "Email", required: true },
  { key: "firstName", label: "First name", required: false },
  { key: "lastName", label: "Last name", required: true },
  { key: "phone", label: "Phone", required: false },
  { key: "company", label: "Company", required: false },
  { key: "title", label: "Job title", required: false },
  { key: "status", label: "Status", required: false },
] as const;

export type AcmeContactField = (typeof ACME_CONTACT_FIELDS)[number]["key"];

export type ContactStatus = "lead" | "customer" | "churned";

/** A contact to create in Acme. Unmapped and empty fields are left out. */
export type AcmeContactInput = Partial<Record<AcmeContactField, string>>;

/** For each Acme contact field, the Legacy CRM field it's read from. */
export type FieldMapping = Partial<Record<AcmeContactField, string>>;

/**
 * Acme's contact status for a CRM status, such as "Converted" or "Former
 * Customer". Anything Acme doesn't recognize becomes a lead.
 */
export function toAcmeStatus(value: string): ContactStatus {
  const status = value.toLowerCase();
  if (/former|churn|lost|disqualified|inactive/.test(status)) return "churned";
  if (/customer|converted|won|active/.test(status)) return "customer";
  return "lead";
}

/**
 * Builds an Acme contact from a Legacy CRM record. The flow and the
 * `getSampleRecord` server function both use this, so the preview a customer
 * sees while configuring is exactly what the flow sends.
 */
export function toAcmeContact(record: CrmRecord, mapping: FieldMapping): AcmeContactInput {
  const contact: AcmeContactInput = {};
  for (const { key } of ACME_CONTACT_FIELDS) {
    const crmField = mapping[key];
    const value = crmField ? record[crmField] : undefined;
    if (value !== undefined && value !== null && value !== "") {
      contact[key] = key === "status" ? toAcmeStatus(String(value)) : String(value);
    }
  }
  return contact;
}

/**
 * A small client for the Acme API. It authenticates with the `acme-api`
 * connection: an org-activated customer connection whose values (the API's
 * base URL and the customer's own Acme API key) Acme's backend sets for each
 * customer, so customers never enter a key.
 */
export interface AcmeClient {
  request<T>(method: string, path: string, body?: unknown): Promise<T>;
}

export function acmeClient(connection: Connection | undefined): AcmeClient {
  const baseUrl = String(connection?.fields?.baseUrl ?? "").replace(/\/+$/, "");
  const apiKey = String(connection?.fields?.apiKey ?? "");
  if (!baseUrl || !apiKey) {
    throw new Error("The Acme API connection (acme-api) needs a base URL and an API key.");
  }

  return {
    async request<T>(method: string, path: string, body?: unknown): Promise<T> {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Acme API ${method} ${path} returned ${response.status}: ${text}`);
      }
      return (response.status === 204 ? undefined : await response.json()) as T;
    },
  };
}

/** The emails of every contact already in Acme, lowercased, read a page at a time. */
export async function listContactEmails(client: AcmeClient): Promise<Set<string>> {
  const emails = new Set<string>();
  const limit = 200;
  for (let offset = 0; ; offset += limit) {
    const page = await client.request<{ data: { email: string }[]; total: number }>(
      "GET",
      `/contacts?limit=${limit}&offset=${offset}`,
    );
    for (const { email } of page.data) emails.add(email.toLowerCase());
    if (page.data.length < limit || offset + limit >= page.total) return emails;
  }
}

/** Creates a contact in Acme. */
export async function createContact(client: AcmeClient, contact: AcmeContactInput) {
  return client.request<{ id: string; email: string }>("POST", "/contacts", contact);
}
