/**
 * Sign in, sign out, and "who am I".
 *
 * Any non-empty password works: this is a demo. The first sign-in for an
 * email creates a tenant (one Prismatic customer) with seed data.
 */

import { Hono } from "hono";
import { z } from "zod";
import type { AppDeps, AppEnv } from "../app.ts";
import {
  endSession,
  findOrCreateUser,
  requireUser,
  startSession,
  toMe,
} from "../auth.ts";
import { readBody } from "../http.ts";

const loginSchema = z.object({
  email: z
    .string({ error: "Email is required." })
    .trim()
    .pipe(z.email("Enter a valid email address.")),
  password: z
    .string({ error: "Password is required." })
    .min(1, "Password is required."),
});

export function authRoutes(deps: AppDeps) {
  return new Hono<AppEnv>()
    .post("/auth/login", async (c) => {
      const { email } = await readBody(c, loginSchema);
      const { user, tenant } = findOrCreateUser(deps.db, deps.webhooks, email);
      await startSession(c, deps, user);
      // Create the Prismatic customer and its Acme connection in the
      // background. Sign-in doesn't wait for it, or fail if it fails.
      void deps.provisioner.ensure(tenant);
      return c.json(toMe(user, tenant, deps.config.publicUrl));
    })
    .post("/auth/logout", async (c) => {
      await endSession(c, deps);
      return c.body(null, 204);
    })
    .get("/me", requireUser(deps), (c) => {
      const user = c.var.user;
      if (!user) throw new Error("requireUser sets the user");
      return c.json(toMe(user, c.var.tenant, deps.config.publicUrl));
    });
}
