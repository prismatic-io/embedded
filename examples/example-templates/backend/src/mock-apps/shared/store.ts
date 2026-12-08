/**
 * Storage shared by the pretend apps: accounts (one workspace each), browser
 * sessions, OAuth authorization codes, and tokens. Each app's own records
 * (channels, contacts) are in its folder. Everything lives in the same SQLite
 * file as Acme, in tables prefixed `mock_`.
 */

import { type Database, now, type Row, randomString } from "../../db.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS mock_accounts (
  id             TEXT PRIMARY KEY,
  app            TEXT NOT NULL,
  email          TEXT NOT NULL,
  name           TEXT NOT NULL,
  workspace_name TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  UNIQUE (app, email)
);

CREATE TABLE IF NOT EXISTS mock_sessions (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL REFERENCES mock_accounts(id) ON DELETE CASCADE,
  expires_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mock_oauth_codes (
  code         TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL REFERENCES mock_accounts(id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  scope        TEXT NOT NULL,
  expires_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mock_oauth_tokens (
  token       TEXT PRIMARY KEY,
  kind        TEXT NOT NULL, -- "access" or "refresh"
  account_id  TEXT NOT NULL REFERENCES mock_accounts(id) ON DELETE CASCADE,
  scope       TEXT NOT NULL,
  expires_at  TEXT, -- null: never (refresh tokens)
  created_at  TEXT NOT NULL
);
`;

export function createMockTables(db: Database, appSchema: string): void {
  db.exec(SCHEMA);
  db.exec(appSchema);
}

export interface Account {
  id: string;
  app: string;
  email: string;
  name: string;
  workspaceName: string;
}

const toAccount = (row: Row): Account => ({
  id: row.id as string,
  app: row.app as string,
  email: row.email as string,
  name: row.name as string,
  workspaceName: row.workspace_name as string,
});

/** "jane.doe@wayne.example" → "Jane Doe", and the workspace "Wayne". */
function namesFromEmail(email: string) {
  const [local, domain = ""] = email.split("@");
  const capitalize = (word: string) => word[0].toUpperCase() + word.slice(1);
  const name = local
    .split("+")[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map(capitalize)
    .join(" ");
  const company = domain.split(".")[0] || "My";
  return { name: name || email, workspaceName: capitalize(company) };
}

/**
 * Finds the account for `email` in this app, or creates it (and calls
 * `seed` to fill the new workspace).
 */
export function findOrCreateAccount(
  db: Database,
  app: string,
  email: string,
  seed: (db: Database, account: Account) => void,
): Account {
  const normalized = email.trim().toLowerCase();
  const existing = db
    .prepare("SELECT * FROM mock_accounts WHERE app = ? AND email = ?")
    .get(app, normalized) as Row | undefined;
  if (existing) return toAccount(existing);

  const account: Account = {
    id: `acct_${randomString(20)}`,
    app,
    email: normalized,
    ...namesFromEmail(normalized),
  };
  db.prepare(
    "INSERT INTO mock_accounts (id, app, email, name, workspace_name, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(
    account.id,
    app,
    account.email,
    account.name,
    account.workspaceName,
    now(),
  );
  seed(db, account);
  return account;
}

export function getAccount(db: Database, id: string): Account | undefined {
  const row = db.prepare("SELECT * FROM mock_accounts WHERE id = ?").get(id) as
    | Row
    | undefined;
  return row && toAccount(row);
}

// --- Browser sessions -------------------------------------------------------

const SESSION_DAYS = 30;

export function createSession(db: Database, accountId: string): string {
  const id = randomString(32);
  const expiresAt = new Date(
    Date.now() + SESSION_DAYS * 86_400_000,
  ).toISOString();
  db.prepare(
    "INSERT INTO mock_sessions (id, account_id, expires_at) VALUES (?, ?, ?)",
  ).run(id, accountId, expiresAt);
  return id;
}

export function accountForSession(
  db: Database,
  app: string,
  sessionId: string,
) {
  const row = db
    .prepare(
      `SELECT a.* FROM mock_sessions s JOIN mock_accounts a ON a.id = s.account_id
       WHERE s.id = ? AND s.expires_at > ? AND a.app = ?`,
    )
    .get(sessionId, now(), app) as Row | undefined;
  return row && toAccount(row);
}

export function deleteSession(db: Database, sessionId: string): void {
  db.prepare("DELETE FROM mock_sessions WHERE id = ?").run(sessionId);
}

// --- OAuth ------------------------------------------------------------------

export const ACCESS_TOKEN_SECONDS = 3600;
const CODE_SECONDS = 600;

export function createAuthorizationCode(
  db: Database,
  account: Account,
  redirectUri: string,
  scope: string,
): string {
  const code = randomString(32);
  const expiresAt = new Date(Date.now() + CODE_SECONDS * 1000).toISOString();
  db.prepare(
    "INSERT INTO mock_oauth_codes (code, account_id, redirect_uri, scope, expires_at) VALUES (?, ?, ?, ?, ?)",
  ).run(code, account.id, redirectUri, scope, expiresAt);
  return code;
}

/** Takes a code (codes work once). Undefined if unknown, used, or expired. */
export function redeemAuthorizationCode(
  db: Database,
  app: string,
  code: string,
) {
  const row = db
    .prepare(
      `SELECT c.* FROM mock_oauth_codes c JOIN mock_accounts a ON a.id = c.account_id
       WHERE c.code = ? AND a.app = ?`,
    )
    .get(code, app) as Row | undefined;
  if (!row) return undefined;
  db.prepare("DELETE FROM mock_oauth_codes WHERE code = ?").run(code);
  if ((row.expires_at as string) <= now()) return undefined;
  return {
    accountId: row.account_id as string,
    redirectUri: row.redirect_uri as string,
    scope: row.scope as string,
  };
}

/** Issues an access token, and a refresh token unless one is passed in. */
export function issueTokens(
  db: Database,
  app: string,
  accountId: string,
  scope: string,
  refreshToken?: string,
) {
  const accessToken = `${app}_at_${randomString(32)}`;
  const createdAt = now();
  const expiresAt = new Date(
    Date.now() + ACCESS_TOKEN_SECONDS * 1000,
  ).toISOString();
  db.prepare(
    "INSERT INTO mock_oauth_tokens (token, kind, account_id, scope, expires_at, created_at) VALUES (?, 'access', ?, ?, ?, ?)",
  ).run(accessToken, accountId, scope, expiresAt, createdAt);

  // Refresh tokens don't expire and are reused across refreshes.
  let refresh = refreshToken;
  if (!refresh) {
    refresh = `${app}_rt_${randomString(32)}`;
    db.prepare(
      "INSERT INTO mock_oauth_tokens (token, kind, account_id, scope, expires_at, created_at) VALUES (?, 'refresh', ?, ?, NULL, ?)",
    ).run(refresh, accountId, scope, createdAt);
  }

  return {
    access_token: accessToken,
    refresh_token: refresh,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_SECONDS,
    scope,
  };
}

/** The account and scope for a live token of `kind` in `app`. */
export function lookupToken(
  db: Database,
  app: string,
  kind: "access" | "refresh",
  token: string,
) {
  const row = db
    .prepare(
      `SELECT t.scope, t.expires_at, a.* FROM mock_oauth_tokens t
       JOIN mock_accounts a ON a.id = t.account_id
       WHERE t.token = ? AND t.kind = ? AND a.app = ?`,
    )
    .get(token, kind, app) as Row | undefined;
  if (!row) return undefined;
  if (row.expires_at !== null && (row.expires_at as string) <= now())
    return undefined;
  return { account: toAccount(row), scope: row.scope as string };
}
