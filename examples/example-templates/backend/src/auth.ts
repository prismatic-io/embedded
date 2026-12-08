/**
 * Who is calling, and for which tenant.
 *
 * People sign in with any password (it's a demo) and get a session cookie.
 * Machines (Prismatic integrations and the Acme connector) send
 * `Authorization: Bearer <tenant API key>` (`acme_tk_...`), which identifies
 * the tenant. The backend puts each tenant's key in Prismatic for them, in an
 * org-activated customer connection (see prismatic/provision.ts), so
 * customers never paste a key.
 */

import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import type { AppDeps, AppEnv } from "./app.ts";
import {
  type Database,
  newId,
  now,
  type Row,
  randomString,
  transaction,
} from "./db.ts";
import { ApiError } from "./http.ts";
import { randomCompanyName, seedTenant } from "./seed.ts";
import type { Webhooks } from "./webhooks.ts";

export const SESSION_COOKIE = "acme_session";
const SESSION_DAYS = 30;

export interface Tenant {
  id: string;
  name: string;
  apiKey: string;
  /** Set once provisioning in Prismatic has succeeded. */
  prismaticCustomerId: string | null;
  /** The `baseUrl` the tenant's Acme connection in Prismatic holds. */
  prismaticApiBaseUrl: string | null;
}

export interface User {
  id: string;
  tenantId: string;
  email: string;
  name: string;
}

/** What `GET /api/me` and `POST /api/auth/login` return. */
export interface Me {
  user: { id: string; email: string; name: string };
  tenant: { id: string; name: string; apiKey: string; apiBaseUrl: string };
}

export function toMe(user: User, tenant: Tenant, publicUrl: string): Me {
  return {
    user: { id: user.id, email: user.email, name: user.name },
    tenant: {
      id: tenant.id,
      name: tenant.name,
      apiKey: tenant.apiKey,
      apiBaseUrl: `${publicUrl}/api`,
    },
  };
}

const toTenant = (row: Row): Tenant => ({
  id: row.id as string,
  name: row.name as string,
  apiKey: row.api_key as string,
  prismaticCustomerId: row.prismatic_customer_id as string | null,
  prismaticApiBaseUrl: row.prismatic_api_base_url as string | null,
});

const toUser = (row: Row): User => ({
  id: row.id as string,
  tenantId: row.tenant_id as string,
  email: row.email as string,
  name: row.name as string,
});

/** "jane.doe+demo@example.com" becomes "Jane Doe". */
export function nameFromEmail(email: string): string {
  const local = email.split("@")[0].split("+")[0];
  const words = local.split(/[._-]+/).filter(Boolean);
  if (words.length === 0) return email;
  return words.map((word) => word[0].toUpperCase() + word.slice(1)).join(" ");
}

export function getTenant(db: Database, id: string): Tenant | undefined {
  const row = db.prepare("SELECT * FROM tenants WHERE id = ?").get(id) as
    | Row
    | undefined;
  return row && toTenant(row);
}

/**
 * Returns the user for `email`. The first time an email signs in, this
 * creates a tenant with a random company name, the user, and seed data.
 */
export function findOrCreateUser(
  db: Database,
  webhooks: Webhooks,
  email: string,
): { user: User; tenant: Tenant } {
  const normalized = email.trim().toLowerCase();
  const existing = db
    .prepare("SELECT * FROM users WHERE email = ?")
    .get(normalized) as Row | undefined;
  if (existing) {
    const user = toUser(existing);
    return { user, tenant: getTenant(db, user.tenantId) as Tenant };
  }

  return transaction(db, () => {
    const createdAt = now();
    const tenant: Tenant = {
      id: newId("ten"),
      name: randomCompanyName(),
      apiKey: `acme_tk_${randomString(32)}`,
      prismaticCustomerId: null,
      prismaticApiBaseUrl: null,
    };
    db.prepare(
      "INSERT INTO tenants (id, name, api_key, issue_seq, created_at) VALUES (?, ?, ?, 1, ?)",
    ).run(tenant.id, tenant.name, tenant.apiKey, createdAt);

    const user: User = {
      id: newId("usr"),
      tenantId: tenant.id,
      email: normalized,
      name: nameFromEmail(normalized),
    };
    db.prepare(
      "INSERT INTO users (id, tenant_id, email, name, created_at) VALUES (?, ?, ?, ?, ?)",
    ).run(user.id, tenant.id, user.email, user.name, createdAt);

    seedTenant({ db, webhooks, tenantId: tenant.id }, user.email);
    return { user, tenant };
  });
}

// --- Sessions ---------------------------------------------------------------

export async function startSession(
  c: Context,
  { db, config }: AppDeps,
  user: User,
): Promise<void> {
  const id = newId("ses");
  const createdAt = new Date();
  const expiresAt = new Date(
    createdAt.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000,
  );
  db.prepare(
    "INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
  ).run(id, user.id, createdAt.toISOString(), expiresAt.toISOString());

  // The cookie holds the session ID, signed with SESSION_SECRET.
  await setSignedCookie(c, SESSION_COOKIE, id, config.sessionSecret, {
    httpOnly: true,
    sameSite: "Lax",
    secure: config.publicUrl.startsWith("https://"),
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export async function endSession(c: Context, { db, config }: AppDeps) {
  const id = await getSignedCookie(c, config.sessionSecret, SESSION_COOKIE);
  if (id) db.prepare("DELETE FROM sessions WHERE id = ?").run(id);
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
}

/** The signed-in user and their tenant, from the session cookie. */
async function userFromSession(
  c: Context,
  { db, config }: AppDeps,
): Promise<{ user: User; tenant: Tenant } | undefined> {
  const id = await getSignedCookie(c, config.sessionSecret, SESSION_COOKIE);
  if (!id) return undefined;

  const row = db
    .prepare(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.expires_at > ?`,
    )
    .get(id, now()) as Row | undefined;
  if (!row) return undefined;

  const user = toUser(row);
  return { user, tenant: getTenant(db, user.tenantId) as Tenant };
}

// --- API keys ---------------------------------------------------------------

/** The tenant whose API key this is. Throws a 401 if there's none. */
function tenantFromApiKey(db: Database, key: string): Tenant {
  const row = db.prepare("SELECT * FROM tenants WHERE api_key = ?").get(key) as
    | Row
    | undefined;
  if (!row) {
    throw new ApiError(401, "invalid_api_key", "The API key is not valid.");
  }
  return toTenant(row);
}

// --- Middleware -------------------------------------------------------------

const signInRequired = () =>
  new ApiError(401, "unauthorized", "Sign in to continue.");

/** Requires a signed-in person. Sets `c.var.user` and `c.var.tenant`. */
export const requireUser =
  (deps: AppDeps): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    const session = await userFromSession(c, deps);
    if (!session) throw signInRequired();
    c.set("user", session.user);
    c.set("tenant", session.tenant);
    await next();
  };

/**
 * Requires a signed-in person or a tenant API key. Sets `c.var.tenant`, and
 * `c.var.user` for people. A `Bearer` key wins over a session cookie.
 */
export const requireTenant =
  (deps: AppDeps): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    const authorization = c.req.header("Authorization");
    if (authorization) {
      const [scheme, key] = authorization.split(" ");
      if (scheme?.toLowerCase() !== "bearer" || !key) {
        throw new ApiError(
          401,
          "unauthorized",
          "Send the API key as Authorization: Bearer <key>.",
        );
      }
      c.set("tenant", tenantFromApiKey(deps.db, key.trim()));
    } else {
      const session = await userFromSession(c, deps);
      if (!session) throw signInRequired();
      c.set("user", session.user);
      c.set("tenant", session.tenant);
    }
    await next();
  };
