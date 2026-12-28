# Frontend-deployed Solis runtime for Node

Solis business logic remains **frontend-owned and frontend-deployed**. The npm
package is a thin host/loader, not a second copy of platform queries or rules.
Existing browser `createClient`, React hooks, customer authentication, and the
iframe's `rc-1` contract are unchanged.

## Ownership

| Location | Owns |
| --- | --- |
| Frontend `src/headless/runtime/` | Queries, response mapping, validation, observed refresh, platform HTTP operations, and payload descriptor lookup |
| Frontend build/deployment | Self-contained ESM, immutable digest URLs, and the current manifest |
| `solis-core/node` | Manifest acquisition, compatibility, verified local cache, ESM loading, host capabilities, and session lifecycle |
| `solis-core/runtime` | Host ABI and public types/constants only; no domain implementation |

The browser frame imports the authoritative frontend source. The same source is
bundled into a self-contained Node-compatible artifact. No npm runtime business
module is imported by the Node client.

## Native consumer

```ts
import { createNodeClient } from "@prismatic-io/solis-core/node";

const client = createNodeClient({
  prismaticUrl,
  trustRemoteCode: true,
  session: {
    scope: `${tenantId}:${userId}`,
    getAccessToken: () => authManager.getAccessToken(),
  },
});

console.log(await client.runtimeInfo()); // host, contract, capabilities, sha256, module
const observation = await client.executions.get({ instanceId, executionId });
const reader = observation.state().getReader();
try {
  const snapshot = await reader.read();
  render(snapshot.value);
} finally {
  await reader.cancel();
  observation[Symbol.dispose]();
  client.dispose();
}
```

`createNodeClient` is synchronous and lazy. The first `runtimeInfo()` or operation
fetches `/headless/runtime/v1/manifest.json`, requires host ABI **1**, execution
contract **1**, and capability **executions**, then fetches and verifies the
SHA-256-named ESM before importing its local cached copy.

The frontend-delivered module receives generic `fetch`, a token callback, activity,
and session hooks. **That module**, not SDK code, constructs platform requests,
auth headers, GraphQL documents, and result mappings.

### Connection snapshots and consent

Artifacts advertising `connections` additionally support the native snapshot API:

```ts
const { items } = await client.connections.list({});
const current = await client.connections.get({ id: items[0].id });
// Only after an explicit user gesture:
const consent = await client.connections.authorize({ id: current.id });
```

The frontend runtime reuses the existing connection service and derives identity
and role from the authenticated platform response. It re-reads ownership and
eligibility before issuing consent. `authorize` returns the existing success/error
result with an HTTPS consent URL on success; the host must open that URL externally.
No create/disconnect methods are exposed. `list`/`get` return plain snapshots, not
the browser RPC's live targets. Refresh after external consent to see status updates.
Temporary observations and service watches are released before the call completes.

The SDK checks both the optional capability and runtime methods. Older ABI1
artifacts still support execution reads; only requested connections operations
reject with `SOLIS_RUNTIME_INCOMPATIBLE`. No connection queries or permission
rules are bundled in npm. See `examples/mcp-connections-node` for a server-only
credential boundary and a no-nested-iframe MCP App.

### Explicit flow-test action

This is a side-effecting operation, not an execution-history read. Only call it
when the user explicitly requests a test:

```ts
const scope = await client.executions.runFlowTest({
  instanceId: systemTestInstanceId,
  flowId,
  // Optional trigger inputs: payload, contentType, headers (strings).
});
const observation = await client.executions.get(scope);
```

The optional ABI1 extension advertises `flowTests`. The Node loader checks both
that capability and the runtime method before delegation. Older ABI1 artifacts
continue to support all existing reads; only this requested action rejects with
`SOLIS_RUNTIME_INCOMPATIBLE`. No mutation or domain mapping is bundled in npm.
The browser iframe contract is unchanged; this action is currently a native
runtime extension, not a new browser RPC method.

The frontend verifies that the instance is the integration's system test instance
and that its configured flows include `flowId`, then uses the existing
`testIntegrationFlow` mutation with `asynchronous: true`. Backend authorization
remains authoritative. The returned execution must identify the same instance
and flow. No execution ID is invented, and a response without one fails clearly.
Failure or cancellation after sending the mutation does not undo a started test;
do not automatically retry a test whose outcome is unknown.

For a bounded live log tail, artifacts advertising `recentExecutionLogs` support
`client.executions.logs({ instanceId, executionId, pageSize: 10, newestFirst: true })`.
Sorting and paging remain frontend/backend-owned; the host does not fetch all
pages or poll. Default log order remains oldest-first. Older artifacts reject
explicit newest-first requests in the Node host rather than silently displaying
the wrong page; consumers may deliberately fall back to a labeled first page.

### Session/update policy

- New clients/sessions acquire the latest advertised compatible manifest once.
  Incompatible manifests fail explicitly; there is no silent stale-code fallback.
- Existing sessions pin both contract and artifact digest. Deployment does not
  hot-swap code under active observations.
- Same-scope token refresh uses the newest callback but retains the pinned artifact.
- `setSession({ scope, getAccessToken })` with a different user/tenant scope revokes
  old APIs, closes observations, aborts acquisition, and resolves the current
  manifest for the new session.
- Endpoint changes require a new client.
- `dispose()` clears session resources and the token-provider reference. It does
  **not** unload Node ESM: imported modules can remain process-resident.

The host must change `scope` when identity changes and clear its own rendered data.
Already delivered bytes cannot be retracted. Login, token refresh, and secret
storage stay with the host; this does not introduce a new permission system.

## Run the deployment proof

Build/install the frontend's development dependencies first. Then, from embedded:

```sh
bun install --frozen-lockfile
SOLIS_FRONTEND_ROOT=/path/to/frontend-repository \
  bun run --filter @prismatic-io/solis-core proof:runtime
```

The proof:

1. Builds the real frontend runtime source into a temporary distribution.
2. Starts a plain persistent Node child using the built public SDK export.
3. Reads an execution through the downloaded frontend code and a loopback backend.
4. Changes **only a temporary copy of the frontend mapping source** and republishes.
5. Verifies a fresh session observes the changed mapping while the old session
   retains the original behavior.
6. Hashes the consumer and staged SDK distribution before/after, proving neither
   was edited, installed, or rebuilt during the update.

It checks that emitted consumer JavaScript contains no execution queries/mappers,
that runtime delivery carries no token, and that old artifacts survive publication.
Repository source is never temporarily edited. All servers/children are owned by
the proof and cleaned up. No platform credentials or real executions are used.

After building, run the same proof on Node 20:

```sh
SOLIS_FRONTEND_ROOT=/path/to/frontend-repository \
  mise exec node@20.17.0 -- bun run --filter @prismatic-io/solis-core proof:runtime:built
```

Other checks:

```sh
bun run --filter @prismatic-io/solis-core test -- --project runtime
bun run --filter @prismatic-io/solis-core typecheck:runtime
```

The native typecheck excludes DOM libraries. Loader tests cover compatibility,
integrity, cache tampering, session pinning, credential refresh, scope changes,
and disposal during acquisition. Frontend tests verify the actual platform
request implementation and existing MessagePort/browser contract.

## Trust and deployment limits

**This executes frontend-supplied code with full Node process privileges.**
`trustRemoteCode: true` is deliberate consent by the integrating host. Never set
it automatically for an untrusted workspace-provided URL. A worker or `vm` is not
a security sandbox. Production publisher allowlisting/signing and host trust UX
remain explicit follow-up decisions.

HTTPS is required by default. `allowInsecureLocalhost: true` permits HTTP only for
loopback development. Redirects are rejected. Tokens are not placed in manifests,
artifact URLs, or cache files. The token callback is not invoked to bootstrap code.

Hashes establish byte integrity against the trusted manifest, **not publisher
authenticity**. Cache storage must be trusted and not maliciously modified
concurrently; file checks are not a defense against an attacker controlling the
process or user account. Corrupt cached bytes fail closed rather than being
silently executed or overwritten.

The frontend builder writes modules before atomically replacing its local
manifest and retains previous modules. Production deployment must preserve that
ordering/retention and configure manifest versus immutable-artifact cache headers.
Cross-deployment atomicity, signing, rollback controls, cache cleanup, and live
developer authorization have not been proven by this local implementation.

This initial execution-only slice does not migrate VS Code UI, developer discovery,
batch discovery/progress, test invocation, or configuration. Those are follow-ups.
