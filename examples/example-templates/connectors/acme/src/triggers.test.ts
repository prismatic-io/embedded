import type { ActionContext, TriggerEventFunction, TriggerPayload } from "@prismatic-io/spectral";
import {
  createConnection,
  createHarness,
  defaultTriggerPayload,
  invoke,
} from "@prismatic-io/spectral/testing";
import { acmeConnection } from "./connections";
import { exampleIssue } from "./examples";
import myComponent from "./index";
import { type MockAcmeApi, startMockAcmeApi } from "./test/mockAcmeApi";
import { signBody } from "./triggers/signature";

const harness = createHarness(myComponent);
const STATE_KEY = "flowStableId-acme-webhook"; // Spectral's mock flow has stableId "flowStableId".
const FLOW_URL = "https://hooks.example.com/trigger/flow-1"; // and is named "Flow 1".

let api: MockAcmeApi;
let connection: ReturnType<typeof createConnection>;

beforeEach(async () => {
  api = await startMockAcmeApi();
  connection = createConnection(acmeConnection, { baseUrl: api.baseUrl, apiKey: "acme_tk_test" });
});
afterEach(() => api.close());

/**
 * Run a trigger's webhook lifecycle handler the way Prismatic does: through the
 * component's converted trigger (so inputs are cleaned) with Spectral's mock context.
 */
const runLifecycle = async (
  triggerKey: string,
  handler: "webhookCreate" | "webhookDelete",
  params: Record<string, unknown>,
  context: Partial<ActionContext> = {},
) => {
  const fn = harness.component.triggers[triggerKey][handler] as TriggerEventFunction<any, any>;
  const { result } = await invoke(
    { perform: fn } as unknown as Parameters<typeof invoke>[0],
    params,
    { webhookUrls: { "Flow 1": FLOW_URL }, ...context },
  );
  return result as { crossFlowState?: Record<string, unknown> } | undefined;
};

describe("webhook lifecycle handlers", () => {
  test("create subscribes the flow's webhook URL and stores the subscription in crossFlowState", async () => {
    const result = await runLifecycle("issueEvents", "webhookCreate", {
      connection,
      events: ["issue.created", "issue.updated"],
    });

    expect(api.requests).toHaveLength(1);
    const [request] = api.requests;
    expect(request).toMatchObject({ method: "POST", path: "/api/webhooks" });
    expect(request.body).toMatchObject({
      url: FLOW_URL,
      events: ["issue.created", "issue.updated"],
      description: "Prismatic: Instance 1 / Flow 1",
    });
    expect(request.headers.authorization).toBe("Bearer acme_tk_test");
    expect(result?.crossFlowState).toEqual({
      [STATE_KEY]: {
        subscriptionId: "whk_1",
        secret: "whsec_test_1",
        events: ["issue.created", "issue.updated"],
      },
    });
  });

  test("create replaces the flow's earlier subscription, so running it twice is safe", async () => {
    const first = await runLifecycle("contactEvents", "webhookCreate", {
      connection,
      events: ["contact.created"],
    });
    await runLifecycle(
      "contactEvents",
      "webhookCreate",
      { connection, events: ["contact.created", "contact.deleted"] },
      { crossFlowState: first?.crossFlowState ?? {} },
    );
    expect(api.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      "POST /api/webhooks",
      "DELETE /api/webhooks/whk_1",
      "POST /api/webhooks",
    ]);
    expect([...api.webhooks.keys()]).toEqual(["whk_2"]);
  });

  test("create requires at least one event", async () => {
    await expect(
      runLifecycle("issueEvents", "webhookCreate", { connection, events: [] }),
    ).rejects.toThrow("Choose at least one Acme event.");
    expect(api.requests).toHaveLength(0);
  });

  test("create rejects events from the other resource", async () => {
    await expect(
      runLifecycle("contactEvents", "webhookCreate", { connection, events: ["issue.created"] }),
    ).rejects.toThrow("Unknown Acme event: issue.created");
  });

  test("delete removes the subscription and clears the stored state", async () => {
    const created = await runLifecycle("issueEvents", "webhookCreate", {
      connection,
      events: ["issue.created"],
    });
    const result = await runLifecycle(
      "issueEvents",
      "webhookDelete",
      { connection },
      { crossFlowState: created?.crossFlowState ?? {} },
    );
    expect(api.requests[1]).toMatchObject({ method: "DELETE", path: "/api/webhooks/whk_1" });
    expect(api.webhooks.size).toBe(0);
    expect(result?.crossFlowState).toEqual({ [STATE_KEY]: null });
  });

  test("delete tolerates a subscription that is already gone (404)", async () => {
    const result = await runLifecycle(
      "issueEvents",
      "webhookDelete",
      { connection },
      { crossFlowState: { [STATE_KEY]: { subscriptionId: "whk_gone", events: [] } } },
    );
    expect(api.requests[0]).toMatchObject({ method: "DELETE", path: "/api/webhooks/whk_gone" });
    expect(result?.crossFlowState).toEqual({ [STATE_KEY]: null });
  });

  test("delete does nothing when no subscription is stored", async () => {
    const result = await runLifecycle("issueEvents", "webhookDelete", { connection });
    expect(api.requests).toHaveLength(0);
    expect(result).toBeUndefined();
  });
});

describe("perform: signature verification and payload", () => {
  const secret = "whsec_test_secret";
  const delivery = {
    id: "dlv_abc",
    event: "issue.updated",
    occurredAt: "2026-12-08T15:04:05.000Z",
    tenantId: "ten_abc",
    data: { ...exampleIssue, status: "done" },
    previous: exampleIssue,
  };
  const rawBody = JSON.stringify(delivery);
  const context = {
    crossFlowState: { [STATE_KEY]: { subscriptionId: "whk_1", secret, events: [] } },
  };

  /** A webhook request as Prismatic hands it to the trigger. */
  const request = (headers: Record<string, string>, body = rawBody): Partial<TriggerPayload> => ({
    ...defaultTriggerPayload(),
    headers: { "Content-Type": "application/json", ...headers },
    rawBody: { data: Buffer.from(body), contentType: "application/json" },
    body: { data: JSON.parse(body), contentType: "application/json" },
  });

  test("accepts a valid signature and surfaces the event and record", async () => {
    const result = await harness.trigger(
      "issueEvents",
      request({ "X-Acme-Signature": signBody(secret, rawBody), "X-Acme-Event": "issue.updated" }),
      { connection },
      context,
    );
    expect(result?.payload.body.data).toEqual({
      event: "issue.updated",
      action: "updated",
      deliveryId: "dlv_abc",
      occurredAt: "2026-12-08T15:04:05.000Z",
      tenantId: "ten_abc",
      issue: { ...exampleIssue, status: "done" },
      previous: exampleIssue,
    });
    // The original request stays available to the flow.
    expect(result?.payload.headers["X-Acme-Event"]).toBe("issue.updated");
  });

  test("accepts a raw body that arrives as a string", async () => {
    const payload = request({ "x-acme-signature": signBody(secret, rawBody) });
    payload.rawBody = { data: rawBody, contentType: "application/json" };
    payload.body = { data: rawBody };
    const result = await harness.trigger("issueEvents", payload, { connection }, context);
    expect(result?.payload.body.data).toMatchObject({
      event: "issue.updated",
      deliveryId: "dlv_abc",
    });
  });

  test("rejects a signature that doesn't match the body", async () => {
    const tampered = rawBody.replace('"done"', '"canceled"');
    await expect(
      harness.trigger(
        "issueEvents",
        request({ "X-Acme-Signature": signBody(secret, rawBody) }, tampered),
        { connection },
        context,
      ),
    ).rejects.toThrow("does not match the request body");
  });

  test("rejects a signature made with a different secret", async () => {
    await expect(
      harness.trigger(
        "issueEvents",
        request({ "X-Acme-Signature": signBody("whsec_wrong", rawBody) }),
        { connection },
        context,
      ),
    ).rejects.toThrow("does not match the request body");
  });

  test("rejects a request without a signature", async () => {
    await expect(
      harness.trigger("issueEvents", request({}), { connection }, context),
    ).rejects.toThrow("X-Acme-Signature header is missing");
  });

  test("accepts unsigned requests, with a warning, when no secret is stored", async () => {
    const result = await harness.trigger("issueEvents", request({}), { connection });
    expect(result?.payload.body.data).toMatchObject({ event: "issue.updated" });
  });

  test("contact events put the record under contact", async () => {
    const contactDelivery = JSON.stringify({
      id: "dlv_c",
      event: "contact.deleted",
      occurredAt: "2026-12-08T15:04:05.000Z",
      tenantId: "ten_abc",
      data: { id: "con_1" },
    });
    const result = await harness.trigger(
      "contactEvents",
      request({ "X-Acme-Signature": signBody(secret, contactDelivery) }, contactDelivery),
      { connection },
      context,
    );
    expect(result?.payload.body.data).toMatchObject({
      event: "contact.deleted",
      action: "deleted",
      contact: { id: "con_1" },
      previous: null,
    });
  });
});
