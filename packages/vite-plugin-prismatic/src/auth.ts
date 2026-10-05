import type { IncomingMessage, ServerResponse } from "node:http";
import jsonwebtoken from "jsonwebtoken";

/**
 * The claims the dev server signs into a Prismatic embedded JWT.
 *
 * `signingKey` is an RS256 private key, so a populated config is a secret: keep
 * it in a gitignored file and import it into your vite config rather than
 * committing values here.
 */
export interface PrismaticConfig {
  prismaticUrl: string;
  sub: string;
  external_id?: string;
  name?: string;
  organization: string;
  customer: string;
  customerName?: string;
  role?: "admin" | "user";
  tokenValidSeconds: number;
  signingKey: string;
}

export interface PrismaticAuthOptions {
  /** The claims signed at the auth route. */
  config: PrismaticConfig;
  /**
   * Extra identities, each served at `<auth route>/<name>`. Each is merged over
   * `config`, so an identity usually only overrides `sub`, `customer`, `name`
   * or `role`.
   */
  identities?: Record<string, Partial<PrismaticConfig>>;
  /** Auth route path under the route prefix. Defaults to `api/authenticate`. */
  path?: string;
}

export const DEFAULT_AUTH_PATH = "api/authenticate";

const sign = (config: PrismaticConfig): string => {
  const issuedAt = Math.floor(Date.now() / 1000);

  return jsonwebtoken.sign(
    {
      sub: config.sub,
      external_id: config.external_id,
      name: config.name,
      organization: config.organization,
      customer: config.customer,
      customer_name: config.customerName,
      nbf: issuedAt,
      iat: issuedAt,
      exp: issuedAt + config.tokenValidSeconds,
      role: config.role,
    },
    config.signingKey,
    { algorithm: "RS256" },
  );
};

const respond = (res: ServerResponse, statusCode: number, body: unknown) => {
  res.statusCode = statusCode;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(body));
};

/**
 * Handles requests mounted at the auth route. `req.url` is relative to the
 * mount point, so `/` is the base identity and `/<name>` a named one.
 *
 * A token is signed per request rather than once at startup: `exp` is relative
 * to signing time, and a dev server outlives `tokenValidSeconds` routinely.
 */
export const createAuthHandler =
  ({ config, identities = {} }: PrismaticAuthOptions) =>
  (req: IncomingMessage, res: ServerResponse) => {
    const name = decodeURIComponent(
      (req.url ?? "/").split("?")[0].replace(/^\/+|\/+$/g, ""),
    );
    if (name !== "" && !Object.hasOwn(identities, name)) {
      respond(res, 404, { error: `Unknown identity: ${name}` });
      return;
    }

    try {
      const identity = name === "" ? {} : identities[name];
      respond(res, 200, { token: sign({ ...config, ...identity }) });
    } catch (err) {
      respond(res, 500, {
        error: err instanceof Error ? err.message : "Unknown error signing JWT",
      });
    }
  };
