# Solis conversational execution pane

Experimental Claude Code mod tested with **CLI 2.1.312**. Retains
`/solis-history` and adds two conversational tools:

- `open_execution({instanceId, executionId})`: read-only; follows an existing
  execution's status, CNI sections and logs in a private native pane.
- `run_flow_test({instanceId, flowId, payload?})`: **side effect**, only on an explicit
  request to run a test. Requires the integration's **system test instance**.
  Downloaded frontend code validates scope, runs the test and returns its
  execution. No payload defaults, retries or permission-bypass hooks.
  A test can invoke external services.

Tool results contain only the confirmed execution/instance IDs and a safe status
from the first execution snapshot, never raw business data/logs. The tool waits
up to 12 seconds for that acknowledgment, then explicitly reports an unconfirmed
or pending result rather than implying a successful test. The pane can continue
updating after Claude's reply; no automatic model turn is submitted.
Trusted mods, local code and session storage remain outside this privacy
boundary; a pane is not a security sandbox.

## Build and checks

Node 22+ with `Symbol.dispose`, npm and Claude Code with mods enabled:

```sh
npm ci --ignore-scripts
npm run build
npm run check
npm test
npm run test:helper
SOLIS_FRONTEND_ROOT=/path/to/frontend-repository npm run demo
```

Keep this directory at `embedded/experiments/solis-claude-mod`. Build bundles
the actual thin SDK Node entry, not a replacement client or frontend runtime.
An assertion rejects known query/mapping/auth-construction strings.
Helper/hooks contain no platform query documents or domain mapping.

The demo runs a byte-identical temporary copy of the actual frontend publisher
against actual runtime source, serves its manifest/hash-addressed artifact and
fake GraphQL data on an OS-selected loopback port. It checks four snapshots,
two payload-driven fake flow-test mutations after scope validation, execution identity,
live status transitions, CNI sections/logs, cancellation and absence of the
random fixture token. Credentials are memory/environment-only. No real backend,
account, installation, publishing or trust automation.

The success case fetches 14 records with verbose logging and a warning; the
failure case stops at Fetch records. Both exercise live sections, status changes,
newest-first bounded logs, and stored MessagePack trigger-payload round trips
through the actual downloaded frontend runtime.

### Fixture payload controls

These controls belong to the local synthetic demo flow, not the Solis SDK.
Real tests receive the JSON object unchanged and use their own flow's schema.

| Field | Default | Behavior |
| --- | --- | --- |
| `records` | `3` | Integer 0–20; changes fetched records and summary. |
| `verbose` | `false` | Emits one DEBUG log per fetched record. |
| `warn` | `false` | Emits a validation warning. |
| `skipEnrichment` | `false` | Omits Enrich records and logs why. |
| `failAt` | `"none"` | `"validate"`, `"fetch"` or `"enrich"` fails that section and stops later sections. |
| `delayMs` | `1500` | Integer 50–3000; time per section. |

Invalid business values produce a failed Validate payload section. Each test has
its own execution ID and original payload; history retains previous runs.

## Use

```sh
claude --plugin-dir /absolute/path/to/embedded/experiments/solis-claude-mod
```

Or keep the local fixture running for a manual UI check:

```sh
SOLIS_FRONTEND_ROOT=/path/to/frontend-repository npm run demo -- --claude
```

Handle login/workspace/plugin trust prompts yourself. At the Claude prompt:

```text
/solis-history list system-instance
/solis-history get system-instance execution
/solis-history sections system-instance execution
/solis-history logs system-instance execution
```

History has clickable execution rows. Selecting one follows its live detail.
Details show status/timing; Sections/Logs tabs switch locally without model
turns. Selecting a CNI section filters matching logs in the loaded page.
Back stops the watch and restores the last history page. Esc/close stops it.
Native theme components provide readable hierarchy and scrollable content on
terminal/Desktop/VS Code render contracts. IDs remain opaque, never decoded.

### Pane layout and controls

The pane uses native rounded cards, semantic status colors, spacing, a highlighted
active tab, and separate muted metadata. The run summary stays visible across
Overview, Sections, Logs and Trigger payload. Identifiers and full timing live in Overview rather
than competing with the content on every tab. Log rows use aligned time/severity
columns in wider panes and a stacked layout in narrow panes.

- Select a history row, or press its digit (`1`–`9`, `0` for the tenth).
- `1`, `2`, `3`, `4`: Overview, Sections, Logs, Trigger payload.
- `b`: return to the previously loaded history.
- `s`: stop live updates but keep the last snapshot available for inspection.
- Select a section to see matching logs; **All logs** clears that filter.
- Tab and Enter navigate/activate controls; Esc closes the pane and its watch.

Hotkeys apply while the pane has focus and are ignored in VS Code; the buttons
remain clickable there. Claude controls the pane placement and scrolling. In the
terminal, Ctrl+X then Tab changes focus and Ctrl+X then an arrow resizes the pane.

This is a native terminal/desktop element tree, not an HTML page. Mods support
flex layout, borders, spacing, theme colors, text hierarchy, buttons, inputs,
selects, Markdown and code blocks. Terminal fonts stay fixed-size; graphical
surfaces interpret typography differently. We do not inject CSS, assume browser
components, or replace Claude's permission interface. See the official
[interface gallery](https://code.claude.com/docs/en/plugins/mods/gallery.md).

Conversational examples:

```text
Open existing execution execution for instance system-instance. Do not run a test.
Run a flow test for flow flow on system test instance system-instance and show it live.
Run flow flow on system-instance with payload {"records":5,"verbose":true,"warn":true} and show it live.
Run flow flow on system-instance with payload {"records":3,"failAt":"fetch"} and show it live.
Run flow flow on system-instance with payload {"records":0,"skipEnrichment":true} and show it live.
```

The second request mutates. If its outcome is uncertain, check history before
manually retrying. If no native pane is available, no test starts. Slash commands
remain finite/read-only; unsupported/headless surfaces use bounded `$.ui.log`
output, which the docs specify is invisible to the model.

## Lifecycle and output bounds

The hook has no Node/fetch/timer globals. Helper argv uses `$.plugin.root`
(a property), never cwd or a credential. Paths with spaces/Unicode stay one
argv element.

Live tools use `$.process.spawn({argv}, {signal})`, whose stream yields
`{stream:"stdout"|"stderr",text}`, not a Node child-process object. Each
selection retains one process/client and downloaded-runtime `get`, `sections`
and `logs` observations. Only the downloaded frontend owns queries, auth,
polling and normalization. Helper readers/observations/client are canceled and
disposed on signal or a 120-second deadline; host aborts at 125 seconds.
Closing/back/session end/replacement aborts the stream. Spawn abort/early return
stops the command under the installed host semantics. One generation owns the
pane; superseded output cannot replace the current view.

NDJSON accepts `started`, `ready`, `state`, `closed` events with matching opaque
IDs and only `get|sections|logs` operations. Malformed, partial and oversized
events fail closed with generic errors; stderr/remote error details are withheld.
Limits: 24,000 characters per event and combined display state; 50,000 buffered
chunk characters; 1,000 events/watch; 10 rows/page; 1,200 characters/log message.
Literal token echoes fail closed. No pagination, auto prompts or model-turn
updates. Section filtering covers the loaded page, not the entire execution.

JSON test input is bounded to 16 KiB and passed through stdin, never argv.
The Trigger payload tab lazily requests a descriptor and reads storage directly,
without platform credentials or cookies. It decodes MessagePack/JSON and shows
the original stored body, not an inferred copy of the chat input. Previews are
bounded to 16 KiB/12,000 formatted characters with unavailable, oversized and
retry states. Payload contents and signed URLs are not returned to the model.

When `recentExecutionLogs` is advertised, live logs request `newestFirst:true`
and label the view “latest 10, newest first”. Older artifacts fall back to
explicitly labeled first/oldest logs, not falsely claimed recent logs.

## Real frontend configuration (explicit opt-in)

Use the existing credential provider to populate only the launching process's
environment. Never put credentials in chat, argv, fixtures or `.env`:

| Variable | Meaning |
| --- | --- |
| `SOLIS_FRONTEND_ORIGIN` | Trusted HTTPS frontend publishing `/headless/runtime/v1/manifest.json` and serving its platform API |
| `SOLIS_SESSION_SCOPE` | Nonempty identity/session boundary |
| `SOLIS_ACCESS_TOKEN` | Existing developer token |
| `SOLIS_TRUST_REMOTE_CODE` | Explicit `true` |
| `SOLIS_CACHE_DIR` | Optional SDK artifact cache |
| `SOLIS_ALLOW_LOCALHOST` | `true` only for HTTP loopback fixtures |

**Remote code has full local Node privileges; not a sandbox.** It can access
files, credentials, environment and network. Hash verification proves integrity,
not safety. Trust only an origin you control/review. Each selection acquires a
fresh artifact; the SDK pins it within the helper. Tests require optional
`flowTests` capability; older read-only artifacts remain usable for reads.

## Evidence and limitations

Read docs `create.md`, `api.md`, `interface.md`, `reference.md` under
`https://code.claude.com/docs/en/plugins/mods/` and the public type reference.
Public types predate the installed build; native CLI 2.1.312 validation/tests
verify the actual spawn/tool/button/pane contracts used. No trust prompt was
bypassed to obtain interactive generated declarations.

Native tests validate render trees/callbacks, **not painted pixels**. No
screenshot or real-platform execution is claimed. `demo -- --claude` is the
manual painted-UI check. Catalog-only missing-icon warning does not fail host
validation; this prototype is not submitted to a marketplace.

Validation performed: `npm run build`, `npm run check`, `npm test` (14 native
tests), `npm run test:helper` (19 Node tests), and the actual-publisher loopback
`npm run demo`. Native coverage includes row/tab/section/back navigation on
terminal/Desktop/VS Code, private summaries, malformed/partial/wrong-scope
events, unavailable panes, replacement generations, timeout and session end.
Presentation tests check semantic status styling, active tabs, spacing, filter
clearing, narrow panes and stopping updates while retaining the snapshot. Tool
tests verify the real execution ID/status reaches Claude without private logs,
flow names or errors.
Node coverage includes retained transitions, cancellation/disposal, pre-abort,
read failures, opt-in recent logs, packaged paths and missing trust.
Observed runtime SHA-256:
`8882d6cff491257c3ca7d5a53bb431db32cb870f3904cf51bf235047aa3a6815`.
The build warns about absent interactive-generated types; no trust prompt was
approved merely to silence it.
