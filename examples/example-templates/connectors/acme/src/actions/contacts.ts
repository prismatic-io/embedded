/** Actions for Acme contacts. */

import { action } from "@prismatic-io/spectral";
import { createAcmeClient } from "../client";
import { exampleContact, exampleContactList } from "../examples";
import {
  connectionInput,
  contactFields,
  contactIdInput,
  limitInput,
  offsetInput,
  searchInput,
} from "../inputs";

export const listContacts = action({
  display: {
    label: "List Contacts",
    description:
      "List contacts in Acme, newest first. Optionally filter by search text and page through results.",
  },
  inputs: {
    connection: connectionInput,
    search: searchInput,
    limit: limitInput,
    offset: offsetInput,
  },
  perform: async (_context, { connection, search, limit, offset }) => {
    const acme = createAcmeClient(connection);
    return { data: await acme.listContacts({ search, limit, offset }) };
  },
  examplePayload: { data: exampleContactList },
});

export const getContact = action({
  display: {
    label: "Get Contact",
    description: "Get one Acme contact by its ID.",
  },
  inputs: {
    connection: connectionInput,
    contactId: contactIdInput,
  },
  perform: async (_context, { connection, contactId }) => {
    const acme = createAcmeClient(connection);
    return { data: await acme.getContact(contactId) };
  },
  examplePayload: { data: exampleContact },
});

export const createContact = action({
  display: {
    label: "Create Contact",
    description: "Create a contact in Acme. Last name and email are required.",
  },
  inputs: {
    connection: connectionInput,
    ...contactFields("create"),
  },
  perform: async (_context, { connection, ...fields }) => {
    const acme = createAcmeClient(connection);
    return { data: await acme.createContact(fields) };
  },
  examplePayload: { data: exampleContact },
});

export const updateContact = action({
  display: {
    label: "Update Contact",
    description: "Update an Acme contact. Only the fields you fill in are changed.",
  },
  inputs: {
    connection: connectionInput,
    contactId: contactIdInput,
    ...contactFields("update"),
  },
  perform: async (_context, { connection, contactId, ...fields }) => {
    const acme = createAcmeClient(connection);
    return { data: await acme.updateContact(contactId, fields) };
  },
  examplePayload: { data: exampleContact },
});

export const deleteContact = action({
  display: {
    label: "Delete Contact",
    description: "Permanently delete an Acme contact.",
  },
  inputs: {
    connection: connectionInput,
    contactId: contactIdInput,
  },
  perform: async (_context, { connection, contactId }) => {
    const acme = createAcmeClient(connection);
    await acme.deleteContact(contactId);
    return { data: { deleted: true, id: contactId } };
  },
  examplePayload: { data: { deleted: true, id: exampleContact.id } },
});

export default { listContacts, getContact, createContact, updateContact, deleteContact };
