/**
 * A typed client for Acme's REST API (see the backend). Every request goes to
 * `/api` on the app's own origin: Vite proxies it in development, and the
 * Caddy proxy or the backend itself does in Docker.
 */

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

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

export type ContactInput = Pick<
  Contact,
  "firstName" | "lastName" | "email" | "phone" | "company" | "title" | "status"
>;

export const ISSUE_STATUSES = [
  "todo",
  "in_progress",
  "done",
  "canceled",
] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

export const ISSUE_PRIORITIES = [
  "none",
  "low",
  "medium",
  "high",
  "urgent",
] as const;
export type IssuePriority = (typeof ISSUE_PRIORITIES)[number];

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

export type IssueInput = Pick<
  Issue,
  | "title"
  | "description"
  | "status"
  | "priority"
  | "assigneeEmail"
  | "contactId"
>;

export const WEBHOOK_EVENTS = [
  "contact.created",
  "contact.updated",
  "contact.deleted",
  "issue.created",
  "issue.updated",
  "issue.deleted",
] as const;

export interface WebhookSubscription {
  id: string;
  url: string;
  events: string[];
  description: string | null;
  /** Returned when the subscription is created. */
  secret?: string;
  createdAt: string;
}

export interface WebhookDelivery {
  id: string;
  subscriptionId: string;
  /** The subscription's URL, or `null` if it was deleted since. */
  url?: string | null;
  event: string;
  payload: unknown;
  status: "pending" | "succeeded" | "failed";
  attempts: number;
  responseStatus: number | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Me {
  user: { id: string; email: string; name: string };
  tenant: { id: string; name: string; apiKey: string; apiBaseUrl: string };
}

export interface List<T> {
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

export interface PrismaticToken {
  token: string;
  /** Seconds until the token expires. */
  expiresIn: number;
  prismaticUrl: string;
}

export interface ChatToolParameter {
  name: string;
  type?: string;
  description?: string;
  required?: boolean;
}

export interface ChatTool {
  name: string;
  title?: string;
  description?: string;
  source: "acme" | "prismatic";
  parameters: ChatToolParameter[];
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** An error response: `{ error: { code, message, fields? } }`. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** Validation messages by field name, for 422 responses. */
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Called when any request returns 401, so the app can send people to log in. */
let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler;
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON, such as a proxy error page.
  }

  if (!response.ok) {
    const error = (json as { error?: Partial<ApiError> } | null)?.error;
    if (response.status === 401 && !path.startsWith("/auth/")) {
      onUnauthorized?.();
    }
    throw new ApiError(
      response.status,
      error?.code ?? "http_error",
      error?.message ??
        (response.status === 502 || response.status === 504
          ? "The Acme API isn't reachable. Is the backend running?"
          : `Request failed (${response.status} ${response.statusText}).`),
      (error?.fields as Record<string, string> | undefined) ?? {},
    );
  }
  return json as T;
}

function query(params: object = {}): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      search.set(key, String(value));
    }
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

export const api = {
  auth: {
    login: (email: string, password: string) =>
      request<Me>("POST", "/auth/login", { email, password }),
    logout: () => request<void>("POST", "/auth/logout"),
  },
  me: () => request<Me>("GET", "/me"),

  contacts: {
    list: (params?: ListParams) =>
      request<List<Contact>>("GET", `/contacts${query(params)}`),
    get: (id: string) => request<Contact>("GET", `/contacts/${id}`),
    create: (input: Partial<ContactInput>) =>
      request<Contact>("POST", "/contacts", input),
    update: (id: string, input: Partial<ContactInput>) =>
      request<Contact>("PATCH", `/contacts/${id}`, input),
    remove: (id: string) => request<void>("DELETE", `/contacts/${id}`),
  },

  issues: {
    list: (params?: IssueListParams) =>
      request<List<Issue>>("GET", `/issues${query(params)}`),
    get: (idOrKey: string) => request<Issue>("GET", `/issues/${idOrKey}`),
    create: (input: Partial<IssueInput>) =>
      request<Issue>("POST", "/issues", input),
    update: (idOrKey: string, input: Partial<IssueInput>) =>
      request<Issue>("PATCH", `/issues/${idOrKey}`, input),
    remove: (idOrKey: string) => request<void>("DELETE", `/issues/${idOrKey}`),
  },

  webhooks: {
    list: () => request<{ data: WebhookSubscription[] }>("GET", "/webhooks"),
    create: (input: { url: string; events: string[]; description?: string }) =>
      request<WebhookSubscription>("POST", "/webhooks", input),
    remove: (id: string) => request<void>("DELETE", `/webhooks/${id}`),
    test: (id: string) =>
      request<WebhookDelivery>("POST", `/webhooks/${id}/test`),
    deliveries: () =>
      request<{ data: WebhookDelivery[] }>("GET", "/webhooks/deliveries"),
  },

  /** A short-lived JWT for Prismatic's embedded SDK and Solis. */
  prismaticToken: () => request<PrismaticToken>("GET", "/prismatic/token"),

  chat: {
    /** `POST /api/chat` streams through the AI SDK's transport instead. */
    endpoint: "/api/chat",
    tools: () => request<{ tools: ChatTool[] }>("GET", "/chat/tools"),
  },
};
