# Agent instructions: Acme, the Prismatic integration templates example

These instructions are for a coding agent helping someone run, demo, or change
this example. Read all of them before acting. Work with the person: some steps
need them (logins, OAuth consent screens, decisions about their Prismatic
organization).

## What this is

Acme is a small SaaS app (contacts, issues, an API, webhooks) that embeds
Prismatic six ways, one for each template in
[Prismatic's integration gallery](https://prismatic.io/docs/gallery/). The
gallery pages link to files here and quote excerpts from them.

| Template                | Acme page                 | Code                                         | Docs                                                   |
| ----------------------- | ------------------------- | -------------------------------------------- | ------------------------------------------------------ |
| Headless marketplace    | Integrations              | `frontend/src/templates/headless-marketplace/` | https://prismatic.io/docs/gallery/headless-marketplace/ |
| Connect buttons         | Settings > Integrations   | `frontend/src/templates/connect-buttons/`    | https://prismatic.io/docs/gallery/connect-toggles/     |
| Custom setup screens    | Settings > Import         | `frontend/src/templates/custom-setup/`       | https://prismatic.io/docs/gallery/custom-setup/        |
| Tools for your AI agent | Assistant                 | `frontend/src/templates/ai-agent-tools/`     | https://prismatic.io/docs/gallery/ai-agent-tools/      |
| Workflow builder        | Automations               | `frontend/src/templates/workflow-builder/`   | https://prismatic.io/docs/gallery/workflow-builder/    |
| Hosted marketplace      | Marketplace               | `frontend/src/templates/hosted-marketplace/` | https://prismatic.io/docs/gallery/hosted-marketplace/  |

## Ground rules

- **Secrets.** `.env` and `prismatic-private-key.pem` hold the signing key, a
  Prismatic refresh token, and AI keys. They're git-ignored. Never print their
  values, commit them, or copy them anywhere else. When you check a value,
  compare it or print its length, not the value. Prismatic's API can return
  stored credentials (for example a connection's `meta` field); don't print
  those either.
- **The person's Prismatic organization is shared.** Publishing connectors,
  importing integrations, and creating connections change it. Confirm the
  target organization (`prism me`) matches `PRISMATIC_ORGANIZATION` in `.env`
  (strip the quotes before comparing), and ask before the first change.
- **Logins and consent screens are the person's.** `prism login` and signing
  in to the pretend apps' OAuth consent screens happen in their browser. Ask
  them to do it, then continue.
- **A public tunnel exposes the local app.** Ask before starting one.
- **The docs quote this code.** Files under `frontend/src/templates/`,
  `frontend/src/prismatic/`, `backend/src/prismatic/`, `connectors/acme/`, and
  the integrations' `configuration.ts` and `flows.ts` are excerpted in
  Prismatic's docs. When you change them in this repo (not in someone's own
  copy), say so in your summary so the docs can be updated.

## Layout

| Path                                   | What it is                                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `frontend/`                            | React, Vite, TypeScript, Tailwind v4, shadcn/ui (`src/components/ui/`, unmodified), lucide-react, React Router. |
| `frontend/src/templates/<template>/`   | One folder per template. Each `page.tsx` reads top-down, with its Prismatic calls visible.                   |
| `frontend/src/prismatic/`              | Shared Prismatic code: token fetch and refresh, embedded SDK init, Solis session, OAuth consent window, configuration editor. |
| `frontend/src/templates/catalog.ts`    | Integration names, connection stable keys, and pretend-app links the templates look for.                    |
| `frontend/src/brand.ts`, `theme.css`   | Name, tagline, logo, and the CSS variables for colors, radius, and font.                                    |
| `backend/`                             | Node.js 24 and TypeScript, Hono, SQLite through `node:sqlite`.                                              |
| `backend/src/prismatic/`               | `token.ts` signs the Prismatic JWT, `provision.ts` creates customers and their Acme connection, `mcp.ts` connects to Prismatic's MCP flow server. |
| `backend/src/mock-apps/`               | The pretend apps, Chatter and Pipeline CRM.                                                                 |
| `backend/scripts/setup-prismatic.ts`   | One-time creation of the shared connections in Prismatic.                                                   |
| `connectors/acme/`                     | The Acme App connector: contact and issue actions, data sources, and webhook triggers.                      |
| `connectors/chatter/`, `connectors/pipeline-crm/` | Connectors for the pretend apps (OAuth 2.0 connection plus a few actions).                        |
| `integrations/`                        | Code-native integrations with headless configuration: Chatter Issue Alerts, Pipeline CRM Contacts, Contact Import. See `integrations/README.md`. |
| `docker-compose.yml`, `proxy/Caddyfile` | Caddy at http://localhost:8080 routes `/api/*` and `/mock/*` to the backend and everything else to the frontend. Profile `tunnel` adds a Cloudflare quick tunnel. |

Every folder with a `package.json` is its own npm package with its own
lockfile. Use npm.

## How it fits together

- **Sign-in.** Any email and password signs in. A new email gets a new tenant
  with a random company name and sample contacts and issues. The session is an
  httpOnly cookie, `acme_session`.
- **Prismatic customers.** Each tenant is one Prismatic customer.
  `GET /api/prismatic/token` signs an RS256 JWT with the embedding signing key:
  `customer` is the tenant ID, and `customer_name` is the company name plus the
  tenant ID (customer names must be unique in an organization). Prismatic
  creates the customer the first time it sees the token.
- **The Acme connection.** Integrations and workflows reach Acme through an
  organization-activated customer connection with stable key `acme-api` (inputs
  `baseUrl` and `apiKey`). When a tenant first signs in, `provision.ts` creates
  the customer if needed and sets that customer's `acme-api` values:
  `PUBLIC_URL + "/api"` and the tenant's API key. It reruns when `PUBLIC_URL`
  changes. It never blocks sign-in; failures are logged.
- **Webhooks.** Every create, update, or delete of a contact or issue sends a
  signed webhook to each matching subscription. Integrations and workflow
  triggers subscribe themselves. Settings > Developer shows subscriptions and
  deliveries.
- **Pretend apps.** Chatter (`/mock/chat`, team chat) and Pipeline CRM
  (`/mock/crm`, sales CRM) are fictional apps so demos need no real accounts.
  Each has its own sign-in (any email and password), an OAuth 2.0 consent
  screen, an API, and a page showing its data. Integrations reach them through
  customer-activated connections, `chatter-oauth` and `pipeline-crm-oauth`.
- **Public URL.** Prismatic runs integrations in the cloud, so it can only
  reach Acme's API, webhooks, and the pretend apps' OAuth endpoints at a public
  `PUBLIC_URL`. Locally that's a Cloudflare quick tunnel.

## Set it up

Prerequisites: Node.js 24, Docker (optional, needed for the tunnel profile),
the Prism CLI (`npm install -g @prismatic-io/prism`), and a Prismatic
organization with an embedding signing key and the `headlessConfiguration`
feature.

1. **Configure.** Copy `.env.example` to `.env` and fill it in; the comments
   explain each variable. Save the signing key's private key as
   `prismatic-private-key.pem` here. Ask the person for values you don't have.
2. **Run.** Either `docker compose up --build` (app at http://localhost:8080),
   or without Docker run `npm install && npm run dev` in `backend/` (port
   4000) and in `frontend/` (Vite on 5173, proxying `/api` and `/mock`). Set
   `PUBLIC_URL` to match. The Acme pages, pretend apps, and embedded
   marketplace work now.
3. **Get a public URL** (ask first). `docker compose --profile tunnel up -d`,
   then find the `https://<random>.trycloudflare.com` URL in
   `docker compose logs tunnel`. Set `PUBLIC_URL` to it and recreate the
   backend (`docker compose up -d --force-recreate backend`; a plain restart
   doesn't reread `.env`). Open the app at the tunnel URL. A new hostname can
   take a few minutes to resolve locally even though it already works
   publicly. Quick tunnel URLs change every time the tunnel starts.
4. **Log `prism` in** to the organization in `.env`: the person runs
   `prism login` (add `--profile <name>` to keep other logins). Check with
   `prism me`.
5. **Publish the connectors.** In each of `connectors/acme`,
   `connectors/chatter`, and `connectors/pipeline-crm`:
   `npm install && npm run build && prism components:publish --yes`. If the
   organization already has a different component with key `acme-app` or
   label "Acme App", change both in `connectors/acme/src/index.ts` and
   `componentKey` in `backend/scripts/setup-prismatic.ts`.
6. **Create the shared connections.** Run `prism me:token --type refresh`. It
   prints `token: <value>`; put only the value in `.env` as
   `PRISMATIC_REFRESH_TOKEN`, without printing it. Then run
   `npm run setup:prismatic` in `backend/`. It creates `acme-api`,
   `chatter-oauth`, and `pipeline-crm-oauth` with **Use for workflows** on
   (`defaultForComponent` in the API), and skips any that already exist.
   Recreate the backend so it picks up the token.
7. **Import the integrations.** In each of `integrations/chatter-issue-alerts`,
   `integrations/pipeline-crm-contacts`, and `integrations/contact-import`:
   `npm install && npm run build && mkdir -p .spectral && prism integrations:import --yes`.
   Then `prism integrations:publish <integration-id> --yes` and
   `prism integrations:marketplace <id from the publish output> --available --yes`.
8. **Turn on the workflow builder** for the organization (in Prismatic's
   settings), and for each customer that should use it: in the UI, or with
   `updateCustomer(input: { id, allowEmbeddedDesigner: true })` through
   `prism graphql:query`.
9. **Turn on the assistant** (optional): set `OPENAI_API_KEY` or
   `ANTHROPIC_API_KEY`. Its Prismatic tools are the agentic flows in the
   customer's deployed instances, such as Chatter Issue Alerts'
   `post-chatter-message`.

## Check that it works

Sign in at the public URL with a new email, so the backend provisions a fresh
customer (the backend log says `Provisioned tenant ...`). Then:

1. **Settings > Integrations:** Connect Chatter. The person signs in to
   Chatter and approves access in the pop-up. Pick a channel and connect.
2. **Issues:** create an issue. It appears in that Chatter channel
   (`/mock/chat`), and Settings > Developer shows the subscription and a
   successful delivery.
3. **Settings > Import:** choose a record type, check the suggested mapping
   and preview, then save and import. The contact count rises.
4. **Automations:** create a workflow with the Acme App "Issue Events"
   trigger and a Chatter "Post Message" step. Save and enable it. A second
   subscription appears on the Developer tab; a new issue posts to Chatter.
5. **Integrations** and **Marketplace:** both list the marketplace.
6. **Assistant:** "Post a summary of today's urgent issues to Chatter."

## Change it

- **Branding:** `frontend/src/brand.ts` (or `VITE_BRAND_NAME`,
  `VITE_BRAND_PRIMARY`, `VITE_BRAND_LOGO_URL` at build time) and
  `frontend/src/theme.css`. Prismatic's embedded screens follow light and dark
  mode; their colors come from the organization's theme in Prismatic.
- **Records and sample data:** tables in `backend/src/db.ts`, seed data in
  `backend/src/seed.ts`, Contact Import's Legacy CRM data in
  `integrations/contact-import/src/legacy-crm-data.ts`.
- **Integrations the templates use:** names and stable keys in
  `frontend/src/templates/catalog.ts`. After changing an integration, rerun
  its import and publish a new version.
- **Reset:** delete `backend/data/acme.db` (or the `acme-data` Docker volume).
  Customers already created in Prismatic remain there.

## Acme API

JSON over `PUBLIC_URL/api`. Auth: the session cookie or
`Authorization: Bearer <tenant API key>` (`acme_tk_...`, shown on Settings >
Developer). Errors are `{ "error": { "code", "message", "fields"? } }`.
Lists take `?search=&limit=&offset=` (issues also `?status=&priority=`) and
return `{ data, total, limit, offset }`.

| Method and path                                        | Purpose                                       |
| ------------------------------------------------------ | --------------------------------------------- |
| `POST /auth/login`, `POST /auth/logout`, `GET /me`     | Session                                       |
| `GET/POST /contacts`, `GET/PATCH/DELETE /contacts/:id` | Contacts                                      |
| `GET/POST /issues`, `GET/PATCH/DELETE /issues/:idOrKey` | Issues, by `iss_...` ID or `ACME-12` key     |
| `GET/POST /webhooks`, `DELETE /webhooks/:id`, `POST /webhooks/:id/test`, `GET /webhooks/deliveries` | Webhook subscriptions; `POST` returns `id` and `secret` |
| `GET /prismatic/token`                                 | Prismatic JWT for the signed-in user          |
| `POST /chat`, `GET /chat/tools`                        | The assistant                                 |

Webhook events are `contact.created|updated|deleted`, `issue.created|updated|deleted`,
and `ping`. Each request has `X-Acme-Event`, `X-Acme-Delivery`, and
`X-Acme-Signature: sha256=<hex HMAC-SHA256 of the raw body with the subscription secret>`,
and a body of `{ id, event, occurredAt, tenantId, data, previous? }`.
Delivery is asynchronous, with up to 3 attempts.

## Checks

In every package: `npm run check` (Biome) and `npm run typecheck`. In
`backend/`, `connectors/*`, and `integrations/*`: `npm test`. Run them before
handing off changes.

## Troubleshooting

| Symptom                                                        | Cause and fix                                                                                     |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Connect buttons say an integration isn't available             | It isn't imported, published, and available in the marketplace, or its name doesn't match `catalog.ts`. |
| Deploying Chatter or Pipeline CRM fails; OAuth pop-up can't load | `PUBLIC_URL` isn't the live tunnel URL, or the backend wasn't recreated after changing it.       |
| `setup:prismatic` says it can't exchange the refresh token (403) | The value includes the `token:` label, or `prism` was logged in to a different organization.     |
| The workflow builder asks customers for an Acme API URL and key | `acme-api` doesn't have **Use for workflows** on. Rerun `npm run setup:prismatic`.                 |
| The backend logs that `PRISMATIC_REFRESH_TOKEN` is not set      | Add it to `.env`, then recreate the backend container.                                           |
| Publishing the connector fails because the label exists         | Another component uses the label; rename it as in step 5.                                         |
| Automations shows nothing                                       | The workflow builder isn't turned on for the organization or this customer (step 8).             |
