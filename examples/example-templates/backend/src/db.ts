/**
 * The SQLite database, using Node's built-in `node:sqlite` so there's no
 * native module to build. Tables are created on startup; to add a column,
 * add it here and delete your local `data/acme.db` (it's demo data).
 */

import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type Database = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tenants (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  api_key     TEXT NOT NULL UNIQUE,
  issue_seq   INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  -- Set once the Prismatic customer and its Acme connection exist
  -- (see prismatic/provision.ts), with the API base URL the connection has.
  prismatic_customer_id  TEXT,
  prismatic_api_base_url TEXT
);

CREATE TABLE IF NOT EXISTS users (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email       TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS contacts (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  first_name  TEXT NOT NULL,
  last_name   TEXT NOT NULL,
  email       TEXT NOT NULL,
  phone       TEXT,
  company     TEXT,
  title       TEXT,
  status      TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS contacts_tenant ON contacts(tenant_id, created_at);

CREATE TABLE IF NOT EXISTS issues (
  id             TEXT PRIMARY KEY,
  tenant_id      TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  key            TEXT NOT NULL,
  title          TEXT NOT NULL,
  description    TEXT NOT NULL,
  status         TEXT NOT NULL,
  priority       TEXT NOT NULL,
  assignee_email TEXT,
  contact_id     TEXT REFERENCES contacts(id) ON DELETE SET NULL,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  UNIQUE (tenant_id, key)
);
CREATE INDEX IF NOT EXISTS issues_tenant ON issues(tenant_id, created_at);

CREATE TABLE IF NOT EXISTS webhook_subscriptions (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  url         TEXT NOT NULL,
  events      TEXT NOT NULL,
  secret      TEXT NOT NULL,
  description TEXT,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id              TEXT PRIMARY KEY,
  subscription_id TEXT NOT NULL,
  tenant_id       TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  event           TEXT NOT NULL,
  payload         TEXT NOT NULL,
  status          TEXT NOT NULL,
  attempts        INTEGER NOT NULL DEFAULT 0,
  response_status INTEGER,
  error           TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS deliveries_tenant ON webhook_deliveries(tenant_id, created_at);
`;

/** Opens (and creates, if needed) the database. Use ":memory:" in tests. */
export function openDatabase(path: string): Database {
  if (path !== ":memory:") {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  return db;
}

/**
 * Runs `fn` in a transaction, rolling back if it throws. Inside another
 * transaction, `fn` simply joins it.
 */
export function transaction<T>(db: Database, fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec("BEGIN");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

/** `length` random lowercase base32 characters. */
export function randomString(length: number): string {
  // 256 is a multiple of 32, so masking each byte keeps the result uniform.
  return Array.from(randomBytes(length), (byte) => BASE32[byte & 31]).join("");
}

export type IdPrefix = "ten" | "usr" | "con" | "iss" | "whk" | "dlv" | "ses";

/** A prefixed ID, such as `con_k3x...`. */
export function newId(prefix: IdPrefix): string {
  return `${prefix}_${randomString(20)}`;
}

/** The current time as an ISO 8601 UTC string. */
export function now(): string {
  return new Date().toISOString();
}

/** A row as `node:sqlite` returns it. */
export type Row = Record<string, string | number | null>;
