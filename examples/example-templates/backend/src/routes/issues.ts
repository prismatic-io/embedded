/**
 * `/api/issues`: list, create, read, update, and delete issues. Single-issue
 * routes accept the `iss_...` ID or the key, such as `ACME-12`.
 */

import { Hono } from "hono";
import { type AppDeps, type AppEnv, scopeOf } from "../app.ts";
import { requireTenant } from "../auth.ts";
import { listQuerySchema, readBody, validate } from "../http.ts";
import {
  createIssue,
  createIssueSchema,
  deleteIssue,
  getIssue,
  issueFiltersSchema,
  listIssues,
  updateIssue,
  updateIssueSchema,
} from "../records/issues.ts";

export function issueRoutes(deps: AppDeps) {
  return new Hono<AppEnv>()
    .use(requireTenant(deps))
    .get("/", (c) => {
      const query = validate(listQuerySchema, c.req.query());
      const filters = validate(issueFiltersSchema, c.req.query());
      return c.json(listIssues(scopeOf(deps, c.var.tenant), query, filters));
    })
    .post("/", async (c) => {
      const input = await readBody(c, createIssueSchema);
      return c.json(createIssue(scopeOf(deps, c.var.tenant), input), 201);
    })
    .get("/:idOrKey", (c) => {
      const scope = scopeOf(deps, c.var.tenant);
      return c.json(getIssue(scope, c.req.param("idOrKey")));
    })
    .patch("/:idOrKey", async (c) => {
      const patch = await readBody(c, updateIssueSchema);
      const scope = scopeOf(deps, c.var.tenant);
      return c.json(updateIssue(scope, c.req.param("idOrKey"), patch));
    })
    .delete("/:idOrKey", (c) => {
      deleteIssue(scopeOf(deps, c.var.tenant), c.req.param("idOrKey"));
      return c.body(null, 204);
    });
}
