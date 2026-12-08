import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createTestApp } from "./helpers.ts";

// biome-ignore lint/suspicious/noExplicitAny: test responses are checked field by field.
type Json = any;

const CLIENT = {
  client_id: "acme-demo-client",
  client_secret: "acme-demo-secret",
};
const REDIRECT = "https://oauth2.prismatic.io/callback";

/** Drives the browser half of OAuth: sign in, see consent, approve. Returns the code. */
async function authorize(
  app: ReturnType<typeof createTestApp>["app"],
  slug: string,
  email: string,
  scope = "",
) {
  const query = new URLSearchParams({
    ...{ client_id: CLIENT.client_id },
    redirect_uri: REDIRECT,
    state: "xyz",
    scope,
  });
  const authorizeUrl = `/mock/${slug}/oauth/authorize?${query}`;

  // Not signed in: sent to the app's sign-in page.
  const first = await app.request(authorizeUrl);
  assert.equal(first.status, 302);
  const signinUrl = first.headers.get("location") ?? "";
  assert.match(signinUrl, new RegExp(`^/mock/${slug}/signin\\?next=`));

  const signin = await app.request(`/mock/${slug}/signin`, {
    method: "POST",
    body: new URLSearchParams({
      email,
      password: "x",
      next: new URL(signinUrl, "http://h").searchParams.get("next") ?? "",
    }),
  });
  assert.equal(signin.status, 303);
  assert.equal(signin.headers.get("location"), authorizeUrl);
  const cookie = (signin.headers.get("set-cookie") ?? "").split(";")[0];
  assert.match(cookie, new RegExp(`^mock_${slug}_session=`));

  const consent = await app.request(authorizeUrl, {
    headers: { Cookie: cookie },
  });
  assert.equal(consent.status, 200);
  const page = await consent.text();
  assert.match(
    page,
    /Allow Acme to access your (Chatter|Pipeline CRM) workspace\?/,
  );

  const approve = await app.request(`/mock/${slug}/oauth/authorize`, {
    method: "POST",
    headers: { Cookie: cookie },
    body: new URLSearchParams({
      redirect_uri: REDIRECT,
      state: "xyz",
      scope: [...page.matchAll(/name="scope" value="([^"]*)"/g)][0][1],
      decision: "allow",
    }),
  });
  assert.equal(approve.status, 303);
  const location = new URL(approve.headers.get("location") ?? "");
  assert.equal(`${location.origin}${location.pathname}`, REDIRECT);
  assert.equal(location.searchParams.get("state"), "xyz");
  return { code: location.searchParams.get("code") ?? "", page, cookie };
}

async function token(
  app: ReturnType<typeof createTestApp>["app"],
  slug: string,
  body: Record<string, string>,
  json = false,
) {
  const response = await app.request(`/mock/${slug}/oauth/token`, {
    method: "POST",
    headers: json ? { "Content-Type": "application/json" } : {},
    body: json ? JSON.stringify(body) : new URLSearchParams(body),
  });
  return { status: response.status, json: (await response.json()) as Json };
}

const bearer = (accessToken: string) => ({
  headers: { Authorization: `Bearer ${accessToken}` },
});

describe("pretend apps: OAuth", () => {
  it("runs the authorization code flow, refreshes, and calls the API", async () => {
    const { app } = createTestApp();
    const { code, page } = await authorize(
      app,
      "chat",
      "kim@wayne.example",
      "channels:read chat:write bogus:scope",
    );
    assert.match(page, /channels:read/);
    assert.doesNotMatch(page, /bogus:scope/);

    const issued = await token(app, "chat", {
      ...CLIENT,
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT,
    });
    assert.equal(issued.status, 200);
    assert.equal(issued.json.token_type, "Bearer");
    assert.equal(issued.json.expires_in, 3600);
    assert.equal(issued.json.scope, "channels:read chat:write");
    assert.ok(issued.json.access_token && issued.json.refresh_token);

    // A code works once.
    const reused = await token(app, "chat", {
      ...CLIENT,
      grant_type: "authorization_code",
      code,
    });
    assert.equal(reused.status, 400);
    assert.equal(reused.json.error, "invalid_grant");

    // Refresh, with JSON and Basic auth this time.
    const basic = Buffer.from(
      `${CLIENT.client_id}:${CLIENT.client_secret}`,
    ).toString("base64");
    const refreshed = await app.request("/mock/chat/oauth/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${basic}`,
      },
      body: JSON.stringify({
        grant_type: "refresh_token",
        refresh_token: issued.json.refresh_token,
      }),
    });
    assert.equal(refreshed.status, 200);
    const refreshedJson = (await refreshed.json()) as Json;
    assert.notEqual(refreshedJson.access_token, issued.json.access_token);
    assert.equal(refreshedJson.refresh_token, issued.json.refresh_token);

    const me = await app.request(
      "/mock/chat/api/me",
      bearer(refreshedJson.access_token),
    );
    assert.equal(me.status, 200);
    assert.equal(((await me.json()) as Json).email, "kim@wayne.example");

    // The old access token still works until it expires.
    const channels = await app.request(
      "/mock/chat/api/channels",
      bearer(issued.json.access_token),
    );
    const names = ((await channels.json()) as Json).data
      .map((c: { name: string }) => c.name)
      .sort();
    assert.deepEqual(names, [
      "customer-success",
      "engineering",
      "general",
      "support",
    ]);
  });

  it("rejects a bad client secret, unknown codes, and bad grants", async () => {
    const { app } = createTestApp();
    const { code } = await authorize(app, "crm", "lee@example.com");
    const bad = await token(app, "crm", {
      ...CLIENT,
      client_secret: "nope",
      grant_type: "authorization_code",
      code,
    });
    assert.equal(bad.status, 401);
    assert.equal(bad.json.error, "invalid_client");

    assert.equal(
      (
        await token(app, "crm", {
          ...CLIENT,
          grant_type: "authorization_code",
          code: "unknown",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await token(app, "crm", {
          ...CLIENT,
          grant_type: "refresh_token",
          refresh_token: "unknown",
        })
      ).status,
      400,
    );
    assert.equal(
      (await token(app, "crm", { ...CLIENT, grant_type: "password" })).json
        .error,
      "unsupported_grant_type",
    );
    const wrongRedirect = await token(app, "crm", {
      ...CLIENT,
      grant_type: "authorization_code",
      code,
      redirect_uri: "https://evil.example",
    });
    assert.equal(wrongRedirect.status, 400);

    // A Chatter code isn't valid at Pipeline CRM.
    const chatCode = (await authorize(app, "chat", "lee@example.com")).code;
    assert.equal(
      (
        await token(app, "crm", {
          ...CLIENT,
          grant_type: "authorization_code",
          code: chatCode,
        })
      ).status,
      400,
    );
  });

  it("rejects unknown, expired, and other-app access tokens", async () => {
    const { app, deps } = createTestApp();
    const { code } = await authorize(app, "chat", "exp@example.com");
    const { json } = await token(app, "chat", {
      ...CLIENT,
      grant_type: "authorization_code",
      code,
    });

    const unknown = await app.request(
      "/mock/chat/api/channels",
      bearer("chat_at_nope"),
    );
    assert.equal(unknown.status, 401);
    assert.deepEqual(
      Object.keys(((await unknown.json()) as Json).error).sort(),
      ["code", "message"],
    );
    assert.equal((await app.request("/mock/chat/api/channels")).status, 401);
    assert.equal(
      (await app.request("/mock/crm/api/contacts", bearer(json.access_token)))
        .status,
      401,
    );

    deps.db
      .prepare("UPDATE mock_oauth_tokens SET expires_at = ? WHERE token = ?")
      .run("2000-01-01T00:00:00.000Z", json.access_token);
    const expired = await app.request(
      "/mock/chat/api/channels",
      bearer(json.access_token),
    );
    assert.equal(expired.status, 401);
    assert.equal(((await expired.json()) as Json).error.code, "invalid_token");

    // The refresh token still gets a new one.
    const refreshed = await token(app, "chat", {
      ...CLIENT,
      grant_type: "refresh_token",
      refresh_token: json.refresh_token,
    });
    assert.equal(
      (
        await app.request(
          "/mock/chat/api/channels",
          bearer(refreshed.json.access_token),
        )
      ).status,
      200,
    );
  });

  it("shows an error page for an unknown client_id and redirects deny with access_denied", async () => {
    const { app } = createTestApp();
    const bad = await app.request(
      `/mock/chat/oauth/authorize?client_id=other&redirect_uri=${encodeURIComponent(REDIRECT)}`,
    );
    assert.equal(bad.status, 400);
    const { cookie } = await authorize(app, "chat", "deny@example.com");
    const deny = await app.request("/mock/chat/oauth/authorize", {
      method: "POST",
      headers: { Cookie: cookie },
      body: new URLSearchParams({
        redirect_uri: REDIRECT,
        state: "s",
        decision: "deny",
      }),
    });
    const location = new URL(deny.headers.get("location") ?? "");
    assert.equal(location.searchParams.get("error"), "access_denied");
    assert.equal(location.searchParams.get("code"), null);
  });
});

async function accessToken(
  app: ReturnType<typeof createTestApp>["app"],
  slug: string,
  email: string,
) {
  const { code } = await authorize(app, slug, email);
  return (
    await token(app, slug, {
      ...CLIENT,
      grant_type: "authorization_code",
      code,
    })
  ).json.access_token as string;
}

describe("Chatter API", () => {
  it("posts messages by channel ID or name and lists them", async () => {
    const { app } = createTestApp();
    const at = await accessToken(app, "chat", "a@one.example");
    const call = (method: string, path: string, body?: unknown) =>
      app.request(`/mock/chat/api${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${at}`,
          "Content-Type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

    const channels = ((await (await call("GET", "/channels")).json()) as Json)
      .data;
    const support = channels.find(
      (c: { name: string }) => c.name === "support",
    );
    assert.deepEqual(Object.keys(support).sort(), ["id", "isPrivate", "name"]);

    for (const channel of [support.id, "support", "#support"]) {
      const response = await call("POST", "/messages", {
        channel,
        text: `hi via ${channel}`,
      });
      assert.equal(response.status, 201);
      const message = (await response.json()) as Json;
      assert.equal(message.channel, support.id);
      assert.ok(message.id && message.ts);
    }
    const blocks = [
      { type: "section", text: { type: "mrkdwn", text: "*ACME-1*" } },
    ];
    await call("POST", "/messages", {
      channel: "general",
      text: "with blocks",
      blocks,
    });

    const messages = (
      (await (await call("GET", "/channels/support/messages")).json()) as Json
    ).data;
    assert.equal(messages[0].text, "hi via #support");
    assert.equal(
      messages.filter((m: { author: string }) => m.author === "Acme").length,
      3,
    );

    assert.equal(
      (await call("POST", "/messages", { channel: "nope", text: "x" })).status,
      404,
    );
    const invalid = await call("POST", "/messages", { channel: "general" });
    assert.equal(invalid.status, 422);
    assert.ok(((await invalid.json()) as Json).error.fields.text);
  });

  it("keeps workspaces apart", async () => {
    const { app } = createTestApp();
    const a = await accessToken(app, "chat", "a@one.example");
    const b = await accessToken(app, "chat", "b@two.example");
    const aChannels = (
      (await (
        await app.request("/mock/chat/api/channels", bearer(a))
      ).json()) as Json
    ).data;
    const bChannels = (
      (await (
        await app.request("/mock/chat/api/channels", bearer(b))
      ).json()) as Json
    ).data;
    assert.notDeepEqual(
      aChannels.map((c: { id: string }) => c.id),
      bChannels.map((c: { id: string }) => c.id),
    );
    const response = await app.request(
      `/mock/chat/api/channels/${aChannels[0].id}/messages`,
      bearer(b),
    );
    assert.equal(response.status, 404);
  });
});

describe("Pipeline CRM API", () => {
  it("creates, finds, and updates contacts, marking them synced from Acme", async () => {
    const { app } = createTestApp();
    const at = await accessToken(app, "crm", "rep@sales.example");
    const call = (method: string, path: string, body?: unknown) =>
      app.request(`/mock/crm/api${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${at}`,
          "Content-Type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

    const seeded = ((await (await call("GET", "/contacts")).json()) as Json)
      .data;
    assert.equal(seeded.length, 8);
    assert.ok(
      seeded.every((c: { source: string }) => c.source !== "Synced from Acme"),
    );

    const created = await call("POST", "/contacts", {
      email: "Ada@Example.com",
      firstName: "Ada",
      lastName: "L",
      source: "ignored",
    });
    assert.equal(created.status, 201);
    const contact = (await created.json()) as Json;
    assert.equal(contact.email, "ada@example.com");
    assert.equal(contact.lifecycleStage, "lead");
    assert.equal(contact.source, "Synced from Acme");
    assert.deepEqual(Object.keys(contact).sort(), [
      "company",
      "createdAt",
      "email",
      "firstName",
      "id",
      "jobTitle",
      "lastName",
      "lifecycleStage",
      "phone",
      "source",
      "updatedAt",
    ]);

    const byEmail = (
      (await (
        await call("GET", "/contacts?email=ADA@example.com")
      ).json()) as Json
    ).data;
    assert.deepEqual(
      byEmail.map((c: { id: string }) => c.id),
      [contact.id],
    );
    assert.equal(
      (
        (await (
          await call("GET", "/contacts?email=ad@example.com")
        ).json()) as Json
      ).data.length,
      0,
    );
    assert.equal(
      ((await (await call("GET", "/contacts?query=ada")).json()) as Json).data
        .length,
      1,
    );

    assert.equal(
      (await call("POST", "/contacts", { email: "ada@example.com" })).status,
      409,
    );
    assert.equal(
      (await call("POST", "/contacts", { email: "x", lifecycleStage: "vip" }))
        .status,
      422,
    );

    const seededOne = seeded[0];
    const patched = (await (
      await call("PATCH", `/contacts/${seededOne.id}`, {
        lifecycleStage: "opportunity",
      })
    ).json()) as Json;
    assert.equal(patched.lifecycleStage, "opportunity");
    assert.equal(patched.source, "Synced from Acme");
    assert.equal(patched.email, seededOne.email);
    assert.deepEqual(
      (await (await call("GET", `/contacts/${seededOne.id}`)).json()) as Json,
      patched,
    );
  });

  it("keeps workspaces apart", async () => {
    const { app } = createTestApp();
    const a = await accessToken(app, "crm", "a@one.example");
    const b = await accessToken(app, "crm", "b@two.example");
    const aContact = (
      (await (
        await app.request("/mock/crm/api/contacts", bearer(a))
      ).json()) as Json
    ).data[0];
    assert.equal(
      (await app.request(`/mock/crm/api/contacts/${aContact.id}`, bearer(b)))
        .status,
      404,
    );
    const patch = await app.request(`/mock/crm/api/contacts/${aContact.id}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${b}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ firstName: "Hijack" }),
    });
    assert.equal(patch.status, 404);
    // The same email can exist in both workspaces.
    for (const accessToken of [a, b]) {
      const create = await app.request("/mock/crm/api/contacts", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email: "shared@example.com" }),
      });
      assert.equal(create.status, 201);
    }
    const bList = (
      (await (
        await app.request(
          "/mock/crm/api/contacts?email=shared@example.com",
          bearer(b),
        )
      ).json()) as Json
    ).data;
    assert.equal(bList.length, 1);
  });
});

describe("pretend apps: pages", () => {
  it("sends signed-out viewers to sign-in and renders the viewer", async () => {
    const { app } = createTestApp();
    const signedOut = await app.request("/mock/crm");
    assert.equal(signedOut.status, 302);
    assert.equal(
      signedOut.headers.get("location"),
      "/mock/crm/signin?next=%2Fmock%2Fcrm",
    );

    const { cookie } = await authorize(app, "crm", "view@example.com");
    const viewer = await app.request("/mock/crm", {
      headers: { Cookie: cookie },
    });
    assert.equal(viewer.status, 200);
    const html = await viewer.text();
    assert.match(html, /Pipeline CRM/);
    assert.match(html, /Olivia/);

    // Chatter's cookie doesn't sign you in to Pipeline CRM.
    const chat = await authorize(app, "chat", "view@example.com");
    assert.equal(
      (await app.request("/mock/crm", { headers: { Cookie: chat.cookie } }))
        .status,
      302,
    );
    const chatViewer = await app.request("/mock/chat", {
      headers: { Cookie: chat.cookie },
    });
    assert.match(await chatViewer.text(), /# general/);
  });

  it("escapes user content in pages", async () => {
    const { app } = createTestApp();
    const at = await accessToken(app, "chat", "xss@example.com");
    await app.request("/mock/chat/api/messages", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${at}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        channel: "general",
        text: "<script>alert(1)</script>",
      }),
    });
    const { cookie } = await authorize(app, "chat", "xss@example.com");
    const page = await (
      await app.request("/mock/chat", { headers: { Cookie: cookie } })
    ).text();
    assert.doesNotMatch(page, /<script>alert/);
    assert.match(page, /&lt;script&gt;/);
  });
});
