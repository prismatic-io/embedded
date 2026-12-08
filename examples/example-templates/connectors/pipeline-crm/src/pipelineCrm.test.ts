import { createConnection, createHarness } from "@prismatic-io/spectral/testing";
import { crmApiUrl } from "./client";
import { pipelineCrmOAuth } from "./connections";
import { exampleCrmContact } from "./examples";
import myComponent from "./index";
import { type MockServer, startMockServer } from "./test/mockServer";
import type { CrmContact } from "./types";

const harness = createHarness(myComponent);
let server: MockServer;
let contacts: Map<string, CrmContact>;
let connection: ReturnType<typeof createConnection>;

beforeEach(async () => {
  contacts = new Map([[exampleCrmContact.id, { ...exampleCrmContact }]]);
  let seq = 0;
  server = await startMockServer((req) => {
    if (req.headers.authorization !== "Bearer access-123") {
      return { status: 401, body: { error: { message: "Invalid access token" } } };
    }
    const [, , , , resource, id] = req.path.split("/"); // /mock/crm/api/contacts/:id
    if (resource !== "contacts") return { status: 404, body: { error: { message: "Not found" } } };
    const now = new Date().toISOString();
    if (!id && req.method === "GET") {
      const email = req.query.get("email")?.toLowerCase();
      const query = req.query.get("query")?.toLowerCase();
      const data = [...contacts.values()].filter(
        (c) =>
          (!email || c.email.toLowerCase() === email) &&
          (!query || JSON.stringify(c).toLowerCase().includes(query)),
      );
      return { status: 200, body: { data } };
    }
    if (!id && req.method === "POST") {
      const contact: CrmContact = {
        ...exampleCrmContact,
        firstName: null,
        lastName: null,
        phone: null,
        company: null,
        jobTitle: null,
        lifecycleStage: null,
        ...req.body,
        id: `ct_${++seq}`,
        source: "Synced from Acme",
        createdAt: now,
        updatedAt: now,
      };
      contacts.set(contact.id, contact);
      return { status: 201, body: contact };
    }
    const contact = contacts.get(id);
    if (!contact) return { status: 404, body: { error: { message: "Contact not found" } } };
    if (req.method === "GET") return { status: 200, body: contact };
    if (req.method === "PATCH") {
      const updated = { ...contact, ...req.body, updatedAt: now };
      contacts.set(id, updated);
      return { status: 200, body: updated };
    }
    return { status: 404, body: { error: { message: "Not found" } } };
  });
  connection = createConnection(
    pipelineCrmOAuth,
    {
      authorizeUrl: `${server.origin}/mock/crm/oauth/authorize`,
      tokenUrl: `${server.origin}/mock/crm/oauth/token`,
      scopes: "contacts:read contacts:write",
      clientId: "acme-demo-client",
      clientSecret: "acme-demo-secret",
    },
    { access_token: "access-123", refresh_token: "refresh-123", token_type: "Bearer" },
  );
});
afterEach(() => server.close());

test("derives the API URL from the token URL", () => {
  expect(crmApiUrl(connection)).toBe(`${server.origin}/mock/crm/api`);
});

test("searchContacts sends query and email, with the bearer token", async () => {
  const result = await harness.action("searchContacts", { connection, query: "lovelace" });
  expect(server.requests[0].headers.authorization).toBe("Bearer access-123");
  expect(server.requests[0].query.get("query")).toBe("lovelace");
  expect(server.requests[0].query.has("email")).toBe(false);
  expect(result?.data).toEqual([exampleCrmContact]);
});

test("getContact returns one contact, and explains a missing one", async () => {
  const result = await harness.action("getContact", {
    connection,
    contactId: exampleCrmContact.id,
  });
  expect(result?.data).toEqual(exampleCrmContact);
  await expect(harness.action("getContact", { connection, contactId: "ct_nope" })).rejects.toThrow(
    "Pipeline CRM API error 404: Contact not found.",
  );
});

test("createContact sends only filled-in fields", async () => {
  const result = await harness.action("createContact", {
    connection,
    email: "grace@example.com",
    firstName: "Grace",
    lastName: "Hopper",
  });
  expect(server.requests[0]).toMatchObject({ method: "POST", path: "/mock/crm/api/contacts" });
  expect(server.requests[0].body).toEqual({
    email: "grace@example.com",
    firstName: "Grace",
    lastName: "Hopper",
  });
  expect(result?.data).toMatchObject({ id: "ct_1", source: "Synced from Acme" });
});

test("upsertContact updates the contact with a matching email", async () => {
  const result = await harness.action("upsertContact", {
    connection,
    email: "ADA@example.com",
    jobTitle: "CTO",
  });
  expect(server.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
    "GET /mock/crm/api/contacts",
    `PATCH /mock/crm/api/contacts/${exampleCrmContact.id}`,
  ]);
  expect(server.requests[0].query.get("email")).toBe("ada@example.com");
  expect(server.requests[1].body).toEqual({ jobTitle: "CTO" });
  expect(result?.data).toMatchObject({
    result: "updated",
    contact: { id: exampleCrmContact.id, jobTitle: "CTO", firstName: "Ada" },
  });
});

test("upsertContact creates a contact when none has the email", async () => {
  const result = await harness.action("upsertContact", {
    connection,
    email: "grace@example.com",
    lastName: "Hopper",
  });
  expect(server.requests.map((r) => r.method)).toEqual(["GET", "POST"]);
  expect(result?.data).toMatchObject({ result: "created", contact: { id: "ct_1" } });
});

test("upsertContact requires an email", async () => {
  await expect(harness.action("upsertContact", { connection, lastName: "X" })).rejects.toThrow(
    "Enter the contact's email address.",
  );
  expect(server.requests).toHaveLength(0);
});
