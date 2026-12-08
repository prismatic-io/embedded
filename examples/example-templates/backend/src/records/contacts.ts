/**
 * Contacts: storage, validation, and webhook events.
 *
 * Every function takes a `TenantScope`, so a query can only ever see the
 * signed-in tenant's records.
 */

import { z } from "zod";
import { newId, now, type Row } from "../db.ts";
import {
  ApiError,
  type ListQuery,
  type ListResult,
  likePattern,
  notFound,
} from "../http.ts";
import type { TenantScope } from "./scope.ts";

export const CONTACT_STATUSES = ["lead", "customer", "churned"] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

export interface Contact {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  company: string | null;
  title: string | null;
  status: ContactStatus;
  createdAt: string;
  updatedAt: string;
}

/** Optional text: an empty string is stored as null. */
const optionalText = z
  .union([z.string().trim().max(200), z.null()])
  .transform((value) => value || null);

/** The fields a client may send. Unknown fields (like `id`) are ignored. */
const contactFields = {
  firstName: z.string().trim().max(100),
  lastName: z
    .string({ error: "Last name is required." })
    .trim()
    .min(1, "Last name is required.")
    .max(100),
  email: z
    .string({ error: "Email is required." })
    .trim()
    .pipe(z.email("Enter a valid email address.")),
  phone: optionalText,
  company: optionalText,
  title: optionalText,
  status: z.enum(CONTACT_STATUSES, {
    error: `Status must be one of: ${CONTACT_STATUSES.join(", ")}.`,
  }),
};

export const createContactSchema = z.object({
  ...contactFields,
  firstName: contactFields.firstName.default(""),
  phone: contactFields.phone.default(null),
  company: contactFields.company.default(null),
  title: contactFields.title.default(null),
  status: contactFields.status.default("lead"),
});

export const updateContactSchema = z.object(contactFields).partial();

export type CreateContactInput = z.input<typeof createContactSchema>;
export type UpdateContactInput = z.infer<typeof updateContactSchema>;

const toContact = (row: Row): Contact => ({
  id: row.id as string,
  firstName: row.first_name as string,
  lastName: row.last_name as string,
  email: row.email as string,
  phone: row.phone as string | null,
  company: row.company as string | null,
  title: row.title as string | null,
  status: row.status as ContactStatus,
  createdAt: row.created_at as string,
  updatedAt: row.updated_at as string,
});

export function listContacts(
  { db, tenantId }: TenantScope,
  { search, limit, offset }: ListQuery,
  filters: { status?: ContactStatus } = {},
): ListResult<Contact> {
  let where = "tenant_id = ?";
  const params: string[] = [tenantId];
  if (filters.status) {
    where += " AND status = ?";
    params.push(filters.status);
  }
  if (search) {
    where += ` AND (first_name || ' ' || last_name LIKE ? ESCAPE '\\'
               OR email LIKE ? ESCAPE '\\' OR company LIKE ? ESCAPE '\\')`;
    const pattern = likePattern(search);
    params.push(pattern, pattern, pattern);
  }

  const { total } = db
    .prepare(`SELECT COUNT(*) AS total FROM contacts WHERE ${where}`)
    .get(...params) as { total: number };
  const rows = db
    .prepare(
      `SELECT * FROM contacts WHERE ${where}
       ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as Row[];

  return { data: rows.map(toContact), total, limit, offset };
}

export function findContact(
  { db, tenantId }: TenantScope,
  id: string,
): Contact | undefined {
  const row = db
    .prepare("SELECT * FROM contacts WHERE tenant_id = ? AND id = ?")
    .get(tenantId, id) as Row | undefined;
  return row && toContact(row);
}

export function getContact(scope: TenantScope, id: string): Contact {
  const contact = findContact(scope, id);
  if (!contact) throw notFound("Contact");
  return contact;
}

/** Inserts a contact. `emit: false` skips webhooks (used by the seed data). */
export function createContact(
  scope: TenantScope,
  input: CreateContactInput,
  options: { emit?: boolean; createdAt?: string } = {},
): Contact {
  const fields = createContactSchema.parse(input);
  const timestamp = options.createdAt ?? now();
  const contact: Contact = {
    id: newId("con"),
    ...fields,
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  scope.db
    .prepare(
      `INSERT INTO contacts (id, tenant_id, first_name, last_name, email, phone, company, title, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      contact.id,
      scope.tenantId,
      contact.firstName,
      contact.lastName,
      contact.email,
      contact.phone,
      contact.company,
      contact.title,
      contact.status,
      contact.createdAt,
      contact.updatedAt,
    );

  if (options.emit !== false) {
    scope.webhooks.emit(scope.tenantId, "contact.created", contact);
  }
  return contact;
}

export function updateContact(
  scope: TenantScope,
  id: string,
  patch: UpdateContactInput,
): Contact {
  const previous = getContact(scope, id);
  const changes = Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined),
  );
  const contact: Contact = { ...previous, ...changes, updatedAt: now() };

  scope.db
    .prepare(
      `UPDATE contacts SET first_name = ?, last_name = ?, email = ?, phone = ?, company = ?,
       title = ?, status = ?, updated_at = ? WHERE tenant_id = ? AND id = ?`,
    )
    .run(
      contact.firstName,
      contact.lastName,
      contact.email,
      contact.phone,
      contact.company,
      contact.title,
      contact.status,
      contact.updatedAt,
      scope.tenantId,
      id,
    );

  scope.webhooks.emit(scope.tenantId, "contact.updated", contact, previous);
  return contact;
}

export function deleteContact(scope: TenantScope, id: string): void {
  const contact = getContact(scope, id);
  // Issues that this contact reported keep existing, without a reporter
  // (the foreign key is ON DELETE SET NULL).
  scope.db
    .prepare("DELETE FROM contacts WHERE tenant_id = ? AND id = ?")
    .run(scope.tenantId, id);
  scope.webhooks.emit(scope.tenantId, "contact.deleted", contact);
}

/** Throws a 422 on `field` unless `contactId` is a contact in this tenant. */
export function assertContactExists(
  scope: TenantScope,
  contactId: string,
  field = "contactId",
): void {
  if (!findContact(scope, contactId)) {
    throw new ApiError(422, "validation_failed", "Some fields are invalid.", {
      [field]: "No contact with this ID exists.",
    });
  }
}
