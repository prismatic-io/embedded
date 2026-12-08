/** Inputs shared by Acme actions, data sources, and triggers. */

import { input, util } from "@prismatic-io/spectral";
import {
  CONTACT_STATUSES,
  type ContactStatus,
  ISSUE_PRIORITIES,
  ISSUE_STATUSES,
  type IssuePriority,
  type IssueStatus,
} from "./types";

/** Blank optional inputs arrive as "". Turn them into undefined so they're left out of requests. */
export const optionalString = (value: unknown): string | undefined => {
  const text = util.types.toString(value).trim();
  return text === "" ? undefined : text;
};

const optionalInt = (value: unknown): number | undefined => {
  const text = optionalString(value);
  return text === undefined ? undefined : util.types.toInt(text);
};

/** Accept only one of the allowed values; blank means "not set". */
const oneOf =
  <T extends string>(allowed: readonly T[], label: string) =>
  (value: unknown): T | undefined => {
    const text = optionalString(value);
    if (text === undefined) return undefined;
    if (!allowed.includes(text as T)) {
      throw new Error(`${label} must be one of: ${allowed.join(", ")}. Received "${text}".`);
    }
    return text as T;
  };

const LABELS: Record<string, string> = { todo: "To Do" };

const labelFor = (value: string) =>
  LABELS[value] ??
  value
    .split("_")
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");

export const contactStatusChoices = CONTACT_STATUSES.map((value) => ({
  label: labelFor(value),
  value,
}));
export const issueStatusChoices = ISSUE_STATUSES.map((value) => ({
  label: labelFor(value),
  value,
}));
export const issuePriorityChoices = ISSUE_PRIORITIES.map((value) => ({
  label: labelFor(value),
  value,
}));

export const connectionInput = input({
  label: "Acme Connection",
  type: "connection",
  required: true,
  comments: "The Acme account to use.",
});

// Lookups. `dataSource` makes the embedded workflow builder show a dropdown of records.

export const contactIdInput = input({
  label: "Contact",
  type: "string",
  required: true,
  dataSource: "selectContact",
  example: "con_8f3k2m9q4x7v1b6n5t0p",
  comments: "The contact to use. Pick one, or enter a contact ID (con_...).",
  clean: (value) => util.types.toString(value).trim(),
});

export const issueIdInput = input({
  label: "Issue",
  type: "string",
  required: true,
  dataSource: "selectIssue",
  example: "ACME-12",
  comments: "The issue to use. Pick one, or enter an issue key (ACME-12) or ID (iss_...).",
  clean: (value) => util.types.toString(value).trim(),
});

// List options.

export const searchInput = input({
  label: "Search",
  type: "string",
  required: false,
  example: "wayne",
  comments: "Only return records that contain this text. Leave blank to return all records.",
  clean: optionalString,
});

export const limitInput = input({
  label: "Limit",
  type: "string",
  required: false,
  default: "50",
  example: "50",
  comments: "The most records to return, from 1 to 200.",
  clean: optionalInt,
});

export const offsetInput = input({
  label: "Offset",
  type: "string",
  required: false,
  default: "0",
  example: "0",
  comments: "How many records to skip, for paging through results. Records are newest first.",
  clean: optionalInt,
});

// Contact fields.

export const contactFields = (mode: "create" | "update") => {
  const create = mode === "create";
  const keep = create ? "" : " Leave blank to keep the current value.";
  return {
    firstName: input({
      label: "First Name",
      type: "string",
      required: false,
      example: "Ada",
      comments: `The contact's first name.${keep}`,
      clean: optionalString,
    }),
    lastName: input({
      label: "Last Name",
      type: "string",
      required: create,
      example: "Lovelace",
      comments: `The contact's last name.${keep}`,
      clean: optionalString,
    }),
    email: input({
      label: "Email",
      type: "string",
      required: create,
      example: "ada@example.com",
      comments: `The contact's email address.${keep}`,
      clean: optionalString,
    }),
    phone: input({
      label: "Phone",
      type: "string",
      required: false,
      example: "+1 555 0100",
      comments: `The contact's phone number.${keep}`,
      clean: optionalString,
    }),
    company: input({
      label: "Company",
      type: "string",
      required: false,
      example: "Analytical Engines Ltd.",
      comments: `The company the contact works for.${keep}`,
      clean: optionalString,
    }),
    title: input({
      label: "Job Title",
      type: "string",
      required: false,
      example: "Head of Engineering",
      comments: `The contact's job title.${keep}`,
      clean: optionalString,
    }),
    status: input({
      label: "Status",
      type: "string",
      required: false,
      model: contactStatusChoices,
      ...(create ? { default: "lead" } : {}),
      comments: create
        ? "Where the contact is in your customer lifecycle. Defaults to Lead."
        : `Where the contact is in your customer lifecycle.${keep}`,
      clean: oneOf<ContactStatus>(CONTACT_STATUSES, "Status"),
    }),
  };
};

// Issue fields.

export const issueStatusInput = (comments: string, defaultValue?: IssueStatus) =>
  input({
    label: "Status",
    type: "string",
    required: false,
    model: issueStatusChoices,
    ...(defaultValue ? { default: defaultValue } : {}),
    comments,
    clean: oneOf<IssueStatus>(ISSUE_STATUSES, "Status"),
  });

export const issuePriorityInput = (comments: string, defaultValue?: IssuePriority) =>
  input({
    label: "Priority",
    type: "string",
    required: false,
    model: issuePriorityChoices,
    ...(defaultValue ? { default: defaultValue } : {}),
    comments,
    clean: oneOf<IssuePriority>(ISSUE_PRIORITIES, "Priority"),
  });

export const issueFields = (mode: "create" | "update") => {
  const create = mode === "create";
  const keep = create ? "" : " Leave blank to keep the current value.";
  return {
    title: input({
      label: "Title",
      type: "string",
      required: create,
      example: "Checkout page times out",
      comments: `A short summary of the issue.${keep}`,
      clean: optionalString,
    }),
    description: input({
      label: "Description",
      type: "text",
      required: false,
      example: "Customers see a spinner for 30 seconds, then an error.",
      comments: `Details about the issue.${keep}`,
      clean: optionalString,
    }),
    status: issueStatusInput(
      create ? "The issue's status. Defaults to To Do." : `The issue's status.${keep}`,
      create ? "todo" : undefined,
    ),
    priority: issuePriorityInput(
      create ? "How urgent the issue is. Defaults to None." : `How urgent the issue is.${keep}`,
      create ? "none" : undefined,
    ),
    assigneeEmail: input({
      label: "Assignee Email",
      type: "string",
      required: false,
      example: "sam@acme.example.com",
      comments: `The email address of the person working on the issue.${keep}`,
      clean: optionalString,
    }),
    contactId: input({
      label: "Reported By",
      type: "string",
      required: false,
      dataSource: "selectContact",
      example: "con_8f3k2m9q4x7v1b6n5t0p",
      comments: `The contact who reported the issue. Pick one, or enter a contact ID (con_...).${keep}`,
      clean: optionalString,
    }),
  };
};
