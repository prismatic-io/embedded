/** `/api/contacts`: list, create, read, update, and delete contacts. */

import { Hono } from "hono";
import { type AppDeps, type AppEnv, scopeOf } from "../app.ts";
import { requireTenant } from "../auth.ts";
import { listQuerySchema, readBody, validate } from "../http.ts";
import {
  createContact,
  createContactSchema,
  deleteContact,
  getContact,
  listContacts,
  updateContact,
  updateContactSchema,
} from "../records/contacts.ts";

export function contactRoutes(deps: AppDeps) {
  return new Hono<AppEnv>()
    .use(requireTenant(deps))
    .get("/", (c) => {
      const query = validate(listQuerySchema, c.req.query());
      return c.json(listContacts(scopeOf(deps, c.var.tenant), query));
    })
    .post("/", async (c) => {
      const input = await readBody(c, createContactSchema);
      return c.json(createContact(scopeOf(deps, c.var.tenant), input), 201);
    })
    .get("/:id", (c) => {
      return c.json(getContact(scopeOf(deps, c.var.tenant), c.req.param("id")));
    })
    .patch("/:id", async (c) => {
      const patch = await readBody(c, updateContactSchema);
      const scope = scopeOf(deps, c.var.tenant);
      return c.json(updateContact(scope, c.req.param("id"), patch));
    })
    .delete("/:id", (c) => {
      deleteContact(scopeOf(deps, c.var.tenant), c.req.param("id"));
      return c.body(null, 204);
    });
}
