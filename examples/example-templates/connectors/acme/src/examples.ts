/**
 * Example records. Actions and triggers show these in Prismatic so that people
 * building workflows can see, and reference, the fields a step returns before
 * they run it.
 */

import type { Contact, Issue, ListResponse } from "./types";

export const exampleContact: Contact = {
  id: "con_8f3k2m9q4x7v1b6n5t0p",
  firstName: "Ada",
  lastName: "Lovelace",
  email: "ada@example.com",
  phone: "+1 555 0100",
  company: "Analytical Engines Ltd.",
  title: "Head of Engineering",
  status: "customer",
  createdAt: "2026-12-01T09:30:00.000Z",
  updatedAt: "2026-12-08T15:04:05.000Z",
};

export const exampleIssue: Issue = {
  id: "iss_2d7h4k9m1q8w3e6r5t0y",
  key: "ACME-12",
  title: "Checkout page times out",
  description: "Customers see a spinner for 30 seconds, then an error.",
  status: "in_progress",
  priority: "high",
  assigneeEmail: "sam@acme.example.com",
  contactId: "con_8f3k2m9q4x7v1b6n5t0p",
  createdAt: "2026-12-02T11:00:00.000Z",
  updatedAt: "2026-12-08T15:04:05.000Z",
};

export const exampleContactList: ListResponse<Contact> = {
  data: [exampleContact],
  total: 1,
  limit: 50,
  offset: 0,
};

export const exampleIssueList: ListResponse<Issue> = {
  data: [exampleIssue],
  total: 1,
  limit: 50,
  offset: 0,
};
