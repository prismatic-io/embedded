/** Actions for Acme issues. */

import { action } from "@prismatic-io/spectral";
import { createAcmeClient } from "../client";
import { exampleIssue, exampleIssueList } from "../examples";
import {
  connectionInput,
  issueFields,
  issueIdInput,
  issuePriorityInput,
  issueStatusInput,
  limitInput,
  offsetInput,
  searchInput,
} from "../inputs";

export const listIssues = action({
  display: {
    label: "List Issues",
    description:
      "List issues in Acme, newest first. Optionally filter by search text, status, or priority.",
  },
  inputs: {
    connection: connectionInput,
    search: searchInput,
    status: issueStatusInput("Only return issues with this status. Leave blank for any status."),
    priority: issuePriorityInput(
      "Only return issues with this priority. Leave blank for any priority.",
    ),
    limit: limitInput,
    offset: offsetInput,
  },
  perform: async (_context, { connection, ...params }) => {
    const acme = createAcmeClient(connection);
    return { data: await acme.listIssues(params) };
  },
  examplePayload: { data: exampleIssueList },
});

export const getIssue = action({
  display: {
    label: "Get Issue",
    description: "Get one Acme issue by its key (such as ACME-12) or ID.",
  },
  inputs: {
    connection: connectionInput,
    issueId: issueIdInput,
  },
  perform: async (_context, { connection, issueId }) => {
    const acme = createAcmeClient(connection);
    return { data: await acme.getIssue(issueId) };
  },
  examplePayload: { data: exampleIssue },
});

export const createIssue = action({
  display: {
    label: "Create Issue",
    description: "Create an issue in Acme. Acme assigns the next issue key, such as ACME-12.",
  },
  inputs: {
    connection: connectionInput,
    ...issueFields("create"),
  },
  perform: async (_context, { connection, ...fields }) => {
    const acme = createAcmeClient(connection);
    return { data: await acme.createIssue(fields) };
  },
  examplePayload: { data: exampleIssue },
});

export const updateIssue = action({
  display: {
    label: "Update Issue",
    description:
      "Update an Acme issue, such as its status or priority. Only the fields you fill in are changed.",
  },
  inputs: {
    connection: connectionInput,
    issueId: issueIdInput,
    ...issueFields("update"),
  },
  perform: async (_context, { connection, issueId, ...fields }) => {
    const acme = createAcmeClient(connection);
    return { data: await acme.updateIssue(issueId, fields) };
  },
  examplePayload: { data: exampleIssue },
});

export const deleteIssue = action({
  display: {
    label: "Delete Issue",
    description: "Permanently delete an Acme issue.",
  },
  inputs: {
    connection: connectionInput,
    issueId: issueIdInput,
  },
  perform: async (_context, { connection, issueId }) => {
    const acme = createAcmeClient(connection);
    await acme.deleteIssue(issueId);
    return { data: { deleted: true, id: issueId } };
  },
  examplePayload: { data: { deleted: true, id: exampleIssue.key } },
});

export default { listIssues, getIssue, createIssue, updateIssue, deleteIssue };
