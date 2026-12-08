import { exampleContact, exampleIssue } from "../examples";
import { CONTACT_EVENTS, ISSUE_EVENTS } from "../types";
import { acmeEventTrigger } from "./acmeEventTrigger";

export const contactEvents = acmeEventTrigger({
  resource: "contact",
  label: "Contact Events",
  description:
    "Start this flow when a contact is created, updated, or deleted in Acme. The contact is in body.data.contact.",
  events: CONTACT_EVENTS,
  example: exampleContact,
});

export const issueEvents = acmeEventTrigger({
  resource: "issue",
  label: "Issue Events",
  description:
    "Start this flow when an issue is created, updated, or deleted in Acme. The issue is in body.data.issue.",
  events: ISSUE_EVENTS,
  example: exampleIssue,
});

export default { contactEvents, issueEvents };
