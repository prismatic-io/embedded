/**
 * Builds the HTTP app. Every Acme API route lives under /api, one file per
 * resource in routes/. The pretend third-party apps live under /mock. `server.ts` starts it; tests call `createApp` with an
 * in-memory database.
 */

import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { Tenant, User } from "./auth.ts";
import type { Config } from "./config.ts";
import type { Database } from "./db.ts";
import { ApiError } from "./http.ts";
import { mockAppRoutes } from "./mock-apps/index.ts";
import type { PrismaticProvisioner } from "./prismatic/provision.ts";
import type { TenantScope } from "./records/scope.ts";
import { authRoutes } from "./routes/auth.ts";
import { chatRoutes } from "./routes/chat.ts";
import { contactRoutes } from "./routes/contacts.ts";
import { issueRoutes } from "./routes/issues.ts";
import { prismaticRoutes } from "./routes/prismatic.ts";
import { webhookRoutes } from "./routes/webhooks.ts";
import type { Webhooks } from "./webhooks.ts";

/** Everything a route needs, passed in so tests can swap parts out. */
export interface AppDeps {
  config: Config;
  db: Database;
  webhooks: Webhooks;
  provisioner: PrismaticProvisioner;
}

/** Values the auth middleware sets on each request. */
export interface AppEnv {
  Variables: {
    tenant: Tenant;
    /** Unset for machine calls (API keys). */
    user: User | undefined;
  };
}

/** The tenant-scoped handle that the record functions take. */
export const scopeOf = (
  { db, webhooks }: AppDeps,
  tenant: Tenant,
): TenantScope => ({ db, webhooks, tenantId: tenant.id });

export function createApp(deps: AppDeps): Hono<AppEnv> {
  const api = new Hono<AppEnv>()
    .get("/health", (c) => c.json({ ok: true }))
    .route("/", authRoutes(deps))
    .route("/contacts", contactRoutes(deps))
    .route("/issues", issueRoutes(deps))
    .route("/webhooks", webhookRoutes(deps))
    .route("/prismatic", prismaticRoutes(deps))
    .route("/chat", chatRoutes(deps))
    .all("*", (c) => {
      throw new ApiError(
        404,
        "not_found",
        `No route for ${c.req.method} ${c.req.path}.`,
      );
    });

  const app = new Hono<AppEnv>()
    .route("/api", api)
    // Pretend third-party apps (Chatter, Pipeline CRM) for demos.
    .route("/mock", mockAppRoutes(deps));

  app.onError((error, c) => {
    if (error instanceof ApiError) {
      return c.json(error.toJSON(), error.status);
    }
    if (error instanceof HTTPException) {
      return error.getResponse();
    }
    console.error(error);
    return c.json(
      { error: { code: "internal_error", message: "Something went wrong." } },
      500,
    );
  });

  return app;
}
