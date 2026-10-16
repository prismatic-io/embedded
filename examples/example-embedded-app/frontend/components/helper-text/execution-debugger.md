# Native execution debugging

This page uses `@prismatic-io/solis-react` to render execution data in Acme's own components. It does not embed Prismatic's execution detail screen.

## Try it

1. Choose an instance, or paste its complete instance ID.
2. Select a run in **Execution history**.
3. Browse **Low-code steps** or **Code-native sections**, depending on the integration. Loop iterations and batches remain visible in their original context.
4. Read the logs. For a code-native section, **View section logs** narrows the log view using that section's correlation ID.
5. Select **Inspect result**, **Inspect data**, or **Inspect trigger payload**, then **Load payload**.

## Why loading data is a separate action

Execution and trace records contain payload availability, not payload bytes. Unknown availability remains inspectable. Loading asks the frame to authorize a short-lived signed descriptor, then the host browser performs its HEAD/GET directly against storage. Each retry acquires a fresh descriptor.

MessagePack is decoded for inspection. Embedded binary fields remain downloadable attachments; PDF attachments can be previewed on demand. JSON has a text preview, while opaque binary is never assumed to be JSON. All decoded values render as text, not HTML.

Preview requests stop at 20 MiB, and text display is truncated after 100,000 characters. **Download without preview** is an explicit full-file fetch for larger payloads; it may consume significant browser memory. Closing the inspector or switching execution, instance, or JWT cancels host fetches and revokes local file URLs.

## Prerequisites

Use the existing server-signed JWT setup. The configured frame must support the `executions` feature, and storage CORS must allow this host origin's GET/HEAD requests with any descriptor headers. The page reports missing capabilities, authorization failures, expired/unavailable payloads, and empty results rather than substituting fixtures.

History, trace records, and logs are paginated. Refresh is available on each view; observed updates are owned by the frame, not a timer in the host.

## Source

- `frontend/routes/examples/execution-debugger.tsx` shares the existing token/domain with a route-local Solis provider.
- `frontend/components/execution-debugger.tsx` owns selection and navigation.
- `frontend/components/execution-payload-inspector.tsx` owns the on-demand inspector lifecycle.
- `frontend/lib/execution-payload.ts` performs direct host fetches and payload decoding.
