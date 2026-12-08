import { toAcmeContact, toAcmeStatus } from "./acme";
import { buildAcmeContacts, importContactsFlow } from "./flows";

const acme = {
  key: "acme",
  configVarKey: "instance.acme",
  fields: { baseUrl: "https://acme.example/api", apiKey: "acme_tk_test" },
};

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };

const configuration = {
  recordType: "Event_Attendee__c",
  fieldMapping: {
    email: "Work_Email__c",
    firstName: "Given_Name__c",
    lastName: "Surname__c",
    company: "Employer__c",
  },
};

/** A flow context with just what this flow reads. */
function flowContext(overrides: Record<string, unknown> = {}) {
  return {
    logger,
    customer: { id: "cus_1", externalId: "ten_1", name: "Wayne Logistics" },
    flow: { id: "flw_1", name: "Import Contacts", stableId: "import-contacts" },
    webhookUrls: { "Import Contacts": "https://hooks.example/trigger/abc" },
    configuration,
    connections: { instance: { acme } },
    ...overrides,
  } as never;
}

type FetchCall = [string, RequestInit | undefined];

/** Stubs `fetch` with a handler that returns a JSON body for each request. */
function stubFetch(handler: (url: string, init?: RequestInit) => unknown) {
  const fetch = vi.fn(async (url: string, init?: RequestInit) =>
    Response.json(handler(url, init) ?? {}),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch as unknown as { mock: { calls: FetchCall[] } };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("mapping", () => {
  test("maps a custom record type with its own field names", () => {
    const [first] = buildAcmeContacts(configuration);
    expect(first).toEqual({
      email: "eellis@hooli.example",
      firstName: "Esme",
      lastName: "Ellis",
      company: "Hooli",
    });
  });

  test("leaves out unmapped and empty fields, and normalizes the status", () => {
    expect(
      toAcmeContact(
        { Email: "a@b.example", Phone: null, Stage: "Former Customer" },
        { email: "Email", phone: "Phone", status: "Stage" },
      ),
    ).toEqual({ email: "a@b.example", status: "churned" });
  });

  test("toAcmeStatus reads common CRM statuses", () => {
    expect(toAcmeStatus("Converted")).toBe("customer");
    expect(toAcmeStatus("Customer")).toBe("customer");
    expect(toAcmeStatus("Disqualified")).toBe("churned");
    expect(toAcmeStatus("Working")).toBe("lead");
  });
});

describe("Import Contacts", () => {
  test("creates new contacts and skips existing emails and incomplete records", async () => {
    const fetch = stubFetch((_url, init) =>
      init?.method === "GET"
        ? { data: [{ email: "EELLIS@hooli.example" }], total: 1, limit: 200, offset: 0 }
        : { id: "con_new" },
    );

    const result = (await importContactsFlow.onExecution(flowContext())) as {
      data: { created: string[]; skipped: { email: string | null; reason: string }[] };
    };

    // 25 records: one already in Acme, one without an email.
    expect(result.data.created).toHaveLength(23);
    expect(result.data.skipped).toEqual([
      { email: "eellis@hooli.example", reason: "already in Acme" },
      { email: null, reason: "missing email or last name" },
    ]);
    const [listUrl, list] = fetch.mock.calls[0] as FetchCall;
    expect(listUrl).toBe("https://acme.example/api/contacts?limit=200&offset=0");
    expect(list?.headers).toEqual({ Authorization: "Bearer acme_tk_test" });
    const [postUrl, post] = fetch.mock.calls[1] as FetchCall;
    expect(postUrl).toBe("https://acme.example/api/contacts");
    expect(JSON.parse(String(post?.body))).toEqual({
      email: "rlopez@northwind.example",
      firstName: "Rafael",
      lastName: "Lopez",
      company: "Northwind Traders",
    });
  });

  test("needs a saved configuration", async () => {
    await expect(
      importContactsFlow.onExecution(flowContext({ configuration: {} })),
    ).rejects.toThrow(/no saved configuration/);
  });

  test("starts an import on deploy by calling its own webhook URL", async () => {
    const fetch = stubFetch(() => ({ executionId: "exe_1" }));

    await importContactsFlow.onInstanceDeploy?.(flowContext());

    const [url, init] = fetch.mock.calls[0] as FetchCall;
    expect(`${init?.method} ${url}`).toBe("POST https://hooks.example/trigger/abc");
  });
});
