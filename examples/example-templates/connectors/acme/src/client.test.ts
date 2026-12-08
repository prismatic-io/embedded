import { createConnection } from "@prismatic-io/spectral/testing";
import { AcmeApiError, acmeHeaders, createAcmeClient } from "./client";
import { acmeConnection } from "./connections";
import { type MockAcmeApi, startMockAcmeApi } from "./test/mockAcmeApi";

let api: MockAcmeApi;

beforeEach(async () => {
  api = await startMockAcmeApi();
});
afterEach(() => api.close());

const connectionFor = (apiKey: string, baseUrl = api.baseUrl) =>
  createConnection(acmeConnection, { baseUrl, apiKey });

describe("acmeHeaders", () => {
  test("sends the connection's API key as a bearer token", () => {
    expect(acmeHeaders(connectionFor(" acme_tk_tenant "))).toEqual({
      Accept: "application/json",
      Authorization: "Bearer acme_tk_tenant",
    });
  });
});

describe("createAcmeClient", () => {
  test("sends the auth header on the wire, and trims a trailing slash from the base URL", async () => {
    const acme = createAcmeClient(connectionFor("acme_tk_tenant", `${api.baseUrl}/`));
    await acme.listContacts({ search: "ada", limit: 10 });

    const [request] = api.requests;
    expect(request.path).toBe("/api/contacts");
    expect(request.query.get("search")).toBe("ada");
    expect(request.query.get("limit")).toBe("10");
    expect(request.headers.authorization).toBe("Bearer acme_tk_tenant");
    expect(request.headers.accept).toBe("application/json");
  });

  test("turns Acme error responses into readable errors", async () => {
    const acme = createAcmeClient(connectionFor("acme_tk_tenant"));
    const error = await acme.getContact("con_missing").catch((e) => e);
    expect(error).toBeInstanceOf(AcmeApiError);
    expect(error.status).toBe(404);
    expect(error.message).toBe("Acme API error 404 not_found: Not found");
  });

  test("explains when the API can't be reached", async () => {
    const acme = createAcmeClient(connectionFor("acme_tk_tenant", "http://127.0.0.1:9/api"));
    await expect(acme.listIssues()).rejects.toThrow("Could not reach the Acme API");
  });
});
