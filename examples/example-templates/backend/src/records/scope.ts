import type { Database } from "../db.ts";
import type { Webhooks } from "../webhooks.ts";

/**
 * What every record function needs: the database, the webhook sender, and
 * the tenant whose records it may touch.
 */
export interface TenantScope {
  db: Database;
  webhooks: Webhooks;
  tenantId: string;
}
