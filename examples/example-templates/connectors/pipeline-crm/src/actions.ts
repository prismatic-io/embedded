/** Pipeline CRM actions. */

import { action, input } from "@prismatic-io/spectral";
import { createCrmClient } from "./client";
import { exampleCrmContact } from "./examples";
import { connectionInput, contactFields, contactIdInput, optionalString } from "./inputs";

const requireEmail = (email: string) => {
  if (!email) throw new Error("Enter the contact's email address.");
  return email;
};

export const searchContacts = action({
  display: {
    label: "Search Contacts",
    description: "Find Pipeline CRM contacts by name, company, or email address.",
  },
  inputs: {
    connection: connectionInput,
    query: input({
      label: "Search Text",
      type: "string",
      required: false,
      example: "lovelace",
      comments: "Return contacts that contain this text. Leave blank to list all contacts.",
      clean: optionalString,
    }),
    email: input({
      label: "Email",
      type: "string",
      required: false,
      example: "ada@example.com",
      comments: "Only return the contact with this email address.",
      clean: optionalString,
    }),
  },
  perform: async (_context, { connection, query, email }) => ({
    data: await createCrmClient(connection).searchContacts({ query, email }),
  }),
  examplePayload: { data: [exampleCrmContact] },
});

export const getContact = action({
  display: {
    label: "Get Contact",
    description: "Get one Pipeline CRM contact by its ID.",
  },
  inputs: { connection: connectionInput, contactId: contactIdInput },
  perform: async (_context, { connection, contactId }) => ({
    data: await createCrmClient(connection).getContact(contactId),
  }),
  examplePayload: { data: exampleCrmContact },
});

export const createContact = action({
  display: {
    label: "Create Contact",
    description: "Create a contact in Pipeline CRM. Email is required.",
  },
  inputs: { connection: connectionInput, ...contactFields },
  perform: async (_context, { connection, email, ...fields }) => ({
    data: await createCrmClient(connection).createContact({
      email: requireEmail(email),
      ...fields,
    }),
  }),
  examplePayload: { data: exampleCrmContact },
});

export const upsertContact = action({
  display: {
    label: "Create or Update Contact",
    description:
      "Update the Pipeline CRM contact with this email address, or create one if none exists. Blank fields are left unchanged.",
  },
  inputs: { connection: connectionInput, ...contactFields },
  perform: async (_context, { connection, email, ...fields }) => ({
    data: await createCrmClient(connection).upsertContactByEmail({
      email: requireEmail(email),
      ...fields,
    }),
  }),
  examplePayload: { data: { result: "updated" as const, contact: exampleCrmContact } },
});

export default { searchContacts, getContact, upsertContact, createContact };
