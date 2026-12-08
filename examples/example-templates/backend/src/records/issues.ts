/**
 * Issues: storage, validation, and webhook events.
 *
 * Each tenant numbers its issues ACME-1, ACME-2, and so on, from
 * `tenants.issue_seq`. Routes accept either the `iss_...` ID or the key.
 */

import { z } from "zod";
import { newId, now, type Row, transaction } from "../db.ts";
import {
  type ListQuery,
  type ListResult,
  likePattern,
  notFound,
} from "../http.ts";
import { assertContactExists } from "./contacts.ts";
import type { TenantScope } from "./scope.ts";

/** The prefix of issue keys, such as ACME-12. */
export const ISSUE_KEY_PREFIX = "ACME";

export const ISSUE_STATUSES = [
  "todo",
  "in_progress",
  "done",
  "canceled",
] as const;
export const ISSUE_PRIORITIES = [
  "none",
  "low",
  "medium",
  "high",
  "urgent",
] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];
export type IssuePriority = (typeof ISSUE_PRIORITIES)[number];

export interface Issue {
  id: string;
  key: string;
  title: string;
  description: string;
  status: IssueStatus;
  priority: IssuePriority;
  assigneeEmail: string | null;
  /** The contact who reported the issue, if any. */
  contactId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The fields a client may send. Unknown fields (like `key`) are ignored. */
const issueFields = {
  title: z
    .string({ error: "Title is required." })
    .trim()
    .min(1, "Title is required.")
    .max(200),
  description: z.string().max(10_000),
  status: z.enum(ISSUE_STATUSES, {
    error: `Status must be one of: ${ISSUE_STATUSES.join(", ")}.`,
  }),
  priority: z.enum(ISSUE_PRIORITIES, {
    error: `Priority must be one of: ${ISSUE_PRIORITIES.join(", ")}.`,
  }),
  assigneeEmail: z.union([
    z.literal("").transform(() => null),
    z.string().trim().pipe(z.email("Enter a valid email address.")),
    z.null(),
  ]),
  contactId: z
    .union([z.string().trim(), z.null()])
    .transform((value) => value || null),
};

export const createIssueSchema = z.object({
  ...issueFields,
  description: issueFields.description.default(""),
  status: issueFields.status.default("todo"),
  priority: issueFields.priority.default("none"),
  assigneeEmail: issueFields.assigneeEmail.default(null),
  contactId: issueFields.contactId.default(null),
});

export const updateIssueSchema = z.object(issueFields).partial();

export type CreateIssueInput = z.input<typeof createIssueSchema>;
export type UpdateIssueInput = z.infer<typeof updateIssueSchema>;

/** Comma-separated `?status=` and `?priority=` filters, such as `todo,done`. */
const csvOf = <T extends readonly [string, ...string[]]>(
  values: T,
  name: string,
) =>
  z
    .string()
    .optional()
    .transform((value) => (value ? value.split(",").map((v) => v.trim()) : []))
    .pipe(
      z.array(
        z.enum(values, {
          error: `${name} must be one of: ${values.join(", ")}.`,
        }),
      ),
    );

export const issueFiltersSchema = z.object({
  status: csvOf(ISSUE_STATUSES, "Status"),
  priority: csvOf(ISSUE_PRIORITIES, "Priority"),
});

export type IssueFilters = z.infer<typeof issueFiltersSchema>;

const toIssue = (row: Row): Issue => ({
  id: row.id as string,
  key: row.key as string,
  title: row.title as string,
  description: row.description as string,
  status: row.status as IssueStatus,
  priority: row.priority as IssuePriority,
  assigneeEmail: row.assignee_email as string | null,
  contactId: row.contact_id as string | null,
  createdAt: row.created_at as string,
  updatedAt: row.updated_at as string,
});

export function listIssues(
  { db, tenantId }: TenantScope,
  { search, limit, offset }: ListQuery,
  filters: IssueFilters = { status: [], priority: [] },
): ListResult<Issue> {
  let where = "tenant_id = ?";
  const params: string[] = [tenantId];
  if (search) {
    where += ` AND (title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\'
               OR key LIKE ? ESCAPE '\\')`;
    const pattern = likePattern(search);
    params.push(pattern, pattern, pattern);
  }
  if (filters.status.length > 0) {
    where += ` AND status IN (${filters.status.map(() => "?").join(", ")})`;
    params.push(...filters.status);
  }
  if (filters.priority.length > 0) {
    where += ` AND priority IN (${filters.priority.map(() => "?").join(", ")})`;
    params.push(...filters.priority);
  }

  const { total } = db
    .prepare(`SELECT COUNT(*) AS total FROM issues WHERE ${where}`)
    .get(...params) as { total: number };
  const rows = db
    .prepare(
      `SELECT * FROM issues WHERE ${where}
       ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as Row[];

  return { data: rows.map(toIssue), total, limit, offset };
}

/** Finds an issue by `iss_...` ID or by key (`ACME-12`, any case). */
export function getIssue(
  { db, tenantId }: TenantScope,
  idOrKey: string,
): Issue {
  const row = idOrKey.startsWith("iss_")
    ? db
        .prepare("SELECT * FROM issues WHERE tenant_id = ? AND id = ?")
        .get(tenantId, idOrKey)
    : db
        .prepare("SELECT * FROM issues WHERE tenant_id = ? AND key = ?")
        .get(tenantId, idOrKey.toUpperCase());
  if (!row) throw notFound("Issue");
  return toIssue(row as Row);
}

/** Inserts an issue. `emit: false` skips webhooks (used by the seed data). */
export function createIssue(
  scope: TenantScope,
  input: CreateIssueInput,
  options: { emit?: boolean; createdAt?: string } = {},
): Issue {
  const fields = createIssueSchema.parse(input);
  if (fields.contactId) assertContactExists(scope, fields.contactId);
  const timestamp = options.createdAt ?? now();

  const issue = transaction(scope.db, (): Issue => {
    // Take the tenant's next issue number and bump it, in one statement.
    const { number } = scope.db
      .prepare(
        "UPDATE tenants SET issue_seq = issue_seq + 1 WHERE id = ? RETURNING issue_seq - 1 AS number",
      )
      .get(scope.tenantId) as { number: number };

    const created: Issue = {
      id: newId("iss"),
      key: `${ISSUE_KEY_PREFIX}-${number}`,
      ...fields,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    scope.db
      .prepare(
        `INSERT INTO issues (id, tenant_id, key, title, description, status, priority, assignee_email, contact_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        created.id,
        scope.tenantId,
        created.key,
        created.title,
        created.description,
        created.status,
        created.priority,
        created.assigneeEmail,
        created.contactId,
        created.createdAt,
        created.updatedAt,
      );
    return created;
  });

  if (options.emit !== false) {
    scope.webhooks.emit(scope.tenantId, "issue.created", issue);
  }
  return issue;
}

export function updateIssue(
  scope: TenantScope,
  idOrKey: string,
  patch: UpdateIssueInput,
): Issue {
  const previous = getIssue(scope, idOrKey);
  if (patch.contactId) assertContactExists(scope, patch.contactId);
  const changes = Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined),
  );
  const issue: Issue = { ...previous, ...changes, updatedAt: now() };

  scope.db
    .prepare(
      `UPDATE issues SET title = ?, description = ?, status = ?, priority = ?,
       assignee_email = ?, contact_id = ?, updated_at = ? WHERE tenant_id = ? AND id = ?`,
    )
    .run(
      issue.title,
      issue.description,
      issue.status,
      issue.priority,
      issue.assigneeEmail,
      issue.contactId,
      issue.updatedAt,
      scope.tenantId,
      issue.id,
    );

  scope.webhooks.emit(scope.tenantId, "issue.updated", issue, previous);
  return issue;
}

export function deleteIssue(scope: TenantScope, idOrKey: string): void {
  const issue = getIssue(scope, idOrKey);
  scope.db
    .prepare("DELETE FROM issues WHERE tenant_id = ? AND id = ?")
    .run(scope.tenantId, issue.id);
  scope.webhooks.emit(scope.tenantId, "issue.deleted", issue);
}
