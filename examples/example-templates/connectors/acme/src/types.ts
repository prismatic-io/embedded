/** Records and payloads of the Acme REST API (see AGENTS.md, "Acme API"). */

export const CONTACT_STATUSES = ["lead", "customer", "churned"] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

export const ISSUE_STATUSES = ["todo", "in_progress", "done", "canceled"] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

export const ISSUE_PRIORITIES = ["none", "low", "medium", "high", "urgent"] as const;
export type IssuePriority = (typeof ISSUE_PRIORITIES)[number];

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

export interface Issue {
  id: string;
  key: string;
  title: string;
  description: string;
  status: IssueStatus;
  priority: IssuePriority;
  assigneeEmail: string | null;
  contactId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Fields a create or update request may send. */
export type ContactInput = Partial<Omit<Contact, "id" | "createdAt" | "updatedAt">>;
export type IssueInput = Partial<Omit<Issue, "id" | "key" | "createdAt" | "updatedAt">>;

export interface ListResponse<T> {
  data: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface ListParams {
  search?: string;
  limit?: number;
  offset?: number;
}

export interface IssueListParams extends ListParams {
  status?: IssueStatus;
  priority?: IssuePriority;
}

export const CONTACT_EVENTS = ["contact.created", "contact.updated", "contact.deleted"] as const;
export const ISSUE_EVENTS = ["issue.created", "issue.updated", "issue.deleted"] as const;
export type AcmeEvent =
  | (typeof CONTACT_EVENTS)[number]
  | (typeof ISSUE_EVENTS)[number]
  | "ping"
  | "*";

export interface WebhookSubscription {
  id: string;
  url: string;
  events: AcmeEvent[];
  description: string | null;
  createdAt: string;
  /** Returned when the subscription is created. */
  secret?: string;
}

/** The JSON body Acme POSTs to a subscription URL. */
export interface WebhookDelivery<T = Contact | Issue> {
  id: string;
  event: string;
  occurredAt: string;
  tenantId: string;
  /** The record after the change (before, for deletes). Absent for `ping`. */
  data?: T;
  /** The record before an update. */
  previous?: T;
}
