/**
 * Pipeline CRM: a pretend sales CRM at /mock/crm, so the Pipeline CRM
 * Contacts integration can sync Acme contacts somewhere real without a
 * HubSpot account.
 *
 * API (Bearer access token from Pipeline CRM's OAuth):
 *   GET   /mock/crm/api/me
 *   GET   /mock/crm/api/contacts?query=&email=  → { data: Contact[] }
 *   POST  /mock/crm/api/contacts                → Contact
 *   GET   /mock/crm/api/contacts/:id            → Contact
 *   PATCH /mock/crm/api/contacts/:id            → Contact
 *
 * Contacts created or updated through the API get the source
 * "Synced from Acme", so the viewer shows which ones the integration wrote.
 */

import { z } from "zod";
import { type Database, now, type Row, randomString } from "../../db.ts";
import { ApiError, likePattern, notFound, readBody } from "../../http.ts";
import { html } from "../shared/html.ts";
import type { MockAppDefinition } from "../shared/routes.ts";
import type { Account } from "../shared/store.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS mock_crm_contacts (
  id              TEXT PRIMARY KEY,
  account_id      TEXT NOT NULL REFERENCES mock_accounts(id) ON DELETE CASCADE,
  email           TEXT NOT NULL,
  first_name      TEXT NOT NULL,
  last_name       TEXT NOT NULL,
  phone           TEXT,
  company         TEXT,
  job_title       TEXT,
  lifecycle_stage TEXT NOT NULL,
  source          TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  UNIQUE (account_id, email)
);
`;

export const LIFECYCLE_STAGES = ["lead", "opportunity", "customer"] as const;
export const API_SOURCE = "Synced from Acme";

export interface CrmContact {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  company: string | null;
  jobTitle: string | null;
  lifecycleStage: (typeof LIFECYCLE_STAGES)[number];
  source: string;
  createdAt: string;
  updatedAt: string;
}

const toContact = (row: Row): CrmContact => ({
  id: row.id as string,
  email: row.email as string,
  firstName: row.first_name as string,
  lastName: row.last_name as string,
  phone: row.phone as string | null,
  company: row.company as string | null,
  jobTitle: row.job_title as string | null,
  lifecycleStage: row.lifecycle_stage as CrmContact["lifecycleStage"],
  source: row.source as string,
  createdAt: row.created_at as string,
  updatedAt: row.updated_at as string,
});

const optionalText = z
  .union([z.string().trim().max(200), z.null()])
  .transform((v) => v || null);

const fields = {
  email: z
    .string({ error: "Email is required." })
    .trim()
    .toLowerCase()
    .pipe(z.email("Enter a valid email address.")),
  firstName: z.string().trim().max(100),
  lastName: z.string().trim().max(100),
  phone: optionalText,
  company: optionalText,
  jobTitle: optionalText,
  lifecycleStage: z.enum(LIFECYCLE_STAGES, {
    error: `lifecycleStage must be one of: ${LIFECYCLE_STAGES.join(", ")}.`,
  }),
};

const createSchema = z.object({
  ...fields,
  firstName: fields.firstName.default(""),
  lastName: fields.lastName.default(""),
  phone: fields.phone.default(null),
  company: fields.company.default(null),
  jobTitle: fields.jobTitle.default(null),
  lifecycleStage: fields.lifecycleStage.default("lead"),
});

const updateSchema = z.object(fields).partial();

function getContact(db: Database, accountId: string, id: string): CrmContact {
  const row = db
    .prepare("SELECT * FROM mock_crm_contacts WHERE account_id = ? AND id = ?")
    .get(accountId, id) as Row | undefined;
  if (!row) throw notFound("Contact");
  return toContact(row);
}

function assertEmailFree(
  db: Database,
  accountId: string,
  email: string,
  exceptId?: string,
) {
  const row = db
    .prepare(
      "SELECT id FROM mock_crm_contacts WHERE account_id = ? AND email = ? AND id != ?",
    )
    .get(accountId, email, exceptId ?? "") as Row | undefined;
  if (row) {
    throw new ApiError(
      409,
      "duplicate_email",
      `A contact with the email ${email} already exists (${row.id}).`,
    );
  }
}

function insertContact(
  db: Database,
  accountId: string,
  input: z.infer<typeof createSchema>,
  source: string,
  createdAt = now(),
): CrmContact {
  const contact: CrmContact = {
    id: `ctc_${randomString(20)}`,
    ...input,
    source,
    createdAt,
    updatedAt: createdAt,
  };
  db.prepare(
    `INSERT INTO mock_crm_contacts (id, account_id, email, first_name, last_name, phone, company, job_title, lifecycle_stage, source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    contact.id,
    accountId,
    contact.email,
    contact.firstName,
    contact.lastName,
    contact.phone,
    contact.company,
    contact.jobTitle,
    contact.lifecycleStage,
    contact.source,
    contact.createdAt,
    contact.updatedAt,
  );
  return contact;
}

const SEED: [
  first: string,
  last: string,
  company: string,
  title: string,
  stage: CrmContact["lifecycleStage"],
  source: string,
][] = [
  [
    "Olivia",
    "Bennett",
    "Granite Health",
    "VP of Operations",
    "customer",
    "Trade show",
  ],
  ["Noah", "Fischer", "Starling Labs", "CTO", "opportunity", "Website form"],
  [
    "Amara",
    "Okafor",
    "Harbor Freight Partners",
    "Head of Procurement",
    "lead",
    "Website form",
  ],
  [
    "Kenji",
    "Tanaka",
    "Copperfield Robotics",
    "Engineering Manager",
    "opportunity",
    "Referral",
  ],
  [
    "Lucia",
    "Reyes",
    "Aspen Hospitality",
    "Director of IT",
    "customer",
    "Manual entry",
  ],
  ["Tom", "Walsh", "Beacon Media", "Marketing Lead", "lead", "Webinar"],
  ["Fatima", "Haddad", "Meridian Biotech", "COO", "customer", "Referral"],
  [
    "Erik",
    "Andersen",
    "Tidewater Energy",
    "Purchasing Manager",
    "lead",
    "Trade show",
  ],
];

function seed(db: Database, account: Account) {
  SEED.forEach(
    (
      [firstName, lastName, company, jobTitle, lifecycleStage, source],
      index,
    ) => {
      const domain = company.toLowerCase().replace(/[^a-z]+/g, "");
      insertContact(
        db,
        account.id,
        {
          email: `${firstName}.${lastName}@${domain}.example.com`.toLowerCase(),
          firstName,
          lastName,
          phone: `+1 555-02${String(index).padStart(2, "0")}`,
          company,
          jobTitle,
          lifecycleStage,
        },
        source,
        new Date(Date.now() - (SEED.length - index) * 86_400_000).toISOString(),
      );
    },
  );
}

export const pipelineCrm: MockAppDefinition = {
  slug: "crm",
  brand: {
    name: "Pipeline CRM",
    color: "#16a34a",
    logo: "P",
    tagline: "Sales CRM",
  },
  scopes: {
    "contacts:read": "See the contacts in your CRM",
    "contacts:write": "Create and update contacts",
  },
  defaultScopes: ["contacts:read", "contacts:write"],
  schema: SCHEMA,
  seed,
  refreshSeconds: 10,

  viewer(db, account) {
    const contacts = (
      db
        .prepare(
          "SELECT * FROM mock_crm_contacts WHERE account_id = ? ORDER BY updated_at DESC, rowid DESC",
        )
        .all(account.id) as Row[]
    ).map(toContact);
    return html`<div class="card">
      <h1>Contacts</h1>
      <p class="muted">${contacts.length} contacts · Refreshes every 10 seconds.</p>
      <table>
        <thead><tr><th>Name</th><th>Email</th><th>Company</th><th>Stage</th><th>Source</th><th>Updated</th></tr></thead>
        <tbody>
          ${contacts.map(
            (contact) => html`<tr>
              <td>${`${contact.firstName} ${contact.lastName}`.trim() || "(no name)"}<div class="muted">${contact.jobTitle ?? ""}</div></td>
              <td>${contact.email}</td>
              <td>${contact.company ?? ""}</td>
              <td><span class="pill">${contact.lifecycleStage}</span></td>
              <td>${contact.source === API_SOURCE ? html`<span class="pill brand">${contact.source}</span>` : contact.source}</td>
              <td class="muted">${new Date(contact.updatedAt).toLocaleString("en-US")}</td>
            </tr>`,
          )}
        </tbody>
      </table>
    </div>`;
  },

  api(router, db) {
    router.get("/contacts", (c) => {
      const accountId = c.var.account.id;
      const { query, email } = c.req.query();
      let where = "account_id = ?";
      const params: string[] = [accountId];
      if (email) {
        where += " AND email = ?";
        params.push(email.trim().toLowerCase());
      }
      if (query) {
        where += ` AND (first_name || ' ' || last_name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' OR company LIKE ? ESCAPE '\\')`;
        const pattern = likePattern(query.trim());
        params.push(pattern, pattern, pattern);
      }
      const rows = db
        .prepare(
          `SELECT * FROM mock_crm_contacts WHERE ${where} ORDER BY created_at DESC, rowid DESC LIMIT 200`,
        )
        .all(...params) as Row[];
      return c.json({ data: rows.map(toContact) });
    });

    router.get("/contacts/:id", (c) =>
      c.json(getContact(db, c.var.account.id, c.req.param("id"))),
    );

    router.post("/contacts", async (c) => {
      const input = await readBody(c, createSchema);
      assertEmailFree(db, c.var.account.id, input.email);
      return c.json(
        insertContact(db, c.var.account.id, input, API_SOURCE),
        201,
      );
    });

    router.patch("/contacts/:id", async (c) => {
      const patch = await readBody(c, updateSchema);
      const accountId = c.var.account.id;
      const previous = getContact(db, accountId, c.req.param("id"));
      if (patch.email) assertEmailFree(db, accountId, patch.email, previous.id);
      const changes = Object.fromEntries(
        Object.entries(patch).filter(([, v]) => v !== undefined),
      );
      const contact: CrmContact = {
        ...previous,
        ...changes,
        source: API_SOURCE,
        updatedAt: now(),
      };
      db.prepare(
        `UPDATE mock_crm_contacts SET email = ?, first_name = ?, last_name = ?, phone = ?, company = ?,
         job_title = ?, lifecycle_stage = ?, source = ?, updated_at = ? WHERE account_id = ? AND id = ?`,
      ).run(
        contact.email,
        contact.firstName,
        contact.lastName,
        contact.phone,
        contact.company,
        contact.jobTitle,
        contact.lifecycleStage,
        contact.source,
        contact.updatedAt,
        accountId,
        contact.id,
      );
      return c.json(contact);
    });
  },
};
