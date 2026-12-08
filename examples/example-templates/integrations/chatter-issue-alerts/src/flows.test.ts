import { createHmac } from "node:crypto";
import type { Issue, WebhookEvent } from "./acme";
import { verifyAcmeSignature } from "./acme";
import { alertHeading, issueMessage } from "./alerts";
import { chatterApi, listChannels, postMessage } from "./chatter";
import { issueAlerts, postChatterMessage } from "./flows";

const acme = {
  key: "acme",
  configVarKey: "instance.acme",
  fields: { baseUrl: "https://acme.example/api", apiKey: "acme_tk_test" },
};
const chatter = {
  key: "chatter",
  configVarKey: "instance.chatter",
  fields: { tokenUrl: "https://acme.example/mock/chat/oauth/token" },
  token: { access_token: "chatter-token" },
};
const api = chatterApi(chatter);

const issue: Issue = {
  id: "iss_1",
  key: "ACME-12",
  title: "Export fails for large accounts",
  description: "",
  status: "in_progress",
  priority: "high",
  assigneeEmail: null,
  contactId: null,
  createdAt: "2026-12-08T15:04:05.000Z",
  updatedAt: "2026-12-08T15:04:05.000Z",
};

const event = (name: string, previous?: Partial<Issue>): WebhookEvent<Issue> => ({
  id: "dlv_1",
  event: name,
  occurredAt: "2026-12-08T15:04:05.000Z",
  tenantId: "ten_1",
  data: issue,
  ...(previous ? { previous: { ...issue, ...previous } } : {}),
});

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };

/** A flow context with just what these flows read. */
function flowContext(overrides: Record<string, unknown> = {}) {
  return {
    logger,
    customer: { id: "cus_1", externalId: "ten_1", name: "Wayne Logistics" },
    flow: { id: "flw_1", name: "Issue Alerts", stableId: "issue-alerts" },
    webhookUrls: { "Issue Alerts": "https://hooks.example/trigger/abc" },
    crossFlowState: {},
    configVars: {},
    configuration: { channelId: "ch_support", channelName: "support", events: ["issue.created"] },
    connections: { instance: { acme, chatter } },
    ...overrides,
  } as never;
}

type FetchCall = [string, RequestInit | undefined];

/** Stubs `fetch` with a handler that returns a JSON body for each request. */
function stubFetch(handler: (url: string, init?: RequestInit) => unknown) {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const body = handler(url, init);
    return body === undefined
      ? new Response(null, { status: 204 })
      : new Response(JSON.stringify(body), { status: 200 });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch as unknown as { mock: { calls: FetchCall[] } };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("alertHeading", () => {
  test("announces only the events the customer chose", () => {
    expect(alertHeading(event("issue.created"), ["issue.created"])).toBe("New issue");
    expect(alertHeading(event("issue.deleted"), ["issue.created"])).toBeNull();
    expect(alertHeading(event("ping"), ["issue.created"])).toBeNull();
  });

  test("tells a status change from other updates", () => {
    const moved = event("issue.updated", { status: "todo" });
    const renamed = event("issue.updated", { title: "Old title" });
    expect(alertHeading(moved, ["issue.status_changed"])).toBe(
      "Status changed: To do → In progress",
    );
    expect(alertHeading(renamed, ["issue.status_changed"])).toBeNull();
    expect(alertHeading(renamed, ["issue.updated"])).toBe("Issue updated");
  });
});

describe("issueMessage", () => {
  test("links the issue in Acme and lists its status and priority", () => {
    expect(issueMessage("New issue", issue, "https://acme.example")).toBe(
      "New issue: ACME-12 Export fails for large accounts\nStatus: In progress · Priority: High\nhttps://acme.example/issues/ACME-12",
    );
  });
});

describe("Issue Alerts webhook lifecycle", () => {
  test("create replaces any old subscription for the flow's URL and saves the new one", async () => {
    const fetch = stubFetch((_url, init) => {
      if (init?.method === "GET") {
        return { data: [{ id: "whk_old", url: "https://hooks.example/trigger/abc", events: [] }] };
      }
      if (init?.method === "POST") return { id: "whk_new", secret: "whsec_test" };
      return undefined;
    });
    // Lifecycle handlers get the connection only as a raw config variable.
    const context = flowContext({ connections: undefined, configVars: { "instance.acme": acme } });

    const result = await issueAlerts.webhookLifecycleHandlers?.create(context);

    expect(result).toEqual({
      crossFlowState: { "issue-alerts-acme-subscription": { id: "whk_new", secret: "whsec_test" } },
    });
    const calls = fetch.mock.calls.map(([url, init]) => `${init?.method} ${url}`);
    expect(calls).toEqual([
      "GET https://acme.example/api/webhooks",
      "DELETE https://acme.example/api/webhooks/whk_old",
      "POST https://acme.example/api/webhooks",
    ]);
    const [, post] = fetch.mock.calls[2] as FetchCall;
    expect(post?.headers).toEqual({
      Authorization: "Bearer acme_tk_test",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(post?.body))).toEqual({
      url: "https://hooks.example/trigger/abc",
      events: ["issue.created", "issue.updated", "issue.deleted"],
      description: "Chatter Issue Alerts",
    });
  });

  test("delete removes the saved subscription", async () => {
    const fetch = stubFetch(() => undefined);
    const context = flowContext({
      connections: undefined,
      configVars: { "instance.acme": acme },
      crossFlowState: { "issue-alerts-acme-subscription": { id: "whk_new", secret: "s" } },
    });

    await issueAlerts.webhookLifecycleHandlers?.delete(context);

    const [url, init] = fetch.mock.calls[0] as FetchCall;
    expect(`${init?.method} ${url}`).toBe("DELETE https://acme.example/api/webhooks/whk_new");
  });
});

describe("verifyAcmeSignature", () => {
  const body = JSON.stringify(event("issue.created"));
  const signature = `sha256=${createHmac("sha256", "whsec_test").update(body).digest("hex")}`;
  const context = flowContext({
    crossFlowState: { "issue-alerts-acme-subscription": { id: "whk_1", secret: "whsec_test" } },
  });
  const payload = (header: string) =>
    ({
      headers: { "X-Acme-Signature": header },
      rawBody: { data: Buffer.from(body) },
      body: { data: JSON.parse(body) },
    }) as never;

  test("accepts a request signed with the subscription's secret", () => {
    expect(() => verifyAcmeSignature(context, payload(signature))).not.toThrow();
  });

  test("rejects any other signature", () => {
    expect(() => verifyAcmeSignature(context, payload("sha256=00"))).toThrow(/does not match/);
  });
});

describe("Issue Alerts", () => {
  test("posts a chosen event to the configured channel", async () => {
    const fetch = stubFetch(() => ({ id: "msg_1", channel: "ch_support", ts: "1.1", text: "" }));

    const result = await issueAlerts.onExecution(flowContext(), {
      onTrigger: { results: { body: { data: event("issue.created") } } },
    } as never);

    expect(result).toEqual({
      data: { posted: true, event: "issue.created", channel: "ch_support", ts: "1.1" },
    });
    const [url, init] = fetch.mock.calls[0] as FetchCall;
    expect(url).toBe("https://acme.example/mock/chat/api/messages");
    expect(init?.headers).toMatchObject({ Authorization: "Bearer chatter-token" });
    expect(JSON.parse(String(init?.body))).toEqual({
      channel: "ch_support",
      text: "New issue: ACME-12 Export fails for large accounts\nStatus: In progress · Priority: High\nhttps://acme.example/issues/ACME-12",
    });
  });

  test("skips events the customer didn't choose", async () => {
    const fetch = stubFetch(() => ({}));
    const result = await issueAlerts.onExecution(flowContext(), {
      onTrigger: { results: { body: { data: event("issue.deleted") } } },
    } as never);
    expect(result).toEqual({ data: { posted: false, event: "issue.deleted" } });
    expect(fetch.mock.calls).toHaveLength(0);
  });
});

describe("Post Chatter Message", () => {
  test("posts to a channel by name", async () => {
    const fetch = stubFetch(() => ({
      id: "msg_2",
      channel: "ch_general",
      ts: "1.2",
      text: "Hello",
    }));

    const result = await postChatterMessage.onExecution(flowContext(), {
      onTrigger: { results: { body: { data: { text: "Hello", channel: "#general" } } } },
    } as never);

    expect(result).toEqual({ data: { channel: "ch_general", ts: "1.2" } });
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
      channel: "general",
      text: "Hello",
    });
  });

  test("defaults to the configured channel", async () => {
    const fetch = stubFetch(() => ({ id: "msg_3", channel: "ch_support", ts: "1.3", text: "Hi" }));
    await postChatterMessage.onExecution(flowContext(), {
      onTrigger: { results: { body: { data: { text: "Hi" } } } },
    } as never);
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body)).channel).toBe("ch_support");
  });
});

describe("Chatter API", () => {
  test("chatterApi finds the API from the token URL", () => {
    expect(api).toEqual({ apiUrl: "https://acme.example/mock/chat/api", token: "chatter-token" });
    expect(() => chatterApi({ ...chatter, token: undefined })).toThrow(/Connect Chatter/);
    expect(() => chatterApi({ ...chatter, fields: { tokenUrl: "https://x.example" } })).toThrow(
      /oauth\/token/,
    );
  });

  test("listChannels sorts channels by name", async () => {
    const fetch = stubFetch(() => ({
      data: [
        { id: "ch_2", name: "support", isPrivate: false },
        { id: "ch_1", name: "general", isPrivate: false },
      ],
    }));
    expect(await listChannels(api)).toEqual([
      { id: "ch_1", name: "general", isPrivate: false },
      { id: "ch_2", name: "support", isPrivate: false },
    ]);
    expect(fetch.mock.calls[0]?.[0]).toBe("https://acme.example/mock/chat/api/channels");
  });

  test("postMessage reports Chatter's error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no such channel", { status: 404 })),
    );
    await expect(postMessage(api, "nope", "hi")).rejects.toThrow(/404: no such channel/);
  });
});
