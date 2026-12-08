import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nameFromEmail } from "../src/auth.ts";
import { createTestApp } from "./helpers.ts";

describe("auth", () => {
  it("creates a tenant with seed data on first login", async () => {
    const { login, request, deps } = createTestApp();
    const response = await login("Jane.Doe@Example.com");

    assert.equal(response.status, 200);
    assert.match(
      response.headers.get("set-cookie") ?? "",
      /acme_session=.*HttpOnly.*SameSite=Lax/i,
    );
    assert.match(response.headers.get("set-cookie") ?? "", /Max-Age=2592000/);
    const me = response.json;
    assert.equal(me.user.email, "jane.doe@example.com");
    assert.equal(me.user.name, "Jane Doe");
    assert.match(me.user.id, /^usr_[a-z2-7]{20}$/);
    assert.match(me.tenant.id, /^ten_[a-z2-7]{20}$/);
    assert.match(me.tenant.apiKey, /^acme_tk_[a-z2-7]{32}$/);
    assert.equal(me.tenant.apiBaseUrl, "http://localhost:8080/api");
    assert.ok(me.tenant.name.length > 0);

    const contacts = await request("GET", "/api/contacts", {
      cookie: response.cookie,
    });
    const issues = await request("GET", "/api/issues", {
      cookie: response.cookie,
    });
    assert.equal(contacts.json.total, 12);
    assert.equal(issues.json.total, 15);
    // Seeding doesn't fire webhooks.
    assert.equal(
      deps.db.prepare("SELECT COUNT(*) AS n FROM webhook_deliveries").get()?.n,
      0,
    );
  });

  it("returns to the same tenant on a later login", async () => {
    const { login } = createTestApp();
    const first = await login("sam@example.com");
    const second = await login("SAM@example.com");
    assert.equal(second.json.tenant.id, first.json.tenant.id);
    assert.equal(second.json.user.id, first.json.user.id);
    assert.notEqual(second.cookie, first.cookie);
  });

  it("serves /api/me with the session and 401 without it", async () => {
    const { login, request } = createTestApp();
    const { cookie, json } = await login("pat@example.com");

    const me = await request("GET", "/api/me", { cookie });
    assert.equal(me.status, 200);
    assert.deepEqual(me.json, json);

    const anonymous = await request("GET", "/api/me");
    assert.equal(anonymous.status, 401);
    assert.equal(anonymous.json.error.code, "unauthorized");

    const forged = await request("GET", "/api/me", {
      cookie: "acme_session=ses_forged",
    });
    assert.equal(forged.status, 401);
  });

  it("logs out", async () => {
    const { login, request } = createTestApp();
    const { cookie } = await login("lee@example.com");
    const logout = await request("POST", "/api/auth/logout", { cookie });
    assert.equal(logout.status, 204);
    assert.equal((await request("GET", "/api/me", { cookie })).status, 401);
  });

  it("validates the login body", async () => {
    const { request } = createTestApp();
    const invalid = await request("POST", "/api/auth/login", {
      body: { email: "not-an-email", password: "" },
    });
    assert.equal(invalid.status, 422);
    assert.equal(invalid.json.error.code, "validation_failed");
    assert.ok(invalid.json.error.fields.email);
    assert.ok(invalid.json.error.fields.password);

    const notJson = await request("POST", "/api/auth/login", { body: "{oops" });
    assert.equal(notJson.status, 400);
    assert.equal(notJson.json.error.code, "invalid_json");
  });

  it("derives a name from the email", () => {
    assert.equal(nameFromEmail("jane.doe+demo@example.com"), "Jane Doe");
    assert.equal(nameFromEmail("sam_lee-park@example.com"), "Sam Lee Park");
  });
});

describe("machine auth", () => {
  it("accepts a tenant API key as a Bearer token", async () => {
    const { login, request } = createTestApp();
    const { json: me } = await login("ops@example.com");

    const response = await request("GET", "/api/contacts", {
      headers: { Authorization: `Bearer ${me.tenant.apiKey}` },
    });
    assert.equal(response.status, 200);
    assert.equal(response.json.total, 12);
  });

  it("rejects an unknown key or a malformed header", async () => {
    const { request } = createTestApp();
    const unknown = await request("GET", "/api/issues", {
      headers: { Authorization: "Bearer acme_tk_nope" },
    });
    assert.equal(unknown.status, 401);
    assert.equal(unknown.json.error.code, "invalid_api_key");

    const malformed = await request("GET", "/api/issues", {
      headers: { Authorization: "Basic abc" },
    });
    assert.equal(malformed.status, 401);
  });

  it("doesn't let an API key reach session-only routes", async () => {
    const { login, request } = createTestApp();
    const { json: me } = await login("ops@example.com");
    const response = await request("GET", "/api/prismatic/token", {
      headers: { Authorization: `Bearer ${me.tenant.apiKey}` },
    });
    assert.equal(response.status, 401);
  });
});
