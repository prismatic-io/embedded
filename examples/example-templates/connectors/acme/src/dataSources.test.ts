import { createConnection, createHarness } from "@prismatic-io/spectral/testing";
import { acmeConnection } from "./connections";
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

describe("data sources", () => {
  test("selectContact lists contacts as picklist options", async () => {
    const { result } = await harness.dataSource("selectContact", { connection });
    expect(api.requests[0].query.get("limit")).toBe("200");
    expect(result).toEqual([
      { key: "con_8f3k2m9q4x7v1b6n5t0p", label: "Ada Lovelace (ada@example.com)" },
    ]);
  });

  test("selectIssue lists issues by key and title", async () => {
    const { result } = await harness.dataSource("selectIssue", { connection });
    expect(result).toEqual([
      { key: "iss_2d7h4k9m1q8w3e6r5t0y", label: "ACME-12: Checkout page times out" },
    ]);
  });

  test("selectIssueStatus lists the statuses without calling the API", async () => {
    const { result } = await harness.dataSource("selectIssueStatus");
    expect(result).toEqual([
      { key: "todo", label: "To Do" },
      { key: "in_progress", label: "In Progress" },
      { key: "done", label: "Done" },
      { key: "canceled", label: "Canceled" },
    ]);
    expect(api.requests).toHaveLength(0);
  });
});
