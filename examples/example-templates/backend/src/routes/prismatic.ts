/** `GET /api/prismatic/token`: a Prismatic JWT for the signed-in user. */

import { Hono } from "hono";
import type { AppDeps, AppEnv } from "../app.ts";
import { requireUser } from "../auth.ts";
import {
  requirePrismaticConfig,
  signPrismaticToken,
  TOKEN_VALID_SECONDS,
} from "../prismatic/token.ts";

/** How long to wait for provisioning before issuing the token anyway. */
const PROVISIONING_WAIT_MS = 10_000;

export function prismaticRoutes(deps: AppDeps) {
  return new Hono<AppEnv>().get("/token", requireUser(deps), async (c) => {
    const { url } = requirePrismaticConfig(deps.config);
    const user = c.var.user;
    if (!user) throw new Error("requireUser sets the user");
    const tenant = c.var.tenant;

    // If the tenant's Prismatic customer and Acme connection aren't set up
    // yet (say, the first attempt at sign-in failed), try again now, so the
    // connection exists before the user deploys an integration.
    if (deps.provisioner.needsProvisioning(tenant)) {
      await Promise.race([
        deps.provisioner.ensure(tenant),
        new Promise((resolve) =>
          setTimeout(resolve, PROVISIONING_WAIT_MS).unref(),
        ),
      ]);
    }

    return c.json({
      token: signPrismaticToken(deps.config, user, tenant),
      expiresIn: TOKEN_VALID_SECONDS,
      prismaticUrl: url,
    });
  });
}
