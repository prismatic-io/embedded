# Acme's integrations

Three code-native Prismatic integrations that Acme's templates configure and deploy.
Each one uses [headless configuration](https://prismatic.io/docs/integrations/headless-configuration/):
it has no config wizard, and Acme's own pages collect its settings through
`@prismatic-io/solis-react`.

| Folder                                             | Name in Prismatic     | What it does                                                                                                         | Used by                                                          |
| -------------------------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| [`chatter-issue-alerts/`](chatter-issue-alerts)    | Chatter Issue Alerts  | Posts Acme issue events to a Chatter channel the customer chooses. Agent tool: `post-chatter-message`.               | Connect buttons, headless marketplace, AI agent tools            |
| [`pipeline-crm-contacts/`](pipeline-crm-contacts)  | Pipeline CRM Contacts | Creates or updates a Pipeline CRM contact when an Acme contact changes. Agent tool: `search-pipeline-crm-contacts`. | Connect buttons, headless marketplace, AI agent tools            |
| [`contact-import/`](contact-import)                | Contact Import        | Imports people from a bundled "Legacy CRM" into Acme, with a record type and field mapping the customer chooses.     | Custom setup screens (`/settings/import`), headless marketplace |

Chatter and Pipeline CRM are pretend apps that Acme's backend hosts at `/mock/chat` and
`/mock/crm`, so demos need no real third-party accounts.

Each integration's `src/configuration.ts` holds its schema, its `init` function, and
its server functions. Its `src/flows.ts` holds its flows.

## How the integrations call Acme

Every integration calls Acme's API through `acme-api`, an
[org-activated customer connection](https://prismatic.io/docs/integrations/connections/integration-agnostic-connections/org-activated-customer/)
built on the Acme connector's **Acme API** connection. Its fields are `baseUrl`
(such as `https://<host>/api`) and `apiKey`. Your organization sets those values for
each customer, so customers never enter an Acme key:

- You create the `acme-api` connection once. After you publish the connector in
  [`../connectors/acme/`](../connectors/acme), run `npm run setup:prismatic` in
  [`../backend/`](../backend).
- Acme's backend fills in each customer's values the first time the customer needs
  Prismatic: `baseUrl` is `PUBLIC_URL` plus `/api`, and `apiKey` is that tenant's own
  Acme API key.

Each integration declares the connection with
`organizationActivatedConnection({ stableKey: "acme-api" })`, and its `src/acme.ts`
client sends `Authorization: Bearer <apiKey>` to `baseUrl`.

Prismatic's runners call Acme from the cloud, so `PUBLIC_URL` must be reachable from
the internet for any of these integrations to work. Locally, use the tunnel described
in the example's AGENTS.md.

### Acme webhooks

Chatter Issue Alerts and Pipeline CRM Contacts react to changes in Acme. Each one's flow has
`webhookLifecycleHandlers`: when an instance is deployed, the flow subscribes its own
webhook URL to Acme's events with `POST /webhooks` and saves the subscription's ID and
secret. When the instance is deleted, it removes the subscription. The subscriptions
show up on Acme's Developer page. Each request's `X-Acme-Signature` is checked against
the saved secret before the flow runs.

## The Chatter and Pipeline CRM connections

Chatter Issue Alerts and Pipeline CRM Contacts also need the customer's own Chatter or
Pipeline CRM account. Each declares a
[customer-activated connection](https://prismatic.io/docs/integrations/connections/integration-agnostic-connections/customer-activated/),
which your organization defines once in Prismatic and each customer authorizes for
themselves, with the pretend app's OAuth 2.0 sign-in and consent screens:

| Stable key           | Connection                                                         | App            |
| -------------------- | ------------------------------------------------------------------ | -------------- |
| `chatter-oauth`      | The OAuth 2.0 connection of the connector in `../connectors/chatter/`      | `/mock/chat`   |
| `pipeline-crm-oauth` | The OAuth 2.0 connection of the connector in `../connectors/pipeline-crm/` | `/mock/crm`    |

`npm run setup:prismatic` in `../backend/` creates both, along with `acme-api`, after
you publish the three connectors. It points their authorize and token URLs at
`PUBLIC_URL`, with the demo client ID and secret. Create the connections before you
import these two integrations.

The integrations call each app's API with the connection's access token. The apps have
no fixed host, so each integration finds the API from the connection's token URL: it
removes `/oauth/token` and adds `/api`. For example, a token URL of
`https://<host>/mock/chat/oauth/token` means Chatter's API is at
`https://<host>/mock/chat/api`. If you point a connection at a different host, the
integration follows it.

Contact Import needs no connection from the customer.

## Import an integration

Headless configuration is available for code-native integrations only. Your
organization needs the `headlessConfiguration` feature enabled before you import one.
You need the [Prism CLI](https://prismatic.io/docs/cli/) 10.6.0 or later, logged in to
your organization.

```bash
cd integrations/contact-import   # or chatter-issue-alerts, or pipeline-crm-contacts
npm install
npm run import                   # builds the integration and imports it into Prismatic
```

Then publish the integration and make it available and deployable in your marketplace,
in Prismatic or with Prism, using the integration ID that `npm run import` printed:

```bash
prism integrations:publish <integration-id>
prism integrations:marketplace <version-id> --available --deployable
```

## Scripts

Each integration is its own npm package with these scripts:

| Script              | Result                                                 |
| ------------------- | ------------------------------------------------------ |
| `npm run build`     | Build `dist/` with tsdown.                             |
| `npm run import`    | Build and import the integration with `prism`.         |
| `npm test`          | Run the tests for `init`, server functions, and flows. |
| `npm run typecheck` | Check TypeScript without emitting files.               |
| `npm run check`     | Lint and format with Biome.                            |

## Change the sample data

Contact Import's Legacy CRM records are in
[`contact-import/src/legacy-crm-data.ts`](contact-import/src/legacy-crm-data.ts), and
its record types and fields in
[`contact-import/src/legacy-crm.ts`](contact-import/src/legacy-crm.ts). Edit them to
fit a demo. If you add a record type, add a suggested mapping for it to
`DEFAULT_MAPPINGS` in `contact-import/src/configuration.ts`.
