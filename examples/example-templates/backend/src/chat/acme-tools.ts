/**
 * Acme's own tools for the AI assistant. They run here in the backend and
 * read or change the signed-in tenant's records, so the assistant can answer
 * questions about Acme data without an integration.
 *
 * `createIssue` goes through the same code as the REST API, so it fires
 * `issue.created` webhooks too (and, say, a Chatter alert integration posts it).
 */

import { tool } from "ai";
import { z } from "zod";
import { ApiError } from "../http.ts";
import {
  describeParameters,
  type JsonSchemaObject,
  type ToolInfo,
} from "../prismatic/mcp.ts";
import { CONTACT_STATUSES, listContacts } from "../records/contacts.ts";
import {
  createIssue,
  ISSUE_PRIORITIES,
  ISSUE_STATUSES,
  listIssues,
} from "../records/issues.ts";
import type { TenantScope } from "../records/scope.ts";

const searchContactsInput = z.object({
  query: z
    .string()
    .optional()
    .describe("Text to find in the contact's name, email, or company."),
  status: z
    .enum(CONTACT_STATUSES)
    .optional()
    .describe("Only contacts with this status."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(50)
    .optional()
    .describe("Most results to return. Default 10."),
});

const searchIssuesInput = z.object({
  query: z
    .string()
    .optional()
    .describe("Text to find in the issue's key, title, or description."),
  status: z
    .enum(ISSUE_STATUSES)
    .optional()
    .describe("Only issues with this status."),
  priority: z
    .enum(ISSUE_PRIORITIES)
    .optional()
    .describe("Only issues with this priority."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(50)
    .optional()
    .describe("Most results to return. Default 10."),
});

const createIssueInput = z.object({
  title: z.string().min(1).describe("A short summary of the issue."),
  description: z.string().optional().describe("Details, in plain text."),
  priority: z.enum(ISSUE_PRIORITIES).optional().describe("Default none."),
  contactId: z
    .string()
    .optional()
    .describe(
      "ID (con_...) of the contact who reported it. Find it with searchContacts.",
    ),
  assigneeEmail: z
    .string()
    .optional()
    .describe("Email of the person to assign it to."),
});

const TOOL_INFO = {
  searchContacts: {
    title: "Search contacts",
    description: "Search the Acme contacts in this workspace.",
    schema: searchContactsInput,
  },
  searchIssues: {
    title: "Search issues",
    description: "Search the Acme issues in this workspace.",
    schema: searchIssuesInput,
  },
  createIssue: {
    title: "Create issue",
    description:
      "Create an Acme issue. Returns it, with its key, such as ACME-12.",
    schema: createIssueInput,
  },
} as const;

/** The tools, bound to one tenant. Build them per request. */
export function acmeTools(scope: TenantScope) {
  return {
    searchContacts: tool({
      description: TOOL_INFO.searchContacts.description,
      inputSchema: searchContactsInput,
      execute: async ({ query, status, limit = 10 }) => {
        const { data, total } = listContacts(
          scope,
          { search: query, limit, offset: 0 },
          { status },
        );
        return { total, contacts: data };
      },
    }),

    searchIssues: tool({
      description: TOOL_INFO.searchIssues.description,
      inputSchema: searchIssuesInput,
      execute: async ({ query, status, priority, limit = 10 }) => {
        const { data, total } = listIssues(
          scope,
          { search: query, limit, offset: 0 },
          {
            status: status ? [status] : [],
            priority: priority ? [priority] : [],
          },
        );
        return { total, issues: data };
      },
    }),

    createIssue: tool({
      description: TOOL_INFO.createIssue.description,
      inputSchema: createIssueInput,
      execute: async (input) => {
        try {
          return { issue: createIssue(scope, input) };
        } catch (error) {
          // Hand validation problems back to the model so it can fix them.
          if (error instanceof ApiError) return error.toJSON();
          throw error;
        }
      },
    }),
  };
}

/** Describes the Acme tools for the frontend's tool list. */
export function describeAcmeTools(): ToolInfo[] {
  return Object.entries(TOOL_INFO).map(([name, info]) => ({
    name,
    title: info.title,
    description: info.description,
    source: "acme",
    parameters: describeParameters(
      z.toJSONSchema(info.schema) as JsonSchemaObject,
    ),
  }));
}
