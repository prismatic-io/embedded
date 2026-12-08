/**
 * Signs the JWT that the frontend passes to Prismatic's embedded SDK and
 * Solis, and that the AI assistant sends to Prismatic's MCP flow server.
 *
 * Prismatic trusts the token because it's signed with your organization's
 * embedding signing key (Settings > Embedded in Prismatic). Each Acme tenant
 * is one Prismatic customer: `customer` is the tenant ID, which becomes the
 * customer's external ID, and Prismatic creates the customer on first use.
 * See https://prismatic.io/docs/embed/authenticate-users/
 */

import jsonwebtoken from "jsonwebtoken";
import type { Tenant, User } from "../auth.ts";
import type { Config } from "../config.ts";
import { ApiError } from "../http.ts";

/** How long a token is valid. The frontend refreshes it before it expires. */
export const TOKEN_VALID_SECONDS = 10 * 60;

/** Throws a 503 that lists what's missing if tokens can't be signed. */
export function requirePrismaticConfig(config: Config) {
  const { url, organization, signingKey, problems } = config.prismatic;
  if (!url || !organization || !signingKey) {
    throw new ApiError(
      503,
      "prismatic_not_configured",
      `Prismatic is not configured. ${problems.join(" ")} See .env.example.`,
    );
  }
  return { url, organization, signingKey };
}

/**
 * The tenant's customer name in Prismatic. Customer names must be unique in
 * an organization, and random company names can repeat, so add the tenant ID.
 */
export const prismaticCustomerName = (tenant: Tenant) =>
  `${tenant.name} (${tenant.id})`;

export function signPrismaticToken(config: Config, user: User, tenant: Tenant) {
  const { organization, signingKey } = requirePrismaticConfig(config);
  const issuedAt = Math.floor(Date.now() / 1000);

  return jsonwebtoken.sign(
    {
      sub: user.id,
      external_id: user.id,
      name: user.name,
      email: user.email,
      organization,
      customer: tenant.id,
      customer_name: prismaticCustomerName(tenant),
      role: "admin",
      nbf: issuedAt,
      iat: issuedAt,
      exp: issuedAt + TOKEN_VALID_SECONDS,
    },
    signingKey,
    { algorithm: "RS256" },
  );
}
