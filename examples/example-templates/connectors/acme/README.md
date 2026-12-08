# Acme connector

A Prismatic [custom connector](https://prismatic.io/docs/custom-connectors/) for
the Acme example app. It gives Prismatic's embedded workflow builder, and any
low-code integration, Acme's own building blocks:

| Kind         | Keys                                                                                                                                                     |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connection   | `acmeConnection` ("Acme API"): `baseUrl` and `apiKey`                                                                                                    |
| Actions      | `listContacts`, `getContact`, `createContact`, `updateContact`, `deleteContact`, `listIssues`, `getIssue`, `createIssue`, `updateIssue`, `deleteIssue`, `rawRequest` |
| Data sources | `selectContact`, `selectIssue`, `selectIssueStatus`                                                                                                      |
| Triggers     | `contactEvents`, `issueEvents`                                                                                                                           |

## Layout

```
src/
  index.ts                       The component: key "acme-app", label "Acme App"
  connections.ts                 The Acme API connection
  client.ts                      Typed Acme API client used by everything else
  inputs.ts                      Shared inputs (dropdowns, record pickers, fields)
  actions/                       Contact, issue, and raw request actions
  dataSources.ts                 Record and status picklists
  triggers/acmeEventTrigger.ts   App-event webhook triggers (subscribe, verify, unsubscribe)
  triggers/signature.ts          X-Acme-Signature verification
  examples.ts                    Example records shown in the workflow builder
  *.test.ts, test/               Unit tests, with a small in-memory Acme API
assets/icon.png                  The connector's icon
```

## Build, test, and publish

```bash
npm install
npm run build       # bundles dist/index.js and copies the icon
npm run typecheck
npm run check       # Biome lint and format check
npm test
npm run publish     # builds, then runs prism components:publish
```

Publishing needs the [Prism CLI](https://prismatic.io/docs/cli/) and
`prism login` for your Prismatic organization. Publish the connector before you
set up the connection below, since that connection is built on it.

## Connection setup

The connection has two inputs:

- **API Base URL** (`baseUrl`): the Acme API's base URL, ending in `/api`, such
  as `https://acme.example.com/api`. Prismatic's runners call it from the
  cloud, so it must be publicly reachable. When you run Acme locally, use a
  tunnel URL (see the example's AGENTS.md).
- **API Key** (`apiKey`): an Acme account's API key (`acme_tk_...`). Each key
  belongs to one Acme account, which is how Acme knows whose contacts and
  issues to use. An Acme user finds their base URL and key on the **Developer**
  tab of Acme's settings.

### In the example app: an organization-activated customer connection

Customers never type a key. The app uses an
[organization-activated customer connection](https://prismatic.io/docs/integrations/connections/integration-agnostic-connections/org-activated-customer/)
with the stable key **`acme-api`**, built on this connector's `acmeConnection`.
Your organization sets its values for each customer; workflows and integrations
that use it get that customer's own Acme credentials.

1. Publish this connector (`npm run publish`).
2. Create the `acme-api` connection once. The backend's
   `npm run setup:prismatic` script does this, or create it in Prismatic under
   **Connections** as a customer-specific connection that your organization
   sets, using the Acme connector's **Acme API** connection, with stable key
   `acme-api`.
3. The Acme backend provisions each Acme account the first time it needs
   Prismatic: it creates the Prismatic customer (external ID = the Acme tenant
   ID) and sets that customer's `acme-api` values to
   `baseUrl = PUBLIC_URL + "/api"` and `apiKey` = the tenant's API key.

After that, a customer opens the embedded workflow builder, adds an Acme step
or trigger, and it already works against their own Acme account.

This is a demo shortcut that keeps setup to one click. A production app would
usually offer OAuth 2.0, so customers authorize access and keys aren't copied
between systems.

### Testing with your own key

To try the connector outside the embedded experience, such as in Prismatic's
integration designer, create an Acme connection in the step's configuration
and paste one account's base URL and API key from Acme's **Developer** tab.

## Triggers

`contactEvents` and `issueEvents` are app-event webhook triggers. Each has:

- **Acme Connection** (`connection`)
- **Events** (`events`): a multi-select of `contact.created`,
  `contact.updated`, `contact.deleted` (or the `issue.*` equivalents). All are
  selected by default.

When a workflow is enabled, or when you start Listening Mode,
`webhookLifecycleHandlers.create` subscribes the flow's webhook URL to the
chosen events with `POST /webhooks`, and stores the subscription ID and signing
secret in `crossFlowState` under `<flow stableId>-acme-webhook`. The new
subscription appears on Acme's Developer tab. When the workflow is disabled or
deleted, or Listening Mode ends, `delete` removes the subscription (a 404 is
fine) and clears the state. Running `create` again replaces the flow's earlier
subscription.

On each delivery, `perform` checks `X-Acme-Signature` (`sha256=<hex>`, the
HMAC-SHA256 of the raw body keyed with the stored secret) and rejects requests
whose signature is missing or wrong. It returns the original request with
`body.data` replaced by this shape:

```json
{
  "event": "issue.updated",
  "action": "updated",
  "deliveryId": "dlv_...",
  "occurredAt": "2026-12-08T15:04:05.000Z",
  "tenantId": "ten_...",
  "issue": { "id": "iss_...", "key": "ACME-12", "title": "...", "status": "done" },
  "previous": { "id": "iss_...", "key": "ACME-12", "status": "in_progress" }
}
```

Contact events use `contact` in place of `issue`. `previous` is the record
before an update, and `null` for other events. For deletes, the record is as
it was before deletion. A `ping` test delivery from Acme's Developer tab also
runs the flow, with `event: "ping"` and a `null` record.

The triggers don't support schedules or synchronous responses: Acme only needs
a 2xx reply.
