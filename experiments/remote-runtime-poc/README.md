# Remote runtime: minimal local proof

One synthetic operation, `score({ points })`, with no host capabilities needed.
Its entire business implementation is `server/runtime/score.mjs`. No SDK, app,
credentials, customer data, platform calls, or other repository packages are used.

## Run

Prerequisites: Node 22.12+ (validated with 24.22.2), npm, and Playwright Chromium
or installed Chrome. Install downloads development dependencies/browser binaries;
the running demo and checks use only loopback HTTP.

```sh
cd experiments/remote-runtime-poc
npm ci
npm run browser:install
npm run build
npm run smoke
npm test
```

Alternatively skip browser installation and use installed Google Chrome:
`CHROME_CHANNEL=chrome npm run smoke` and `CHROME_CHANNEL=chrome npm test`.
Linux browser installations may additionally require OS libraries provisioned by
your administrator. There are no test skips or simulated browser fallbacks.

Smoke and test start their own two servers and close them, the Node child, and the
browser in cleanup. **Stop this POC's interactive dev process before running them.**
Run only one proof process at a time, including checks in other Delta worktrees:
all use the same dedicated local ports.
Do not run test/build against an interactive POC server: tests temporarily edit
the runtime source and artifact and restore them in `finally`. Abrupt process
termination cannot guarantee restoration; check the source if interrupted.

```sh
npm run dev
# separate terminal, same directory:
npm run node
```

- Browser consumer: http://127.0.0.1:4318 — click **New session**.
- Runtime iframe: http://127.0.0.1:4317 (normally loaded by the browser consumer).
- Manifest: http://127.0.0.1:4317/manifest.json.
- Both ports are dedicated, strict, bound to `127.0.0.1`. An occupied port fails
  rather than selecting another port or touching an existing server.
- Ctrl+C stops the two servers created by `dev`. No daemon/process manager.

## Architecture and boundary

```mermaid
flowchart TD
  S["Server-only score.mjs"] --> B["Build: SHA-256 named immutable ESM"]
  B --> V["Runtime Vite server: loopback 4317"]
  V --> M["Manifest: host 1, contract 1, score capability, digest and URL"]
  M --> N["Plain Node fetch and verify loader"]
  V --> N
  N --> C["Local digest-named cache then native file ESM import"]
  V --> I["Cross-origin iframe: bounded score protocol"]
  U["Browser consumer: loopback 4318"] --> I
```

File ownership:

| Directory | Responsibility |
| --- | --- |
| `server/runtime/` | Only business implementation; pure, no DOM or Node APIs |
| `server/public/` | Ignored generated manifest and hash-named artifacts |
| `server/bridge.mjs` | Server-delivered protocol adapter; explicit score allowlist |
| `consumers/node/` | Native Node bootstrap, transport/integrity/cache only |
| `consumers/browser/` | Browser UI and iframe transport only |
| `scripts/` | Build, local Vite servers, smoke orchestration |
| `tests/` | Real Node process / Chromium integration proof |
| `.cache/` | Ignored downloaded ESM cache, not a source dependency |

No consumer build step exists: browser consumer modules are served as source by
their own Vite root; Node executes native ESM. Neither imports the implementation,
even indirectly through npm. `npm run build` builds **only server artifacts**.
The consumer server's filesystem allowlist excludes runtime source. Tests assert
consumer files are unchanged during update and contain no scoring rule/source
import, and check that cross-root source requests return 403. Inspect
`consumers/` directly: it contains payload `{ points: 3 }` but no expected score,
multiplier, or runtime version.

The manifest specifies `host: 1` (supported adapter ABI), `contract: 1` (score
input/output semantics and message protocol), and `capabilities: ["score"]`.
Both adapters require exactly those versions/capabilities. The implementation's
`version` is a separate human-readable release label, not compatibility or integrity.
Input on the browser bridge is exactly one safe integer `points` with magnitude
at most 1,000,000. Protocol messages use version 1 and integer request IDs.
There is no generic method dispatch. The loader bounds serialized requests to
1 KiB, pending calls to 16, replies to 1.5 seconds, and boot to 5 seconds.
Source and exact origin are checked on both sides; target origins are never `*`.
Disposal removes the iframe/listener and rejects/clears pending calls.

Build hashes the exact standalone ESM bytes. Vite middleware returns these bytes
without transformation under `/modules/<sha256>.mjs`, with immutable cache headers.
Old artifacts are retained. The manifest is replaced atomically.
Node fetches manifest then artifact, rejects redirects and incompatibility, checks
SHA-256 **before import**, writes an exclusive digest-named cache entry, verifies
the cached bytes again, and imports only a local `file:` URL. Existing corrupt
entries fail closed, not silently overwritten. No eval, data URLs, remote Node
imports, or browser APIs in Node. Local cache storage must be trusted and not
modified concurrently by another actor. Request logs print every loader HTTP GET.

Browser uses native iframe/module loading from the same runtime server, not a
consumer-side runtime import. It uses the content-addressed URL but does not
independently rehash browser responses: trusted local server/browser delivery is
assumed. Browser integrity enforcement against a compromised server is not proven.

## Runtime-only update verification

Initial source is `demo-1`, multiplier 7. Smoke prints source, manifest/hash,
plain Node result, actual Chromium result, and browser HTTP requests.

1. Run `npm run dev`; open consumer URL and click **New session**; run
   `npm run node`. Both show `{"score":21,"version":"demo-1"}`.
2. Edit **only** `server/runtime/score.mjs`: replace `points * 7` with
   `points * 11`, and `demo-1` with `demo-2`. Dev rebuilds on source changes.
   Wait for the manifest's digest to change (open its URL).
3. Click **New session** and rerun `npm run node`: both show score 33 / demo-2.
   Do not reinstall, rebuild, or edit either consumer.
4. Restore the original two source lines. Dev rebuilds the original manifest.

Policy: new sessions resolve the latest manifest once; existing sessions pin
their imported module until discarded. Vite HMR/watch reloads are disabled for
these pages so they cannot silently replace existing iframe sessions. Hash-named
file URLs also prevent Node's import cache from accidentally reusing stale code.
The automated update test holds both consumers open, changes only server source,
verifies old and new sessions, and restores the original source.

For network inspection, open browser DevTools Network: consumer files come from
4318; iframe HTML/bridge/manifest/module come from 4317. Vite client development
modules also appear. Node stdout is the result; stderr traces manifest and module
GETs. No production app servers are involved.

## Checks and limits

`npm test` exercises actual local HTTP, a persistent **plain Node child process**
(no DOM/browser), and a real Playwright Chromium page with cross-origin iframe.
It verifies matching results, runtime-only update and pinned old sessions,
contract/host/capability rejection, tampered digest rejection before execution,
unknown/malformed/oversized browser requests, wrong-source/wrong-origin response
spoofs against a matching pending request, disposal, and request timeout.
Browser HTTP requests outside the two loopback origins are prohibited by the
harness. Tests do not duplicate the scoring calculation.

Lessons: Vite's public-file import transformation cannot be relied on for exact
content hashes; raw immutable middleware is deliberate. Disabling automatic page
reload is necessary to make session pinning observable. New digest filenames
solve native ESM cache identity without fragile query-string cache busting.

This is **trusted local code execution**, not an untrusted-code sandbox or a
production SDK. A hash validates bytes against a trusted manifest, not publisher
identity. Downloaded Node ESM has full process privileges. The iframe sandbox
allows scripts and its distinct origin; it is not a security certification.
There is no signing, TLS distribution, rollback/GC, dependency bundler, auth,
production CSP, malicious local-user defense, or browser digest verification.
No platform authentication or integration is implemented or proven. The operation
is synchronous and tiny; generalized concurrency, large payloads and distributed
failure recovery are intentionally out of scope.
