# Pipeline CRM connector

A Prismatic [custom connector](https://prismatic.io/docs/custom-connectors/)
for **Pipeline CRM**, a pretend sales CRM that the Acme example app's backend hosts at
`/mock/crm`. Pipeline CRM is fictional, so demos of Prismatic's integrations need
no real third-party account.

| Kind         | Keys |
| ------------ | ---- |
| Component    | `pipeline-crm` |
| Connection   | `pipelineCrmOAuth` (OAuth 2.0 authorization code): inputs `authorizeUrl`, `tokenUrl`, `scopes`, `clientId`, `clientSecret` |
| Actions      | `searchContacts` (Search Contacts), `getContact` (Get Contact), `upsertContact` (Create or Update Contact), `createContact` (Create Contact) |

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
`prism login` for your Prismatic organization.

## Connection setup

Pipeline CRM signs people in with OAuth 2.0 (authorization code, with refresh
tokens), like a real SaaS app. When a customer clicks **Connect**, Prismatic
opens Pipeline CRM's sign-in and consent page ("Allow Acme to access your Pipeline CRM
workspace?"), exchanges the returned code for tokens, and refreshes the access
token (it expires after an hour) with the refresh token. Actions send the
access token as `Authorization: Bearer <token>`.

### Tunnel URLs

Prismatic exchanges codes and calls Pipeline CRM's API from the cloud, so the
example app must be publicly reachable, for example with
`docker compose --profile tunnel up` (see the example's AGENTS.md). With
`PUBLIC_URL` set to that public URL, such as `https://example.trycloudflare.com`:

| Input           | Value |
| --------------- | ----- |
| Authorize URL   | `<PUBLIC_URL>/mock/crm/oauth/authorize` |
| Token URL       | `<PUBLIC_URL>/mock/crm/oauth/token` |
| Scopes          | `contacts:read contacts:write` (the default) |
| Client ID       | `acme-demo-client` (the default; the backend's `MOCK_OAUTH_CLIENT_ID`) |
| Client Secret   | `acme-demo-secret` (the default; the backend's `MOCK_OAUTH_CLIENT_SECRET`) |

The connection has no separate API URL input: the connector calls the API on
the same host as the token URL, at `<PUBLIC_URL>/mock/crm/api`. A quick
tunnel's URL changes each time it starts, so update the Authorize and Token
URLs when it does.

### Customer-activated connection

The org sets these values once, in a customer-activated connection with stable
key **`pipeline-crm-oauth`** built on this connector's `pipelineCrmOAuth` connection. Customers
then only click **Connect** and approve access. The backend's
`npm run setup:prismatic` script creates it from `PUBLIC_URL`, or you can
create it under **Connections** in Prismatic with the values above.

### Demo sign-in

Pipeline CRM's sign-in page takes any email and password, like Acme's. The first
sign-in for an email creates a new Pipeline CRM workspace, seeded with a handful of contacts. Open
`<PUBLIC_URL>/mock/crm` to see that workspace's contacts, with "Synced from Acme" beside contacts created through the API.

## Actions

Contacts have `id, email, firstName, lastName, phone, company, jobTitle,
lifecycleStage, source, createdAt, updatedAt`.

- **Search Contacts** takes optional search text and email, and returns
  `{ data: Contact[] }`.
- **Get Contact** takes a contact ID and returns `{ data: Contact }`.
- **Create Contact** takes an email (required) and optional fields, and returns
  the new contact. Blank fields are left out.
- **Create or Update Contact** (`upsertContact`) looks up the contact by email
  (case-insensitive). If it finds one, it updates only the fields you filled in;
  otherwise it creates the contact. It returns
  `{ data: { result: "created" | "updated", contact } }`.
