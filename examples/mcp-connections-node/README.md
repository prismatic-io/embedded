# Solis connections: a Node-backed MCP App

A React connection manager rendered as an ordinary bundled MCP App. **No nested
Prismatic iframe, browser Solis bootstrap, JWT/session tool, platform fetch,
remote JavaScript fetch, or credentials in the UI.** OAuth consent uses the
host's `openLink`, not an iframe or popup.

```text
Bundled React App
  → host MCP Apps bridge
  → app-only MCP tools (stdio)
  → @prismatic-io/solis-core/node thin loader
  → frontend-published, content-addressed runtime
  → platform API
```

The optional `connections` runtime capability reuses frontend
`HeadlessConnectionsApi`, its queries, identity/role mapping, ownership checks,
and permissions. The SDK/npm distribution contains contracts and loader only.
This example replaces the old iframe-based list + Connect workflow; it does not
create credentials, disconnect accounts, or implement a full configuration wizard.

## Install and build

Requires Node 24, Bun, this embedded repository, and the coordinated frontend
repository containing the new connections runtime. Set `SOLIS_FRONTEND_ROOT` to
the **repository root containing `frontend/`**, not its inner app directory.

```sh
# From the embedded repository:
cd packages/solis-core
bun run build
cd ../../examples/mcp-connections-node
bun install --force
bun run build
export SOLIS_FRONTEND_ROOT="/absolute/path/to/attached/frontend"
```

Build the SDK **before** installing this standalone example. Bun copies its
local `file:` dependency; repeat `bun install --force` after rebuilding the SDK.
The example has its own lockfile and does not change monorepo workspace membership.

## Claude Desktop: credential-free fixture demo

```sh
bun run config:demo
```

This prints a ready-to-copy `mcpServers` entry with the exact absolute Node,
tsx-loader, and `demo.ts` paths for your checkout. Merge the entry into Claude
Desktop's existing config through **Settings → Developer → Edit Config**; do
not replace existing servers. Fully quit and reopen Claude Desktop, then ask:

> Use solis-connections-node-demo to open the connection manager.

Claude launches the stdio server itself. There is no HTTP MCP URL or separately
started process to connect. `bun run demo` alone waits for MCP input; it is not
a browser preview.

The demo builds the **actual frontend runtime publisher** into a temporary
directory, serves its immutable module and manifest from a loopback fake
platform, then uses the real SDK loader. The fixture token is intentionally
invalid outside the fake backend. No real credentials or tenant config are read.
The consent URL uses reserved `oauth.example.test`; it is **not a functioning
OAuth provider**. The automated browser test simulates completion. In Claude,
the list/Connect/link-request rendering can be checked, but this fixture will
remain Pending when refreshed because no real consent occurs.

### Manual host acceptance checklist

1. Open the card; confirm **Fixture OAuth** loads without a nested-frame error.
2. Confirm only the MCP App frame exists and the app requests no platform,
   token, or runtime URLs.
3. Click Connect; confirm the host asks to open the reserved fixture consent URL
   externally. Do not enter credentials there.
4. Refresh and verify the card remains usable. An unavailable/denied `openLink`
   must display an error rather than silently claim completion.
5. For a separately authorized real-tenant acceptance test, complete real
   consent externally and refresh; expect Connected and a disabled Connect.

**Claude Desktop rendering is not yet verified.** Passing the restrictive
browser harness removes the known architectural need for a forbidden nested
iframe, but is not proof of every Claude CSP/interaction policy.

## Real mode: explicit server-side API access token

Use `server.ts` instead of `demo.ts`; configure `PRISMATIC_URL` as a trusted
HTTPS platform origin and securely supply `PRISMATIC_ACCESS_TOKEN` in the server
process environment. Do not paste tokens into chat or commit them in client
configuration. The origin must serve a compatible published runtime advertising
`connections`; an older executions-only runtime fails clearly without breaking
existing execution reads.

The token must already be an authenticated **customer-scoped API access token**
whose platform `authenticatedUser` response identifies the customer and user.
Do not supply the original example's embedded JWT: its exchange/refresh flow is
not implemented here. The original local tenant config and signer are not read,
copied, or modified. Real mode currently uses one fixed token; restart with a
fresh token when it expires. Production hosts should supply a refresh-capable
`getAccessToken`, an application-authenticated session scope, and tenant
authorization. This is a local single-user stdio example, not a multi-tenant
remote MCP service.

`trustRemoteCode: true` means frontend-delivered code executes with Node process
privileges. A digest provides integrity, not a sandbox. Trust the platform
origin and its publisher. The fixture permits insecure **loopback only**;
real origins require HTTPS.

## Boundaries

- Only `open_connections` is model-visible. `list_connections` and
  `authorize_connection` declare `visibility: ["app"]`.
- All data, including consent URLs, are app-private result `_meta`; model-facing
  content is generic. No `structuredContent` contains connection details.
- List responses allowlist only ID, label, component label, status and connect
  permission. Inputs, metadata, redirect config, icon URLs and tokens are omitted.
- Responses are limited to 100 accounts with explicit `truncated` indication.
  Only IDs offered by that server's list may be authorized; tool schemas reject
  extra arguments. The runtime remains authoritative for fresh ownership and
  eligibility.
- App-only visibility is a host presentation boundary, **not authentication**.
  A stdio client can technically call those tools; process scope is the authority.
- The runtime re-reads before issuing consent. Consent URL is HTTPS-only and
  returned only when the user clicks Connect. No automatic connect/disconnect
  or backend mutation is initiated during development.
- No subscriptions are retained between snapshot calls. The UI uses explicit
  manual Refresh after external consent; it does not promise automatic completion.
- Resource CSP declares empty network/resource/frame domain allowances.
  No CSP weakening, wildcard domain allowances or Electron flags are used.

## Checks

```sh
bun run build
bun run typecheck
bun run test
# Uses an existing browser installation; does not install browsers globally:
SOLIS_BROWSER_CHANNEL=chrome bun run test:browser
```

Both tests require `SOLIS_FRONTEND_ROOT`. The stdio test launches the exact
absolute-path command from `/`, checks tools/resources, metadata-only secret
boundaries, allowlists, error handling and actual remote-runtime fetches. The
browser test uses the official `AppBridge` with a sandboxed app and
`frame-src blob: data:; connect-src 'none'`, drives an explicit Connect click,
simulates host consent completion, refreshes to ACTIVE, and asserts zero UI
network requests and no nested frames.

Pinned MCP dependencies: ext-apps **2.0.3**, client/server **2.0.0**.
See [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) for the
resource/tool-visibility and host bridge APIs.
