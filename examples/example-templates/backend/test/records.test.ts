import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createTestApp } from "./helpers.ts";

async function signedIn(email = "owner@example.com") {
  const t = createTestApp();
  const { cookie, json: me } = await t.login(email);
  const call = (method: string, path: string, body?: unknown) =>
    t.request(method, path, { cookie, body });
  return { ...t, cookie, me, call };
}

describe("contacts", () => {
  it("creates, reads, updates, lists, and deletes", async () => {
    const { call } = await signedIn();

    const created = await call("POST", "/api/contacts", {
      firstName: "Ada",
      lastName: "Lovelace",
      email: "ada@analytical.example",
      company: "Analytical Engines",
      phone: "",
    });
    assert.equal(created.status, 201);
    const contact = created.json;
    assert.match(contact.id, /^con_[a-z2-7]{20}$/);
    assert.equal(contact.status, "lead");
    assert.equal(contact.phone, null);
    assert.equal(contact.title, null);
    assert.equal(contact.createdAt, contact.updatedAt);

    const read = await call("GET", `/api/contacts/${contact.id}`);
    assert.deepEqual(read.json, contact);

    const updated = await call("PATCH", `/api/contacts/${contact.id}`, {
      status: "customer",
      title: "Countess",
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.status, "customer");
    assert.equal(updated.json.title, "Countess");
    assert.equal(updated.json.lastName, "Lovelace");

    const list = await call("GET", "/api/contacts?search=lovelace");
    assert.equal(list.json.total, 1);
    assert.equal(list.json.data[0].id, contact.id);

    // Newest first.
    const all = await call("GET", "/api/contacts");
    assert.equal(all.json.data[0].id, contact.id);
    assert.equal(all.json.total, 13);

    assert.equal(
      (await call("DELETE", `/api/contacts/${contact.id}`)).status,
      204,
    );
    assert.equal(
      (await call("GET", `/api/contacts/${contact.id}`)).status,
      404,
    );
    assert.equal(
      (await call("DELETE", `/api/contacts/${contact.id}`)).status,
      404,
    );
  });

  it("returns 422 with field errors for invalid input", async () => {
    const { call } = await signedIn();
    const missing = await call("POST", "/api/contacts", { firstName: "No" });
    assert.equal(missing.status, 422);
    assert.equal(missing.json.error.code, "validation_failed");
    assert.ok(missing.json.error.fields.lastName);
    assert.ok(missing.json.error.fields.email);

    const bad = await call("POST", "/api/contacts", {
      lastName: "X",
      email: "nope",
      status: "vip",
    });
    assert.equal(bad.status, 422);
    assert.deepEqual(Object.keys(bad.json.error.fields).sort(), [
      "email",
      "status",
    ]);

    const contacts = await call("GET", "/api/contacts?limit=1");
    const id = contacts.json.data[0].id;
    const emptied = await call("PATCH", `/api/contacts/${id}`, {
      lastName: " ",
    });
    assert.equal(emptied.status, 422);
  });

  it("pages lists and clamps the limit", async () => {
    const { call } = await signedIn();
    const page = await call("GET", "/api/contacts?limit=5&offset=10");
    assert.equal(page.json.data.length, 2);
    assert.equal(page.json.limit, 5);
    assert.equal(page.json.offset, 10);
    assert.equal(page.json.total, 12);

    const huge = await call("GET", "/api/contacts?limit=5000");
    assert.equal(huge.json.limit, 200);
    assert.equal((await call("GET", "/api/contacts?offset=-1")).status, 422);
  });
});

describe("issues", () => {
  it("numbers issues per tenant and finds them by key", async () => {
    const { call } = await signedIn();

    const created = await call("POST", "/api/issues", {
      title: "Printer on fire",
    });
    assert.equal(created.status, 201);
    const issue = created.json;
    // 15 seeded issues, so this is the 16th.
    assert.equal(issue.key, "ACME-16");
    assert.match(issue.id, /^iss_[a-z2-7]{20}$/);
    assert.equal(issue.status, "todo");
    assert.equal(issue.priority, "none");
    assert.equal(issue.description, "");
    assert.equal(issue.assigneeEmail, null);
    assert.equal(issue.contactId, null);

    const second = await call("POST", "/api/issues", { title: "Again" });
    assert.equal(second.json.key, "ACME-17");

    assert.deepEqual((await call("GET", "/api/issues/ACME-16")).json, issue);
    assert.deepEqual((await call("GET", "/api/issues/acme-16")).json, issue);
    assert.deepEqual(
      (await call("GET", `/api/issues/${issue.id}`)).json,
      issue,
    );

    const updated = await call("PATCH", "/api/issues/ACME-16", {
      status: "in_progress",
      priority: "urgent",
      assigneeEmail: "owner@example.com",
    });
    assert.equal(updated.json.status, "in_progress");
    assert.equal(updated.json.key, "ACME-16");

    const filtered = await call(
      "GET",
      "/api/issues?priority=urgent&status=in_progress&search=printer",
    );
    assert.equal(filtered.json.total, 1);
    assert.equal(filtered.json.data[0].key, "ACME-16");

    assert.equal((await call("DELETE", "/api/issues/ACME-16")).status, 204);
    assert.equal((await call("GET", "/api/issues/ACME-16")).status, 404);

    // Deleting doesn't reuse numbers.
    assert.equal(
      (await call("POST", "/api/issues", { title: "Third" })).json.key,
      "ACME-18",
    );
  });

  it("starts each tenant's sequence at 1", async () => {
    const { call } = await signedIn();
    const keys = (await call("GET", "/api/issues?limit=200")).json.data.map(
      (i: { key: string }) => i.key,
    );
    assert.deepEqual(
      [...keys].sort(
        (a: string, b: string) =>
          Number(a.split("-")[1]) - Number(b.split("-")[1]),
      ),
      Array.from({ length: 15 }, (_, i) => `ACME-${i + 1}`),
    );
  });

  it("validates fields, filters, and the reporting contact", async () => {
    const { call } = await signedIn();
    const bad = await call("POST", "/api/issues", {
      title: "",
      status: "blocked",
      priority: "p0",
      assigneeEmail: "nope",
    });
    assert.equal(bad.status, 422);
    assert.deepEqual(Object.keys(bad.json.error.fields).sort(), [
      "assigneeEmail",
      "priority",
      "status",
      "title",
    ]);

    const noContact = await call("POST", "/api/issues", {
      title: "X",
      contactId: "con_missing",
    });
    assert.equal(noContact.status, 422);
    assert.ok(noContact.json.error.fields.contactId);

    assert.equal((await call("GET", "/api/issues?status=blocked")).status, 422);
  });

  it("clears the reporter when the contact is deleted", async () => {
    const { call } = await signedIn();
    const contact = (
      await call("POST", "/api/contacts", {
        lastName: "R",
        email: "r@example.com",
      })
    ).json;
    const issue = (
      await call("POST", "/api/issues", { title: "Y", contactId: contact.id })
    ).json;
    assert.equal(issue.contactId, contact.id);
    await call("DELETE", `/api/contacts/${contact.id}`);
    assert.equal(
      (await call("GET", `/api/issues/${issue.key}`)).json.contactId,
      null,
    );
  });
});

describe("tenant isolation", () => {
  it("keeps each tenant's records and webhooks to itself", async () => {
    const t = createTestApp();
    const alice = await t.login("alice@one.example");
    const bob = await t.login("bob@two.example");
    assert.notEqual(alice.json.tenant.id, bob.json.tenant.id);

    const aliceContact = (
      await t.request("POST", "/api/contacts", {
        cookie: alice.cookie,
        body: { lastName: "Secret", email: "secret@one.example" },
      })
    ).json;
    const aliceIssue = (
      await t.request("POST", "/api/issues", {
        cookie: alice.cookie,
        body: { title: "Private" },
      })
    ).json;
    const aliceHook = (
      await t.request("POST", "/api/webhooks", {
        cookie: alice.cookie,
        body: { url: "http://127.0.0.1:9/hook", events: ["*"] },
      })
    ).json;

    const asBob = (method: string, path: string, body?: unknown) =>
      t.request(method, path, {
        headers: { Authorization: `Bearer ${bob.json.tenant.apiKey}` },
        body,
      });

    assert.equal(
      (await asBob("GET", `/api/contacts/${aliceContact.id}`)).status,
      404,
    );
    assert.equal(
      (
        await asBob("PATCH", `/api/contacts/${aliceContact.id}`, {
          lastName: "Mine",
        })
      ).status,
      404,
    );
    assert.equal(
      (await asBob("DELETE", `/api/contacts/${aliceContact.id}`)).status,
      404,
    );
    assert.equal(
      (await asBob("GET", `/api/issues/${aliceIssue.id}`)).status,
      404,
    );
    assert.equal(
      (await asBob("DELETE", `/api/webhooks/${aliceHook.id}`)).status,
      404,
    );
    assert.equal(
      (await asBob("POST", `/api/webhooks/${aliceHook.id}/test`)).status,
      404,
    );
    assert.equal(
      (await asBob("GET", "/api/contacts?search=secret")).json.total,
      0,
    );
    assert.equal((await asBob("GET", "/api/webhooks")).json.data.length, 0);
    // Bob's issue keys are his own sequence.
    assert.equal(
      (await asBob("POST", "/api/issues", { title: "Mine" })).json.key,
      "ACME-16",
    );
    // An issue in Bob's tenant can't point at Alice's contact.
    assert.equal(
      (
        await asBob("POST", "/api/issues", {
          title: "X",
          contactId: aliceContact.id,
        })
      ).status,
      422,
    );
    t.deps.webhooks.close();
  });
});

describe("misc routes", () => {
  it("serves health and JSON 404s", async () => {
    const { request } = createTestApp();
    assert.deepEqual((await request("GET", "/api/health")).json, { ok: true });
    const missing = await request("GET", "/api/nope");
    assert.equal(missing.status, 404);
    assert.equal(missing.json.error.code, "not_found");
  });
});
