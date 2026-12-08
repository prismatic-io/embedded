/**
 * Picklist data sources. Action inputs reference them by key (`dataSource:
 * "selectContact"`), so the embedded workflow builder shows a dropdown of the
 * customer's records instead of asking for an ID. Config wizards can use them too.
 */

import { dataSource, type Element } from "@prismatic-io/spectral";
import { createAcmeClient } from "./client";
import { connectionInput, issueStatusChoices } from "./inputs";

/** The API's largest page; enough for a demo dropdown. */
const PICKLIST_LIMIT = 200;

export const selectContact = dataSource({
  display: {
    label: "Select Contact",
    description: "Choose an Acme contact from a list.",
  },
  dataSourceType: "picklist",
  inputs: { connection: connectionInput },
  perform: async (_context, { connection }) => {
    const acme = createAcmeClient(connection);
    const { data } = await acme.listContacts({ limit: PICKLIST_LIMIT });
    const result: Element[] = data.map((contact) => ({
      key: contact.id,
      label: `${`${contact.firstName} ${contact.lastName}`.trim()} (${contact.email})`,
    }));
    return { result };
  },
  examplePayload: {
    result: [{ key: "con_8f3k2m9q4x7v1b6n5t0p", label: "Ada Lovelace (ada@example.com)" }],
  },
});

export const selectIssue = dataSource({
  display: {
    label: "Select Issue",
    description: "Choose an Acme issue from a list.",
  },
  dataSourceType: "picklist",
  inputs: { connection: connectionInput },
  perform: async (_context, { connection }) => {
    const acme = createAcmeClient(connection);
    const { data } = await acme.listIssues({ limit: PICKLIST_LIMIT });
    const result: Element[] = data.map((issue) => ({
      key: issue.id,
      label: `${issue.key}: ${issue.title}`,
    }));
    return { result };
  },
  examplePayload: {
    result: [{ key: "iss_2d7h4k9m1q8w3e6r5t0y", label: "ACME-12: Checkout page times out" }],
  },
});

export const selectIssueStatus = dataSource({
  display: {
    label: "Select Issue Status",
    description: "Choose an Acme issue status: To Do, In Progress, Done, or Canceled.",
  },
  dataSourceType: "picklist",
  inputs: {},
  perform: async () => ({
    result: issueStatusChoices.map(({ label, value }) => ({ key: value, label })),
  }),
  examplePayload: {
    result: issueStatusChoices.map(({ label, value }) => ({ key: value, label })),
  },
});

export default { selectContact, selectIssue, selectIssueStatus };
