/**
 * One-time Prismatic setup: creates the reusable connections that the
 * integrations refer to by stable key.
 *
 * - `acme-api`: an org-activated customer connection (the Acme connector's
 *   `acmeConnection`). Your organization sets each customer's values; the
 *   backend fills them in per tenant (see src/prismatic/provision.ts).
 * - `chatter-oauth` and `pipeline-crm-oauth`: customer-activated OAuth 2.0
 *   connections to the pretend apps. Your organization supplies the OAuth
 *   app (URLs, client ID and secret); each customer signs in and approves.
 *
 * In the API, both kinds have variableScope "customer"; managedBy says who
 * sets the values: "org" (org-activated customer) or "customer"
 * (customer-activated).
 *
 * Run it once, after publishing the connectors in ../connectors, with
 * PRISMATIC_URL, PRISMATIC_REFRESH_TOKEN, and PUBLIC_URL set in ../.env:
 *
 *   npm run setup:prismatic
 *
 * It skips any connection whose stable key already exists. The OAuth URLs
 * use PUBLIC_URL, so if that changes (a new tunnel URL), update the URLs on
 * the two OAuth connections in Prismatic, or delete them and run this again.
 */

import { loadConfig } from "../src/config.ts";
import {
  assertNoPayloadErrors,
  type PayloadError,
  PrismaticApi,
} from "../src/prismatic/graphql.ts";

interface ConnectionSpec {
  /** Display name in Prismatic. */
  key: string;
  stableKey: string;
  description: string;
  /** The connector's component key and the connection's key in it. */
  componentKey: string;
  connectionKey: string;
  managedBy: "org" | "customer";
  /** Values your organization sets for every customer. */
  inputs: Record<string, string>;
}

async function main() {
  const config = loadConfig();
  const { url, refreshToken, acmeConnectionStableKey } = config.prismatic;
  if (!url || !refreshToken) {
    throw new Error(
      "Set PRISMATIC_URL and PRISMATIC_REFRESH_TOKEN in .env first. Get a refresh token with: prism me:token --type refresh",
    );
  }
  const api = new PrismaticApi(url, refreshToken);
  const { clientId, clientSecret } = config.mockOAuth;
  const oauthInputs = (slug: string, scopes: string) => ({
    authorizeUrl: `${config.publicUrl}/mock/${slug}/oauth/authorize`,
    tokenUrl: `${config.publicUrl}/mock/${slug}/oauth/token`,
    scopes,
    clientId,
    clientSecret,
  });

  const connections: ConnectionSpec[] = [
    {
      key: "Acme API",
      stableKey: acmeConnectionStableKey,
      description:
        "Each customer's Acme API base URL and API key. The Acme backend sets these when a tenant signs in.",
      componentKey: "acme-app",
      connectionKey: "acmeConnection",
      managedBy: "org",
      inputs: {},
    },
    {
      key: "Chatter",
      stableKey: "chatter-oauth",
      description:
        "Customers connect their own Chatter workspace (the pretend chat app).",
      componentKey: "chatter",
      connectionKey: "chatterOAuth",
      managedBy: "customer",
      inputs: oauthInputs("chat", "channels:read chat:write"),
    },
    {
      key: "Pipeline CRM",
      stableKey: "pipeline-crm-oauth",
      description:
        "Customers connect their own Pipeline CRM workspace (the pretend CRM).",
      componentKey: "pipeline-crm",
      connectionKey: "pipelineCrmOAuth",
      managedBy: "customer",
      inputs: oauthInputs("crm", "contacts:read contacts:write"),
    },
  ];

  let failed = false;
  for (const spec of connections) {
    try {
      console.log(await ensureConnection(api, spec));
    } catch (error) {
      failed = true;
      console.error(
        `${spec.stableKey}: ${error instanceof Error ? error.message : error}`,
      );
    }
  }
  if (failed) process.exit(1);
}

async function ensureConnection(
  api: PrismaticApi,
  spec: ConnectionSpec,
): Promise<string> {
  const { scopedConfigVariables } = await api.query<{
    scopedConfigVariables: {
      nodes: { id: string; key: string; defaultForComponent: boolean }[];
    };
  }>(
    `query ($stableKey: String!) {
      scopedConfigVariables(stableKey: $stableKey) {
        nodes { id key defaultForComponent }
      }
    }`,
    { stableKey: spec.stableKey },
  );
  const existing = scopedConfigVariables.nodes[0];
  if (existing) {
    if (existing.defaultForComponent) {
      return `${spec.stableKey}: already exists (${existing.key}). Skipped.`;
    }
    await allowForWorkflows(api, existing.id);
    return `${spec.stableKey}: already exists (${existing.key}). Turned on "Use for workflows".`;
  }

  // Find the connection definition in the latest published connector.
  const { components } = await api.query<{
    components: {
      nodes: { connections: { nodes: { id: string; key: string }[] } }[];
    };
  }>(
    `query ($key: String!) {
      components(key: $key, public: false) {
        nodes { connections { nodes { id key } } }
      }
    }`,
    { key: spec.componentKey },
  );
  const connection = components.nodes[0]?.connections.nodes.find(
    (node) => node.key === spec.connectionKey,
  );
  if (!connection) {
    throw new Error(
      `Couldn't find the "${spec.componentKey}" connector's "${spec.connectionKey}" connection. Publish the connector first (npm run publish in its folder under connectors/).`,
    );
  }

  const { createScopedConfigVariable: result } = await api.query<{
    createScopedConfigVariable: {
      scopedConfigVariable: { id: string } | null;
      errors: PayloadError[];
    };
  }>(
    `mutation ($input: CreateScopedConfigVariableInput!) {
      createScopedConfigVariable(input: $input) {
        scopedConfigVariable { id }
        errors { field messages }
      }
    }`,
    {
      input: {
        key: spec.key,
        stableKey: spec.stableKey,
        description: spec.description,
        variableScope: "customer",
        managedBy: spec.managedBy,
        connection: connection.id,
        // "Use for workflows": lets customers pick this connection in the
        // embedded workflow builder without entering credentials.
        defaultForComponent: true,
        inputs: Object.entries(spec.inputs).map(([name, value]) => ({
          name,
          type: "value",
          value,
        })),
      },
    },
  );
  assertNoPayloadErrors("createScopedConfigVariable", result.errors);
  return `${spec.stableKey}: created (${result.scopedConfigVariable?.id}).`;
}

/** Turns on "Use for workflows" for an existing connection. */
async function allowForWorkflows(api: PrismaticApi, id: string) {
  const { updateScopedConfigVariable: result } = await api.query<{
    updateScopedConfigVariable: { errors: PayloadError[] };
  }>(
    `mutation ($input: UpdateScopedConfigVariableInput!) {
      updateScopedConfigVariable(input: $input) { errors { field messages } }
    }`,
    { input: { id, defaultForComponent: true } },
  );
  assertNoPayloadErrors("updateScopedConfigVariable", result.errors);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
