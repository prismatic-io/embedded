/**
 * Starts the Acme API on PORT (default 4000).
 *
 * `npm run dev` runs this file with the settings in ../.env.
 */

import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { ConfigError, loadConfig } from "./config.ts";
import { openDatabase } from "./db.ts";
import { PrismaticProvisioner } from "./prismatic/provision.ts";
import { Webhooks } from "./webhooks.ts";

function start() {
  const config = loadConfig();
  const db = openDatabase(config.databasePath);
  const webhooks = new Webhooks(db);
  const provisioner = new PrismaticProvisioner(config, db);
  const app = createApp({ config, db, webhooks, provisioner });

  // Deliveries left pending by the last run pick up where they left off.
  webhooks.resumePending();

  for (const problem of config.prismatic.problems) {
    console.warn(
      `[prismatic] ${problem} Embedded Prismatic screens won't load.`,
    );
  }
  if (!config.prismatic.refreshToken) {
    console.warn(
      "[prismatic] PRISMATIC_REFRESH_TOKEN is not set: new tenants won't get a Prismatic customer or Acme connection.",
    );
  }
  if (!config.ai) {
    console.warn(
      "[chat] No OPENAI_API_KEY or ANTHROPIC_API_KEY: the AI assistant is off.",
    );
  }

  const server = serve({ fetch: app.fetch, port: config.port }, ({ port }) => {
    console.log(`Acme API listening on http://localhost:${port}/api`);
    console.log(`Database: ${config.databasePath}`);
  });

  const shutdown = () => {
    webhooks.close();
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

try {
  start();
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}
