/**
 * The parts every pretend app shares: sign-in pages, a browser session
 * cookie of its own, OAuth 2.0 (authorization code + refresh token), and
 * Bearer-token auth for its API. Each app supplies its brand, scopes, seed
 * data, viewer page, and API routes (see ../chatter and ../pipeline-crm).
 *
 * Routes, under /mock/<app>:
 *   GET  /                  the app's viewer (sign-in first)
 *   GET  /signin, POST /signin, POST /signout
 *   GET  /oauth/authorize   sign-in if needed, then the consent page
 *   POST /oauth/authorize   the consent form; redirects with code and state
 *   POST /oauth/token       authorization_code and refresh_token grants
 *   *    /api/...           the app's API, with `Authorization: Bearer <access token>`
 */

import type { Context } from "hono";
import { Hono } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import type { AppDeps } from "../../app.ts";
import type { Database } from "../../db.ts";
import { ApiError } from "../../http.ts";
import { type Brand, html, page, type Raw } from "./html.ts";
import {
  type Account,
  accountForSession,
  createAuthorizationCode,
  createMockTables,
  createSession,
  deleteSession,
  findOrCreateAccount,
  issueTokens,
  lookupToken,
  redeemAuthorizationCode,
} from "./store.ts";

export interface MockEnv {
  Variables: { account: Account };
}

export interface MockAppDefinition {
  /** URL segment: the app lives at /mock/<slug>. */
  slug: string;
  brand: Brand;
  /** Scopes the app knows, with the text the consent page shows. */
  scopes: Record<string, string>;
  /** Scopes granted when the client asks for none the app knows. */
  defaultScopes: string[];
  /** `CREATE TABLE IF NOT EXISTS` statements for the app's records. */
  schema: string;
  /** Fills a new workspace with demo data. */
  seed: (db: Database, account: Account) => void;
  /** The body of the signed-in viewer page. */
  viewer: (db: Database, account: Account, c: Context) => Raw;
  /** Adds the app's API routes. They run with `c.var.account` set. */
  api: (router: Hono<MockEnv>, db: Database) => void;
  /** Seconds between viewer auto-refreshes, if any. */
  refreshSeconds?: number;
}

export function createMockApp(def: MockAppDefinition, deps: AppDeps): Hono {
  const { db, config } = deps;
  createMockTables(db, def.schema);

  const base = `/mock/${def.slug}`;
  const cookieName = `mock_${def.slug}_session`;
  const secret = config.sessionSecret;
  const render = (
    title: string,
    body: Raw,
    extra: { header?: Raw; narrow?: boolean; refreshSeconds?: number } = {},
  ) => page(def.brand, { title, body, ...extra });

  const signedInAccount = async (c: Context) => {
    const id = await getSignedCookie(c, secret, cookieName);
    return id ? accountForSession(db, def.slug, id) : undefined;
  };

  /** Only follow `next` links that stay inside this app. */
  const safeNext = (next: unknown) =>
    typeof next === "string" &&
    (next === base ||
      next.startsWith(`${base}/`) ||
      next.startsWith(`${base}?`))
      ? next
      : base;

  const signOutButton = html`<form method="post" action="${base}/signout"><button>Sign out</button></form>`;

  const signInPage = (next: string, error?: string) =>
    render(
      "Sign in",
      html`<div class="card">
        <h1>Sign in to ${def.brand.name}</h1>
        <p class="muted">This is a pretend app for Acme demos. Any email and password work; a new email gets a new workspace.</p>
        ${error ? html`<p class="error">${error}</p>` : ""}
        <form method="post" action="${base}/signin">
          <input type="hidden" name="next" value="${next}">
          <label for="email">Email</label>
          <input id="email" name="email" type="email" required autofocus>
          <label for="password">Password</label>
          <input id="password" name="password" type="password" required>
          <div class="actions"><button class="button" type="submit">Sign in</button></div>
        </form>
      </div>`,
      { narrow: true },
    );

  /** The scopes to grant: the known ones requested, or the defaults. */
  const grantedScopes = (requested: unknown) => {
    const known = String(requested ?? "")
      .split(/[\s,]+/)
      .filter((scope) => scope in def.scopes);
    return [...new Set(known.length > 0 ? known : def.defaultScopes)];
  };

  const app = new Hono();

  // --- Viewer and sign-in ---------------------------------------------------

  const viewer = async (c: Context) => {
    const account = await signedInAccount(c);
    if (!account) {
      const { pathname, search } = new URL(c.req.url);
      return c.redirect(
        `${base}/signin?next=${encodeURIComponent(pathname + search)}`,
      );
    }
    return c.html(
      render(account.workspaceName, def.viewer(db, account, c), {
        header: html`<span>${account.email}</span>${signOutButton}`,
        refreshSeconds: def.refreshSeconds,
      }),
    );
  };
  app.get("/", viewer);

  app.get("/signin", (c) => c.html(signInPage(safeNext(c.req.query("next")))));

  app.post("/signin", async (c) => {
    const form = await c.req.parseBody();
    const email = String(form.email ?? "").trim();
    const next = safeNext(form.next);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !form.password) {
      return c.html(
        signInPage(next, "Enter an email address and any password."),
        422,
      );
    }
    const account = findOrCreateAccount(db, def.slug, email, def.seed);
    await setSignedCookie(
      c,
      cookieName,
      createSession(db, account.id),
      secret,
      {
        httpOnly: true,
        sameSite: "Lax",
        secure: config.publicUrl.startsWith("https://"),
        path: base,
        maxAge: 30 * 86_400,
      },
    );
    return c.redirect(next, 303);
  });

  app.post("/signout", async (c) => {
    const id = await getSignedCookie(c, secret, cookieName);
    if (id) deleteSession(db, id);
    deleteCookie(c, cookieName, { path: base });
    return c.redirect(`${base}/signin`, 303);
  });

  // --- OAuth 2.0 ------------------------------------------------------------

  const oauthError = (c: Context, message: string) =>
    c.html(
      render(
        "Can't connect",
        html`<div class="card"><h1>Can't connect</h1><p class="error">${message}</p></div>`,
        { narrow: true },
      ),
      400,
    );

  app.get("/oauth/authorize", async (c) => {
    const {
      client_id: clientId,
      redirect_uri: redirectUri,
      state = "",
      scope,
    } = c.req.query();
    if (clientId !== config.mockOAuth.clientId) {
      return oauthError(
        c,
        `Unknown client_id. ${def.brand.name} only knows the demo client set in MOCK_OAUTH_CLIENT_ID.`,
      );
    }
    if (!redirectUri || !URL.canParse(redirectUri))
      return oauthError(c, "redirect_uri is missing or not a URL.");

    const account = await signedInAccount(c);
    if (!account) {
      const here = `${base}/oauth/authorize?${new URL(c.req.url).searchParams}`;
      return c.redirect(`${base}/signin?next=${encodeURIComponent(here)}`);
    }

    const scopes = grantedScopes(scope);
    return c.html(
      render(
        "Allow access",
        html`<div class="card">
          <h1>Allow Acme to access your ${def.brand.name} workspace?</h1>
          <p class="muted">Signed in as ${account.email} · Workspace: ${account.workspaceName}</p>
          <p>Acme will be able to:</p>
          <ul class="scopes">${scopes.map((s) => html`<li>${def.scopes[s]} <span class="pill">${s}</span></li>`)}</ul>
          <form method="post" action="${base}/oauth/authorize">
            <input type="hidden" name="redirect_uri" value="${redirectUri}">
            <input type="hidden" name="state" value="${state}">
            <input type="hidden" name="scope" value="${scopes.join(" ")}">
            <div class="actions">
              <button class="button" name="decision" value="allow">Allow</button>
              <button class="button secondary" name="decision" value="deny">Cancel</button>
            </div>
          </form>
        </div>`,
        { narrow: true, header: signOutButton },
      ),
    );
  });

  app.post("/oauth/authorize", async (c) => {
    const account = await signedInAccount(c);
    if (!account) return c.redirect(`${base}/signin`, 303);
    const form = await c.req.parseBody();
    const redirectUri = String(form.redirect_uri ?? "");
    if (!URL.canParse(redirectUri))
      return oauthError(c, "redirect_uri is missing or not a URL.");

    const target = new URL(redirectUri);
    if (form.decision === "allow") {
      const scope = grantedScopes(form.scope).join(" ");
      target.searchParams.set(
        "code",
        createAuthorizationCode(db, account, redirectUri, scope),
      );
    } else {
      target.searchParams.set("error", "access_denied");
    }
    if (form.state) target.searchParams.set("state", String(form.state));
    return c.redirect(target.toString(), 303);
  });

  /** Token endpoint errors use the OAuth 2.0 shape (RFC 6749, section 5.2). */
  const tokenError = (
    c: Context,
    status: 400 | 401,
    error: string,
    description: string,
  ) => c.json({ error, error_description: description }, status);

  app.post("/oauth/token", async (c) => {
    // Form-encoded (the OAuth standard) or JSON.
    const isJson = c.req.header("Content-Type")?.includes("application/json");
    const body: Record<string, unknown> = isJson
      ? await c.req.json<Record<string, unknown>>().catch(() => ({}))
      : await c.req.parseBody();

    // Client credentials in the body, or in HTTP Basic auth.
    let clientId = body.client_id;
    let clientSecret = body.client_secret;
    const authorization = c.req.header("Authorization");
    if (authorization?.startsWith("Basic ")) {
      const decoded = Buffer.from(authorization.slice(6), "base64").toString();
      const separator = decoded.indexOf(":");
      clientId = decodeURIComponent(decoded.slice(0, separator));
      clientSecret = decodeURIComponent(decoded.slice(separator + 1));
    }
    if (
      clientId !== config.mockOAuth.clientId ||
      clientSecret !== config.mockOAuth.clientSecret
    ) {
      return tokenError(
        c,
        401,
        "invalid_client",
        "The client ID or secret is wrong.",
      );
    }

    if (body.grant_type === "authorization_code") {
      const grant = redeemAuthorizationCode(
        db,
        def.slug,
        String(body.code ?? ""),
      );
      if (!grant)
        return tokenError(
          c,
          400,
          "invalid_grant",
          "The code is unknown, used, or expired.",
        );
      if (body.redirect_uri && body.redirect_uri !== grant.redirectUri) {
        return tokenError(
          c,
          400,
          "invalid_grant",
          "redirect_uri doesn't match the authorization request.",
        );
      }
      return c.json(issueTokens(db, def.slug, grant.accountId, grant.scope));
    }

    if (body.grant_type === "refresh_token") {
      const refreshToken = String(body.refresh_token ?? "");
      const found = lookupToken(db, def.slug, "refresh", refreshToken);
      if (!found)
        return tokenError(
          c,
          400,
          "invalid_grant",
          "The refresh token is unknown.",
        );
      return c.json(
        issueTokens(db, def.slug, found.account.id, found.scope, refreshToken),
      );
    }

    return tokenError(
      c,
      400,
      "unsupported_grant_type",
      "Use authorization_code or refresh_token.",
    );
  });

  // --- API --------------------------------------------------------------------

  const api = new Hono<MockEnv>();
  api.use(async (c, next) => {
    const [scheme, token] = (c.req.header("Authorization") ?? "").split(" ");
    const found =
      scheme?.toLowerCase() === "bearer" && token
        ? lookupToken(db, def.slug, "access", token)
        : undefined;
    if (!found) {
      throw new ApiError(
        401,
        "invalid_token",
        "The access token is missing, unknown, or expired.",
      );
    }
    c.set("account", found.account);
    await next();
  });
  api.get("/me", (c) => {
    const { id, email, name, workspaceName } = c.var.account;
    return c.json({ id, email, name, workspace: { id, name: workspaceName } });
  });
  def.api(api, db);
  api.all("*", (c) => {
    throw new ApiError(
      404,
      "not_found",
      `No route for ${c.req.method} ${c.req.path}.`,
    );
  });
  app.route("/api", api);

  return app;
}
