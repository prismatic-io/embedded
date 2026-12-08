import { createConnection, createHarness } from "@prismatic-io/spectral/testing";
import { acmeConnection } from "./connections";
import { exampleContact } from "./examples";
import myComponent from "./index";
import { type MockAcmeApi, startMockAcmeApi } from "./test/mockAcmeApi";

const harness = createHarness(myComponent);
let api: MockAcmeApi;
let connection: ReturnType<typeof createConnection>;

beforeEach(async () => {
  api = await startMockAcmeApi();
  connection = createConnection(acmeConnection, { baseUrl: api.baseUrl, apiKey: "acme_tk_test" });
});
afterEach(() => api.close());

describe("contact actions", () => {
  test("create, get, update, and delete a contact", async () => {
    // The harness fills unset inputs with their defaults, as the workflow builder does.
    const created = await harness.action("createContact", {
      connection,
      firstName: "Grace",
      lastName: "Hopper",
      email: "grace@example.com",
      phone: "",
    });
    expect(api.requests[0]).toMatchObject({ method: "POST", path: "/api/contacts" });
    // Blank inputs are left out of the request; the status input's default is sent.
    expect(api.requests[0].body).toEqual({
      firstName: "Grace",
      lastName: "Hopper",
      email: "grace@example.com",
      status: "lead",
    });
    const id = (created?.data as { id: string }).id;
    expect(created?.data).toMatchObject({ id, lastName: "Hopper", status: "lead" });

    const fetched = await harness.action("getContact", { connection, contactId: id });
    expect(fetched?.data).toMatchObject({ id, email: "grace@example.com" });

    const updated = await harness.action("updateContact", {
      connection,
      contactId: id,
      status: "customer",
    });
    expect(api.requests[2]).toMatchObject({ method: "PATCH", path: `/api/contacts/${id}` });
    expect(api.requests[2].body).toEqual({ status: "customer" });
    expect(updated?.data).toMatchObject({ id, status: "customer", firstName: "Grace" });

    const deleted = await harness.action("deleteContact", { connection, contactId: id });
    expect(api.requests[3]).toMatchObject({ method: "DELETE", path: `/api/contacts/${id}` });
    expect(deleted?.data).toEqual({ deleted: true, id });
    expect(api.contacts.has(id)).toBe(false);
  });

  test("list contacts returns the API's list response", async () => {
    const result = await harness.action("listContacts", { connection, search: "ada" });
    expect(api.requests[0].query.get("search")).toBe("ada");
    expect(api.requests[0].query.get("limit")).toBe("50");
    expect(result?.data).toEqual({ data: [exampleContact], total: 1, limit: 50, offset: 0 });
  });

  test("reports validation errors with the field that failed", async () => {
    await expect(
      harness.action("createContact", { connection, email: "grace@example.com" }),
    ).rejects.toThrow(
      "Acme API error 422 validation_failed: Invalid contact (lastName: is required)",
    );
  });

  test("rejects a status that isn't one of the choices", async () => {
    await expect(
      harness.action("createContact", {
        connection,
        lastName: "Hopper",
        email: "grace@example.com",
        status: "vip",
      }),
    ).rejects.toThrow('Status must be one of: lead, customer, churned. Received "vip".');
    expect(api.requests).toHaveLength(0);
  });
});
