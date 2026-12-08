import { flow } from "@prismatic-io/spectral";
import {
  type Contact,
  subscribeFlow,
  unsubscribeFlow,
  verifyAcmeSignature,
  type WebhookEvent,
} from "./acme";
import { pipelineCrmApi, searchContacts, upsertContact } from "./pipeline-crm";

/** The Acme events that create or update a Pipeline CRM contact. */
const CONTACT_EVENTS = ["contact.created", "contact.updated"];

export const syncContactsToPipelineCrm = flow({
  name: "Sync Contacts to Pipeline CRM",
  stableKey: "sync-contacts-to-pipeline-crm",
  description:
    "Creates or updates a Pipeline CRM contact, matched by email, when an Acme contact changes",
  /** On deploy, subscribe this flow's webhook URL to Acme's contact events; on delete, remove it. */
  webhookLifecycleHandlers: {
    create: async (context) => subscribeFlow(context, CONTACT_EVENTS, "Pipeline CRM Contacts"),
    delete: async (context) => unsubscribeFlow(context),
  },
  onTrigger: async (context, payload) => {
    verifyAcmeSignature(context, payload);
    return { payload };
  },
  onExecution: async (context, params) => {
    const event = params.onTrigger.results.body.data as WebhookEvent<Contact>;
    if (!CONTACT_EVENTS.includes(event?.event)) {
      context.logger.info(`Skipped ${event?.event}: not a contact change.`);
      return { data: { synced: null } };
    }
    if (!event.data.email) {
      context.logger.warn(`Skipped contact ${event.data.id}: Pipeline CRM matches by email.`);
      return { data: { synced: null } };
    }

    const api = pipelineCrmApi(context.connections?.instance?.pipelineCrm);
    const { contact, created } = await upsertContact(api, event.data);
    context.logger.info(`${created ? "Created" : "Updated"} ${contact.email} in Pipeline CRM`);
    return { data: { synced: { id: contact.id, email: contact.email, created } } };
  },
});

/**
 * A tool for AI agents, such as Acme's assistant: Prismatic's MCP flow server
 * offers it to agents acting for this customer. The invocation schema tells
 * the agent what the tool does and what to send.
 */
export const searchPipelineCrmContacts = flow({
  name: "Search Pipeline CRM Contacts",
  stableKey: "search-pipeline-crm-contacts",
  description: "Search contacts in the customer's Pipeline CRM account",
  isAgentFlow: true,
  isSynchronous: true,
  schemas: {
    invoke: {
      title: "search-pipeline-crm-contacts",
      $comment:
        "Search contacts in the customer's Pipeline CRM account by name, email, or company.",
      properties: {
        query: { type: "string", description: "Text to search for, such as a name or email" },
      },
      required: ["query"],
    },
  },
  onExecution: async (context, params) => {
    const { query } = (params.onTrigger.results.body.data ?? {}) as { query?: string };
    if (!query) throw new Error("Send the text to search for as `query`.");

    const api = pipelineCrmApi(context.connections?.instance?.pipelineCrm);
    const contacts = await searchContacts(api, { query });
    return { data: { contacts } };
  },
});

export default [syncContactsToPipelineCrm, searchPipelineCrmContacts];
