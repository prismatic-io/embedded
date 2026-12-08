import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync } from "node:crypto";
import { describe, it } from "node:test";
import jsonwebtoken from "jsonwebtoken";
import {
  createTestApp,
  type ReceivedRequest,
  startRecorder,
} from "./helpers.ts";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

const PRISMATIC_ENV = {
  PRISMATIC_URL: "https://app.prismatic.io",
  PRISMATIC_ORGANIZATION: "T3JnYW5pemF0aW9uOnRlc3Q=",
  // Escaped newlines, as in a one-line environment variable.
  PRISMATIC_SIGNING_KEY: PEM.replaceAll("\n", "\\n"),
};

describe("GET /api/prismatic/token", () => {
  it("signs an RS256 JWT with the expected claims", async () => {
    const { login, request } = createTestApp(PRISMATIC_ENV);
    const { cookie, json: me } = await login("jane.doe@example.com");

    const response = await request("GET", "/api/prismatic/token", { cookie });
    assert.equal(response.status, 200);
    assert.equal(response.json.expiresIn, 600);
    assert.equal(response.json.prismaticUrl, "https://app.prismatic.io");

    const publicKey = createPublicKey(PEM).export({
      type: "spki",
      format: "pem",
    });
    const claims = jsonwebtoken.verify(response.json.token, publicKey, {
      algorithms: ["RS256"],
    }) as jsonwebtoken.JwtPayload;
    assert.equal(claims.sub, me.user.id);
    assert.equal(claims.external_id, me.user.id);
    assert.equal(claims.name, "Jane Doe");
    assert.equal(claims.email, "jane.doe@example.com");
    assert.equal(claims.organization, PRISMATIC_ENV.PRISMATIC_ORGANIZATION);
    assert.equal(claims.customer, me.tenant.id);
    assert.equal(claims.customer_name, `${me.tenant.name} (${me.tenant.id})`);
    assert.equal(claims.role, "admin");
    assert.equal(claims.nbf, claims.iat);
    assert.equal((claims.exp ?? 0) - (claims.iat ?? 0), 600);
  });

  it("requires a session", async () => {
    const { request } = createTestApp(PRISMATIC_ENV);
    assert.equal((await request("GET", "/api/prismatic/token")).status, 401);
  });

  it("returns 503 with what's missing when Prismatic isn't configured", async () => {
    const { login, request } = createTestApp({
      PRISMATIC_URL: "https://app.prismatic.io",
    });
    const { cookie } = await login("x@example.com");
    const response = await request("GET", "/api/prismatic/token", { cookie });
    assert.equal(response.status, 503);
    assert.equal(response.json.error.code, "prismatic_not_configured");
    assert.match(response.json.error.message, /PRISMATIC_ORGANIZATION/);
    assert.match(response.json.error.message, /PRISMATIC_SIGNING_KEY/);
  });
});

/**
 * A fake Prismatic API. It answers /auth/refresh and the GraphQL operations
 * that provisioning sends, and keeps just enough state to be realistic.
 */
async function fakePrismatic(
  options: { existingCustomer?: boolean; failCustomer?: boolean } = {},
) {
  const state = {
    customers: options.existingCustomer
      ? [{ id: "Q3VzdG9tZXI6ZXhpc3Rpbmc=", externalId: "" as string, name: "" }]
      : ([] as { id: string; externalId: string; name: string }[]),
    ccvs: [] as {
      id: string;
      customer: string;
      inputs: { name: string; value: string }[];
    }[],
    operations: [] as string[],
  };

  const respond = (_n: number, request: ReceivedRequest) => {
    if (request.url === "/auth/refresh") {
      assert.deepEqual(JSON.parse(request.body), {
        refresh_token: "test-refresh-token",
      });
      return {
        status: 200,
        body: { access_token: "test-access-token", expires_in: 3600 },
      };
    }
    assert.equal(request.url, "/api");
    assert.equal(request.headers.authorization, "Bearer test-access-token");
    const { query, variables } = JSON.parse(request.body);
    const operation = /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? "";
    state.operations.push(operation);

    switch (operation) {
      case "findCustomer": {
        if (options.failCustomer)
          return { status: 200, body: { errors: [{ message: "boom" }] } };
        if (options.existingCustomer && state.customers[0].externalId === "") {
          state.customers[0].externalId = variables.externalId;
        }
        const nodes = state.customers.filter(
          (c) => c.externalId === variables.externalId,
        );
        return { status: 200, body: { data: { customers: { nodes } } } };
      }
      case "createCustomer": {
        const customer = {
          id: `Q3VzdG9tZXI6${state.customers.length}`,
          ...variables.input,
        };
        state.customers.push(customer);
        return {
          status: 200,
          body: {
            data: {
              createCustomer: { customer: { id: customer.id }, errors: [] },
            },
          },
        };
      }
      case "findConnection":
        assert.equal(variables.stableKey, "acme-api");
        return {
          status: 200,
          body: {
            data: {
              scopedConfigVariables: {
                nodes: [
                  {
                    id: "U2NvcGVkQ29uZmlnVmFyaWFibGU6YWNtZQ==",
                    connection: {
                      inputs: {
                        nodes: [{ key: "baseUrl" }, { key: "apiKey" }],
                      },
                    },
                  },
                ],
              },
            },
          },
        };
      case "findCustomerConnection": {
        const nodes = state.ccvs
          .filter((c) => c.customer === variables.customer)
          .map((c) => ({ id: c.id, inputs: { nodes: c.inputs } }));
        return {
          status: 200,
          body: { data: { customerConfigVariables: { nodes } } },
        };
      }
      case "createCustomerConnection": {
        assert.equal(
          variables.input.scopedConfigVariable,
          "U2NvcGVkQ29uZmlnVmFyaWFibGU6YWNtZQ==",
        );
        state.ccvs.push({
          id: `ccv${state.ccvs.length}`,
          customer: variables.input.customer,
          inputs: variables.input.inputs,
        });
        return {
          status: 200,
          body: { data: { createCustomerConfigVariable: { errors: [] } } },
        };
      }
      case "updateCustomerConnection": {
        const ccv = state.ccvs.find((c) => c.id === variables.input.id);
        assert.ok(ccv);
        ccv.inputs = variables.input.inputs;
        return {
          status: 200,
          body: { data: { updateCustomerConfigVariable: { errors: [] } } },
        };
      }
      default:
        return {
          status: 400,
          body: { errors: [{ message: `Unexpected ${operation}` }] },
        };
    }
  };

  const server = await startRecorder(respond);
  return { ...server, state };
}

function provisioningApp(
  prismaticUrl: string,
  env: Record<string, string> = {},
) {
  return createTestApp({
    ...PRISMATIC_ENV,
    PRISMATIC_URL: prismaticUrl,
    PRISMATIC_REFRESH_TOKEN: "test-refresh-token",
    ...env,
  });
}

describe("Prismatic provisioning", () => {
  it("creates the customer and its Acme connection on first login", async () => {
    const prismatic = await fakePrismatic();
    const { login, request, deps } = provisioningApp(prismatic.url);
    const { json: me } = await login("first@example.com");
    const tenant = { ...me.tenant };

    // Login doesn't wait; wait for the background run.
    const row = () =>
      deps.db.prepare("SELECT * FROM tenants WHERE id = ?").get(tenant.id);
    await deps.provisioner.ensure({
      id: tenant.id,
      name: tenant.name,
      apiKey: tenant.apiKey,
      prismaticCustomerId: null,
      prismaticApiBaseUrl: null,
    });

    assert.equal(prismatic.state.customers.length, 1);
    assert.equal(prismatic.state.customers[0].externalId, tenant.id);
    assert.equal(
      prismatic.state.customers[0].name,
      `${tenant.name} (${tenant.id})`,
    );
    assert.deepEqual(prismatic.state.ccvs[0].inputs, [
      { name: "baseUrl", type: "value", value: "http://localhost:8080/api" },
      { name: "apiKey", type: "value", value: tenant.apiKey },
    ]);
    assert.equal(row()?.prismatic_customer_id, prismatic.state.customers[0].id);
    assert.equal(row()?.prismatic_api_base_url, "http://localhost:8080/api");

    // Logging in again (or fetching a token) doesn't call Prismatic again.
    const before = prismatic.state.operations.length;
    const { cookie } = await login("first@example.com");
    const token = await request("GET", "/api/prismatic/token", { cookie });
    assert.equal(token.status, 200);
    assert.equal(prismatic.state.operations.length, before);
    await prismatic.close();
  });

  it("reuses an existing customer and updates a stale base URL", async () => {
    const prismatic = await fakePrismatic({ existingCustomer: true });
    const first = provisioningApp(prismatic.url);
    const { json: me } = await first.login("again@example.com");
    const tenant = {
      id: me.tenant.id,
      name: me.tenant.name,
      apiKey: me.tenant.apiKey,
      prismaticCustomerId: null,
      prismaticApiBaseUrl: null,
    };
    // Joins the run that login started.
    await first.deps.provisioner.ensure(tenant);
    assert.equal(prismatic.state.customers.length, 1, "no new customer");
    assert.equal(prismatic.state.operations.includes("createCustomer"), false);
    const row = first.deps.db
      .prepare("SELECT * FROM tenants WHERE id = ?")
      .get(tenant.id);
    assert.equal(row?.prismatic_customer_id, "Q3VzdG9tZXI6ZXhpc3Rpbmc=");

    // Same tenant, new PUBLIC_URL (such as a new tunnel).
    const second = provisioningApp(prismatic.url, {
      PUBLIC_URL: "https://new-tunnel.example.com",
    });
    assert.equal(second.deps.provisioner.needsProvisioning(tenant), true);
    second.deps.db
      .prepare(
        "INSERT INTO tenants (id, name, api_key, created_at) VALUES (?, ?, ?, ?)",
      )
      .run(tenant.id, tenant.name, tenant.apiKey, new Date().toISOString());
    await second.deps.provisioner.ensure(tenant);
    assert.equal(prismatic.state.ccvs.length, 1);
    assert.equal(
      prismatic.state.ccvs[0].inputs[0].value,
      "https://new-tunnel.example.com/api",
    );
    assert.ok(prismatic.state.operations.includes("updateCustomerConnection"));
    await prismatic.close();
  });

  it("never blocks login when Prismatic fails, and retries before a token", async () => {
    const prismatic = await fakePrismatic({ failCustomer: true });
    const { login, request, deps } = provisioningApp(prismatic.url);
    const errors: unknown[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => errors.push(args);
    try {
      const response = await login("fail@example.com");
      assert.equal(response.status, 200);
      // Let the run that login started finish (and fail).
      await deps.provisioner.ensure({
        ...response.json.tenant,
        prismaticCustomerId: null,
        prismaticApiBaseUrl: null,
      });
      const token = await request("GET", "/api/prismatic/token", {
        cookie: response.cookie,
      });
      assert.equal(token.status, 200);
      const row = deps.db
        .prepare("SELECT prismatic_customer_id FROM tenants")
        .get();
      assert.equal(row?.prismatic_customer_id, null);
      // Once at login and once before the token.
      assert.ok(
        prismatic.state.operations.filter((o) => o === "findCustomer").length >=
          2,
      );
      assert.ok(errors.length >= 1);
    } finally {
      console.error = originalError;
      await prismatic.close();
    }
  });

  it("skips provisioning without a refresh token", async () => {
    const { login, deps } = createTestApp(PRISMATIC_ENV);
    const warnings: unknown[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => warnings.push(args);
    try {
      const { json: me } = await login("skip@example.com");
      await deps.provisioner.ensure({
        ...me.tenant,
        prismaticCustomerId: null,
        prismaticApiBaseUrl: null,
      });
      assert.equal(warnings.length, 1);
      assert.match(
        String((warnings[0] as unknown[])[0]),
        /PRISMATIC_REFRESH_TOKEN/,
      );
    } finally {
      console.warn = originalWarn;
    }
  });
});
