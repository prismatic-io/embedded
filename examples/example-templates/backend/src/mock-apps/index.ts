/**
 * Pretend third-party apps for demos, so no one needs a real Slack or
 * HubSpot account. Each one is a separate fictional product with its own
 * sign-in, OAuth 2.0, API, and pages:
 *
 * - Chatter (team chat) at /mock/chat
 * - Pipeline CRM (sales CRM) at /mock/crm
 *
 * To add one, copy a folder, change its brand, scopes, records, and API,
 * and add it below.
 */

import { Hono } from "hono";
import type { AppDeps } from "../app.ts";
import { chatter } from "./chatter/index.ts";
import { pipelineCrm } from "./pipeline-crm/index.ts";
import { createMockApp } from "./shared/routes.ts";

export const MOCK_APPS = [chatter, pipelineCrm];

export function mockAppRoutes(deps: AppDeps) {
  const routes = new Hono();
  for (const definition of MOCK_APPS) {
    routes.route(`/${definition.slug}`, createMockApp(definition, deps));
  }
  return routes;
}
