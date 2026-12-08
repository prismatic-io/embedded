import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import { signPayload } from "../src/webhooks.ts";
import { createTestApp, startRecorder } from "./helpers.ts";

/** What a receiver does: recompute the HMAC of the raw body and compare. */
const verify = (
  secret: string,
  body: string,
  header: string | string[] | undefined,
) =>
  header ===
  `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

async function setup(respond?: Parameters<typeof startRecorder>[0]) {
  const t = createTestApp();
  const { cookie, json: me } = await t.login("hooks@example.com");
  const recorder = await startRecorder(respond);
  const call = (method: string, path: string, body?: unknown) =>
    t.request(method, path, { cookie, body });
  return { ...t, me, call, recorder };
}

describe("webhooks", () => {
  it("signs payloads with HMAC-SHA256", () => {
    assert.equal(
      signPayload("whsec_test", '{"a":1}'),
      `sha256=${createHmac("sha256", "whsec_test").update('{"a":1}').digest("hex")}`,
    );
  });

  it("manages subscriptions and returns the secret only on create", async () => {
    const { call, recorder, deps } = await setup();
    const created = await call("POST", "/api/webhooks", {
      url: `${recorder.url}/hook`,
      events: ["issue.created", "issue.created", "contact.deleted"],
      description: "Test hook",
    });
    assert.equal(created.status, 201);
    assert.match(created.json.id, /^whk_[a-z2-7]{20}$/);
    assert.match(created.json.secret, /^whsec_[a-z2-7]{32}$/);
    assert.deepEqual(created.json.events, ["issue.created", "contact.deleted"]);

    const list = await call("GET", "/api/webhooks");
    assert.equal(list.json.data.length, 1);
    assert.equal(list.json.data[0].secret, undefined);
    assert.equal(list.json.data[0].description, "Test hook");

    const invalid = await call("POST", "/api/webhooks", {
      url: "ftp://x",
      events: ["nope"],
    });
    assert.equal(invalid.status, 422);
    assert.ok(invalid.json.error.fields.url);
    assert.ok(invalid.json.error.fields["events.0"]);
    assert.equal(
      (await call("POST", "/api/webhooks", { url: recorder.url, events: [] }))
        .status,
      422,
    );

    assert.equal(
      (await call("DELETE", `/api/webhooks/${created.json.id}`)).status,
      204,
    );
    assert.equal((await call("GET", "/api/webhooks")).json.data.length, 0);
    await deps.webhooks.idle();
    await recorder.close();
  });

  it("delivers signed events for matching subscriptions", async () => {
    const { call, recorder, deps, me } = await setup();
    const issuesOnly = (
      await call("POST", "/api/webhooks", {
        url: `${recorder.url}/issues`,
        events: ["issue.created", "issue.updated"],
      })
    ).json;
    const everything = (
      await call("POST", "/api/webhooks", {
        url: `${recorder.url}/all`,
        events: ["*"],
      })
    ).json;

    const issue = (await call("POST", "/api/issues", { title: "Hooked" })).json;
    await call("PATCH", `/api/issues/${issue.key}`, { status: "done" });
    const contact = (
      await call("POST", "/api/contacts", {
        lastName: "Z",
        email: "z@example.com",
      })
    ).json;
    await call("DELETE", `/api/contacts/${contact.id}`);
    await deps.webhooks.idle();

    const toIssues = recorder.received.filter((r) => r.url === "/issues");
    const toAll = recorder.received.filter((r) => r.url === "/all");
    assert.equal(toIssues.length, 2);
    assert.equal(toAll.length, 4);

    for (const request of toIssues) {
      assert.ok(
        verify(
          issuesOnly.secret,
          request.body,
          request.headers["x-acme-signature"],
        ),
      );
      assert.equal(request.headers["content-type"], "application/json");
      assert.equal(request.headers["user-agent"], "Acme-Webhooks/1.0");
    }
    for (const request of toAll) {
      assert.ok(
        verify(
          everything.secret,
          request.body,
          request.headers["x-acme-signature"],
        ),
      );
    }

    // Deliveries run in parallel, so they may arrive in any order.
    const byEvent = (requests: typeof toAll, event: string) => {
      const found = requests.find((r) => r.headers["x-acme-event"] === event);
      assert.ok(found, event);
      return found;
    };
    const updatedRequest = byEvent(toIssues, "issue.updated");
    const updated = JSON.parse(updatedRequest.body);
    assert.equal(updated.event, "issue.updated");
    assert.equal(updatedRequest.headers["x-acme-delivery"], updated.id);
    assert.match(updated.id, /^dlv_/);
    assert.equal(updated.tenantId, me.tenant.id);
    assert.equal(updated.data.status, "done");
    assert.equal(updated.previous.status, "todo");
    assert.ok(!Number.isNaN(Date.parse(updated.occurredAt)));

    const created = JSON.parse(byEvent(toIssues, "issue.created").body);
    assert.equal("previous" in created, false);

    const deleted = JSON.parse(byEvent(toAll, "contact.deleted").body);
    assert.equal(deleted.event, "contact.deleted");
    assert.equal(deleted.data.id, contact.id);

    const deliveries = (await call("GET", "/api/webhooks/deliveries")).json
      .data;
    assert.equal(deliveries.length, 6);
    assert.ok(
      deliveries.every(
        (d: { status: string; attempts: number }) =>
          d.status === "succeeded" && d.attempts === 1,
      ),
    );
    assert.equal(deliveries[0].responseStatus, 200);
    await recorder.close();
  });

  it("retries failures and records the outcome", async () => {
    // Fail the first two requests, then succeed.
    const { call, recorder, deps } = await setup((n) => (n <= 2 ? 500 : 204));
    await call("POST", "/api/webhooks", {
      url: recorder.url,
      events: ["contact.created"],
    });
    await call("POST", "/api/contacts", {
      lastName: "Retry",
      email: "retry@example.com",
    });
    await deps.webhooks.idle();

    assert.equal(recorder.received.length, 3);
    const ids = new Set(
      recorder.received.map((r) => r.headers["x-acme-delivery"]),
    );
    assert.equal(ids.size, 1, "every attempt is the same delivery");
    const [delivery] = (await call("GET", "/api/webhooks/deliveries")).json
      .data;
    assert.equal(delivery.status, "succeeded");
    assert.equal(delivery.attempts, 3);
    assert.equal(delivery.responseStatus, 204);
    assert.equal(delivery.error, null);
    await recorder.close();
  });

  it("gives up after 3 attempts", async () => {
    const { call, recorder, deps } = await setup(() => 503);
    await call("POST", "/api/webhooks", {
      url: recorder.url,
      events: ["issue.deleted"],
    });
    await call("DELETE", "/api/issues/ACME-1");
    await deps.webhooks.idle();

    assert.equal(recorder.received.length, 3);
    const [delivery] = (await call("GET", "/api/webhooks/deliveries")).json
      .data;
    assert.equal(delivery.status, "failed");
    assert.equal(delivery.attempts, 3);
    assert.equal(delivery.responseStatus, 503);
    assert.match(delivery.error, /503/);
    await recorder.close();
  });

  it("records network errors", async () => {
    const { call, deps, recorder } = await setup();
    await recorder.close();
    // Nothing listens on port 9 (discard).
    await call("POST", "/api/webhooks", {
      url: "http://127.0.0.1:9/",
      events: ["*"],
    });
    await call("POST", "/api/issues", { title: "Nobody home" });
    await deps.webhooks.idle();
    const [delivery] = (await call("GET", "/api/webhooks/deliveries")).json
      .data;
    assert.equal(delivery.status, "failed");
    assert.equal(delivery.responseStatus, null);
    assert.ok(delivery.error);
  });

  it("doesn't block the API response on delivery", async () => {
    const { call, recorder, deps } = await setup();
    await call("POST", "/api/webhooks", { url: recorder.url, events: ["*"] });
    await call("POST", "/api/issues", { title: "Fast" });
    // The request has returned, but nothing has been sent yet.
    assert.equal(recorder.received.length, 0);
    await deps.webhooks.idle();
    assert.equal(recorder.received.length, 1);
    await recorder.close();
  });

  it("sends a test ping", async () => {
    const { call, recorder, deps } = await setup();
    const hook = (
      await call("POST", "/api/webhooks", {
        url: recorder.url,
        events: ["issue.created"],
      })
    ).json;
    const ping = await call("POST", `/api/webhooks/${hook.id}/test`);
    assert.equal(ping.status, 200);
    assert.equal(ping.json.event, "ping");
    assert.equal(ping.json.status, "pending");
    assert.equal(ping.json.url, recorder.url);
    await deps.webhooks.idle();
    assert.equal(recorder.received[0].headers["x-acme-event"], "ping");
    assert.ok(
      verify(
        hook.secret,
        recorder.received[0].body,
        recorder.received[0].headers["x-acme-signature"],
      ),
    );
    assert.equal(
      (await call("GET", "/api/webhooks/deliveries")).json.data[0].status,
      "succeeded",
    );
    await recorder.close();
  });

  it("keeps only the latest 200 deliveries per tenant", async () => {
    const { call, deps, recorder } = await setup();
    const hook = (
      await call("POST", "/api/webhooks", { url: recorder.url, events: ["*"] })
    ).json;
    for (let i = 0; i < 205; i++)
      await call("POST", `/api/webhooks/${hook.id}/test`);
    await deps.webhooks.idle();
    const count = deps.db
      .prepare("SELECT COUNT(*) AS n FROM webhook_deliveries")
      .get();
    assert.equal(count?.n, 200);
    await recorder.close();
  });
});
