import { createHmac } from "node:crypto";
import type { Contact, WebhookEvent } from "./acme";
import { searchPipelineCrmContacts, syncContactsToPipelineCrm } from "./flows";
import { pipelineCrmApi, toPipelineContact } from "./pipeline-crm";

const acme = {
  key: "acme",
  configVarKey: "instance.acme",
  fields: { baseUrl: "https://acme.example/api", apiKey: "acme_tk_test" },
};
const pipelineCrm = {
  key: "pipelineCrm",
  configVarKey: "instance.pipelineCrm",
  fields: { tokenUrl: "https://acme.example/mock/crm/oauth/token" },
  token: { access_token: "crm-token" },
};

const contact: Contact = {
  id: "con_1",
  firstName: "Ada",
  lastName: "Lovelace",
  email: "ada@example.com",
  phone: null,
  company: "Analytical Engines",
  title: "Mathematician",
  status: "lead",
  createdAt: "2026-12-08T15:04:05.000Z",
  updatedAt: "2026-12-08T15:04:05.000Z",
};

const event = (name: string, data: Contact = contact): WebhookEvent<Contact> => ({
  id: "dlv_1",
  event: name,
  occurredAt: "2026-12-08T15:04:05.000Z",
  tenantId: "ten_1",
  data,
});

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };

/** A flow context with just what these flows read. */
function flowContext(overrides: Record<string, unknown> = {}) {
  return {
    logger,
    customer: { id: "cus_1", externalId: "ten_1", name: "Wayne Logistics" },
    flow: {
      id: "flw_1",
      name: "Sync Contacts to Pipeline CRM",
      stableId: "sync-contacts-to-pipeline-crm",
    },
    webhookUrls: { "Sync Contacts to Pipeline CRM": "https://hooks.example/trigger/abc" },
    crossFlowState: {},
    configVars: {},
    configuration: {},
    connections: { instance: { acme, pipelineCrm } },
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

describe("Sync Contacts to Pipeline CRM webhook lifecycle", () => {
  test("create subscribes the flow's URL to contact events and saves the subscription", async () => {
    const fetch = stubFetch((_url, init) =>
      init?.method === "GET" ? { data: [] } : { id: "whk_1", secret: "whsec_test" },
    );
    // Lifecycle handlers get the connection only as a raw config variable.
    const context = flowContext({ connections: undefined, configVars: { "instance.acme": acme } });

    const result = await syncContactsToPipelineCrm.webhookLifecycleHandlers?.create(context);

    expect(result).toEqual({
      crossFlowState: {
        "sync-contacts-to-pipeline-crm-acme-subscription": { id: "whk_1", secret: "whsec_test" },
      },
    });
    const [url, post] = fetch.mock.calls[1] as FetchCall;
    expect(url).toBe("https://acme.example/api/webhooks");
    expect(post?.headers).toEqual({
      Authorization: "Bearer acme_tk_test",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(post?.body))).toEqual({
      url: "https://hooks.example/trigger/abc",
      events: ["contact.created", "contact.updated"],
      description: "Pipeline CRM Contacts",
    });
  });

  test("delete removes the saved subscription", async () => {
    const fetch = stubFetch(() => undefined);
    await syncContactsToPipelineCrm.webhookLifecycleHandlers?.delete(
      flowContext({
        connections: undefined,
        configVars: { "instance.acme": acme },
        crossFlowState: { "sync-contacts-to-pipeline-crm-acme-subscription": { id: "whk_1" } },
      }),
    );
    const [url, init] = fetch.mock.calls[0] as FetchCall;
    expect(`${init?.method} ${url}`).toBe("DELETE https://acme.example/api/webhooks/whk_1");
  });
});

describe("Sync Contacts to Pipeline CRM", () => {
  test("rejects a request with the wrong signature", async () => {
    const body = JSON.stringify(event("contact.created"));
    const context = flowContext({
      crossFlowState: {
        "sync-contacts-to-pipeline-crm-acme-subscription": { secret: "whsec_test" },
      },
    });
    const payload = (secret: string) =>
      ({
        headers: {
          "x-acme-signature": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
        },
        rawBody: { data: body },
        body: { data: JSON.parse(body) },
      }) as never;

    const onTrigger = syncContactsToPipelineCrm.onTrigger as (
      c: never,
      p: never,
    ) => Promise<unknown>;
    await expect(onTrigger(context, payload("whsec_test"))).resolves.toBeDefined();
    await expect(onTrigger(context, payload("whsec_wrong"))).rejects.toThrow(/does not match/);
  });

  test("updates the Pipeline CRM contact with the same email", async () => {
    const fetch = stubFetch((_url, init) =>
      init?.method === "PATCH"
        ? { id: "crm_7", email: "ada@example.com" }
        : { data: [{ id: "crm_7", email: "ada@example.com" }] },
    );

    const result = await syncContactsToPipelineCrm.onExecution(flowContext(), {
      onTrigger: { results: { body: { data: event("contact.updated") } } },
    } as never);

    expect(result).toEqual({
      data: { synced: { id: "crm_7", email: "ada@example.com", created: false } },
    });
    const calls = fetch.mock.calls.map(([url, init]) => `${init?.method ?? "GET"} ${url}`);
    expect(calls).toEqual([
      "GET https://acme.example/mock/crm/api/contacts?email=ada%40example.com",
      "PATCH https://acme.example/mock/crm/api/contacts/crm_7",
    ]);
    expect(fetch.mock.calls[1]?.[1]?.headers).toMatchObject({ Authorization: "Bearer crm-token" });
    expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toEqual({
      email: "ada@example.com",
      firstName: "Ada",
      lastName: "Lovelace",
      company: "Analytical Engines",
      jobTitle: "Mathematician",
    });
  });

  test("creates a contact Pipeline CRM doesn't have", async () => {
    const fetch = stubFetch((_url, init) =>
      init?.method === "POST" ? { id: "crm_8", email: "ada@example.com" } : { data: [] },
    );
    const result = await syncContactsToPipelineCrm.onExecution(flowContext(), {
      onTrigger: { results: { body: { data: event("contact.created") } } },
    } as never);
    expect(result).toEqual({
      data: { synced: { id: "crm_8", email: "ada@example.com", created: true } },
    });
    expect(fetch.mock.calls[1]?.[0]).toBe("https://acme.example/mock/crm/api/contacts");
  });

  test("ignores events other than contact changes", async () => {
    const fetch = stubFetch(() => ({}));
    const result = await syncContactsToPipelineCrm.onExecution(flowContext(), {
      onTrigger: { results: { body: { data: event("ping") } } },
    } as never);
    expect(result).toEqual({ data: { synced: null } });
    expect(fetch.mock.calls).toHaveLength(0);
  });
});

describe("Search Pipeline CRM Contacts", () => {
  test("searches Pipeline CRM", async () => {
    const contacts = [{ id: "crm_7", email: "ada@example.com", firstName: "Ada" }];
    const fetch = stubFetch(() => ({ data: contacts }));

    const result = await searchPipelineCrmContacts.onExecution(flowContext(), {
      onTrigger: { results: { body: { data: { query: "ada" } } } },
    } as never);

    expect(result).toEqual({ data: { contacts } });
    expect(fetch.mock.calls[0]?.[0]).toBe("https://acme.example/mock/crm/api/contacts?query=ada");
  });
});

describe("Pipeline CRM API", () => {
  test("pipelineCrmApi finds the API from the token URL", () => {
    expect(pipelineCrmApi(pipelineCrm)).toEqual({
      apiUrl: "https://acme.example/mock/crm/api",
      token: "crm-token",
    });
    expect(() => pipelineCrmApi({ ...pipelineCrm, token: undefined })).toThrow(
      /Connect Pipeline CRM/,
    );
  });

  test("toPipelineContact renames fields and leaves out empty ones", () => {
    expect(toPipelineContact({ email: "a@b.example", title: "CTO", phone: null })).toEqual({
      email: "a@b.example",
      jobTitle: "CTO",
    });
  });
});
