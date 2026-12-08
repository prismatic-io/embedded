/**
 * Creates each tenant's Prismatic customer and gives it an Acme connection,
 * so integrations can call the Acme API for that customer without the
 * customer ever entering an Acme API key.
 *
 * The connection is an organization-activated customer connection (stable
 * key `acme-api`, created once by `npm run setup:prismatic`): your
 * organization sets each customer's values, and every integration that uses
 * the connection gets them. For each tenant this:
 *
 * 1. Finds the Prismatic customer whose external ID is the tenant ID, or
 *    creates it. Customer names must be unique in Prismatic, and two tenants
 *    can get the same random company name, so the name includes the tenant
 *    ID: "Wayne Logistics (ten_...)".
 * 2. Sets the customer's `acme-api` connection to `baseUrl` = PUBLIC_URL/api
 *    and `apiKey` = the tenant's API key, or updates `baseUrl` if PUBLIC_URL
 *    has changed (a new tunnel URL, say).
 *
 * It runs after a tenant's first sign-in and again before issuing a Prismatic
 * token until it has succeeded. Failures are logged; they never block
 * sign-in. Without PRISMATIC_REFRESH_TOKEN it does nothing.
 *
 * See https://prismatic.io/docs/integrations/connections/integration-agnostic-connections/org-activated-customer/
 */

import type { Tenant } from "../auth.ts";
import type { Config } from "../config.ts";
import type { Database } from "../db.ts";
import {
  assertNoPayloadErrors,
  type PayloadError,
  PrismaticApi,
} from "./graphql.ts";
import { prismaticCustomerName } from "./token.ts";

/** The Acme connector's connection inputs that each customer gets. */
const BASE_URL_INPUT = "baseUrl";
const API_KEY_INPUT = "apiKey";

const FIND_CUSTOMER = `
  query findCustomer($externalId: String!) {
    customers(externalId: $externalId) {
      nodes { id name }
    }
  }`;

const CREATE_CUSTOMER = `
  mutation createCustomer($input: CreateCustomerInput!) {
    createCustomer(input: $input) {
      customer { id }
      errors { field messages }
    }
  }`;

const FIND_CONNECTION = `
  query findConnection($stableKey: String!) {
    scopedConfigVariables(stableKey: $stableKey) {
      nodes {
        id
        connection { inputs { nodes { key } } }
      }
    }
  }`;

const FIND_CUSTOMER_CONNECTION = `
  query findCustomerConnection($customer: ID!, $scopedConfigVariable: ID!) {
    customerConfigVariables(customer: $customer, scopedConfigVariable: $scopedConfigVariable, isTest: false) {
      nodes {
        id
        inputs { nodes { name value } }
      }
    }
  }`;

const CREATE_CUSTOMER_CONNECTION = `
  mutation createCustomerConnection($input: CreateCustomerConfigVariableInput!) {
    createCustomerConfigVariable(input: $input) {
      customerConfigVariable { id }
      errors { field messages }
    }
  }`;

const UPDATE_CUSTOMER_CONNECTION = `
  mutation updateCustomerConnection($input: UpdateCustomerConfigVariableInput!) {
    updateCustomerConfigVariable(input: $input) {
      customerConfigVariable { id }
      errors { field messages }
    }
  }`;

export class PrismaticProvisioner {
  private readonly config: Config;
  private readonly db: Database;
  private readonly api: PrismaticApi | undefined;
  /** The `acme-api` connection's ID, looked up once. */
  private scopedConfigVariableId: string | undefined;
  /** One provisioning run per tenant at a time. */
  private readonly running = new Map<string, Promise<void>>();
  private warnedMissingToken = false;

  constructor(config: Config, db: Database) {
    this.config = config;
    this.db = db;
    const { url, refreshToken } = config.prismatic;
    this.api =
      url && refreshToken ? new PrismaticApi(url, refreshToken) : undefined;
  }

  /** The `baseUrl` every tenant's Acme connection should have. */
  private get apiBaseUrl() {
    return `${this.config.publicUrl}/api`;
  }

  /** Whether this tenant still needs provisioning. */
  needsProvisioning(tenant: Tenant): boolean {
    return (
      tenant.prismaticCustomerId === null ||
      tenant.prismaticApiBaseUrl !== this.apiBaseUrl
    );
  }

  /**
   * Provisions the tenant if it needs it. Never throws: problems are logged,
   * and the next call tries again.
   */
  async ensure(tenant: Tenant): Promise<void> {
    if (!this.needsProvisioning(tenant)) return;
    if (!this.api) {
      if (!this.warnedMissingToken) {
        this.warnedMissingToken = true;
        console.warn(
          "[prismatic] PRISMATIC_REFRESH_TOKEN is not set, so the backend can't create Prismatic customers or their Acme connection. Integrations that use the acme-api connection won't deploy. See .env.example.",
        );
      }
      return;
    }

    let run = this.running.get(tenant.id);
    if (!run) {
      run = this.provision(this.api, tenant)
        .catch((error) => {
          console.error(
            `[prismatic] Couldn't provision tenant ${tenant.id} in Prismatic: ${error instanceof Error ? error.message : error}`,
          );
        })
        .finally(() => this.running.delete(tenant.id));
      this.running.set(tenant.id, run);
    }
    return run;
  }

  private async provision(api: PrismaticApi, tenant: Tenant): Promise<void> {
    const customerId = await this.findOrCreateCustomer(api, tenant);
    const scopedConfigVariable = await this.findAcmeConnection(api);
    const inputs = [
      { name: BASE_URL_INPUT, type: "value", value: this.apiBaseUrl },
      { name: API_KEY_INPUT, type: "value", value: tenant.apiKey },
    ];

    const { customerConfigVariables } = await api.query<{
      customerConfigVariables: {
        nodes: {
          id: string;
          inputs: { nodes: { name: string; value: string }[] };
        }[];
      };
    }>(FIND_CUSTOMER_CONNECTION, {
      customer: customerId,
      scopedConfigVariable,
    });
    const existing = customerConfigVariables.nodes[0];

    if (!existing) {
      const { createCustomerConfigVariable: result } = await api.query<{
        createCustomerConfigVariable: { errors: PayloadError[] };
      }>(CREATE_CUSTOMER_CONNECTION, {
        input: { scopedConfigVariable, customer: customerId, inputs },
      });
      assertNoPayloadErrors("createCustomerConfigVariable", result.errors);
    } else {
      const baseUrl = existing.inputs.nodes.find(
        (i) => i.name === BASE_URL_INPUT,
      );
      if (baseUrl?.value !== this.apiBaseUrl) {
        const { updateCustomerConfigVariable: result } = await api.query<{
          updateCustomerConfigVariable: { errors: PayloadError[] };
        }>(UPDATE_CUSTOMER_CONNECTION, { input: { id: existing.id, inputs } });
        assertNoPayloadErrors("updateCustomerConfigVariable", result.errors);
      }
    }

    this.db
      .prepare(
        "UPDATE tenants SET prismatic_customer_id = ?, prismatic_api_base_url = ? WHERE id = ?",
      )
      .run(customerId, this.apiBaseUrl, tenant.id);
    tenant.prismaticCustomerId = customerId;
    tenant.prismaticApiBaseUrl = this.apiBaseUrl;
    console.log(
      `[prismatic] Provisioned tenant ${tenant.id} as customer ${customerId}.`,
    );
  }

  /** The Prismatic customer ID for the tenant, creating the customer if needed. */
  private async findOrCreateCustomer(
    api: PrismaticApi,
    tenant: Tenant,
  ): Promise<string> {
    const { customers } = await api.query<{
      customers: { nodes: { id: string }[] };
    }>(FIND_CUSTOMER, { externalId: tenant.id });
    if (customers.nodes[0]) return customers.nodes[0].id;

    const { createCustomer: result } = await api.query<{
      createCustomer: {
        customer: { id: string } | null;
        errors: PayloadError[];
      };
    }>(CREATE_CUSTOMER, {
      input: { name: prismaticCustomerName(tenant), externalId: tenant.id },
    });
    assertNoPayloadErrors("createCustomer", result.errors);
    if (!result.customer)
      throw new Error("createCustomer returned no customer.");
    return result.customer.id;
  }

  /** The ID of the `acme-api` org-activated customer connection. */
  private async findAcmeConnection(api: PrismaticApi): Promise<string> {
    if (this.scopedConfigVariableId) return this.scopedConfigVariableId;

    const stableKey = this.config.prismatic.acmeConnectionStableKey;
    const { scopedConfigVariables } = await api.query<{
      scopedConfigVariables: {
        nodes: {
          id: string;
          connection: { inputs: { nodes: { key: string }[] } } | null;
        }[];
      };
    }>(FIND_CONNECTION, { stableKey });

    const connection = scopedConfigVariables.nodes[0];
    if (!connection) {
      throw new Error(
        `Prismatic has no connection with the stable key "${stableKey}". Publish the Acme connector, then run: npm run setup:prismatic`,
      );
    }
    const inputKeys =
      connection.connection?.inputs.nodes.map((i) => i.key) ?? [];
    for (const key of [BASE_URL_INPUT, API_KEY_INPUT]) {
      if (!inputKeys.includes(key)) {
        throw new Error(
          `The "${stableKey}" connection has no "${key}" input. It must use the Acme connector's Acme API connection.`,
        );
      }
    }

    this.scopedConfigVariableId = connection.id;
    return connection.id;
  }
}
