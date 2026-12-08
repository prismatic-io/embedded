# Chatter connector

A Prismatic [custom connector](https://prismatic.io/docs/custom-connectors/)
for **Chatter**, a pretend team chat app that the Acme example app's backend hosts at
`/mock/chat`. Chatter is fictional, so demos of Prismatic's integrations need
no real third-party account.

| Kind         | Keys |
| ------------ | ---- |
| Component    | `chatter` |
| Connection   | `chatterOAuth` (OAuth 2.0 authorization code): inputs `authorizeUrl`, `tokenUrl`, `scopes`, `clientId`, `clientSecret` |
| Actions      | `listChannels` (List Channels), `postMessage` (Post Message) |
| Data sources | `selectChannel` (Select Channel), used by Post Message's Channel input |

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

Chatter signs people in with OAuth 2.0 (authorization code, with refresh
tokens), like a real SaaS app. When a customer clicks **Connect**, Prismatic
opens Chatter's sign-in and consent page ("Allow Acme to access your Chatter
workspace?"), exchanges the returned code for tokens, and refreshes the access
token (it expires after an hour) with the refresh token. Actions send the
access token as `Authorization: Bearer <token>`.

### Tunnel URLs

Prismatic exchanges codes and calls Chatter's API from the cloud, so the
example app must be publicly reachable, for example with
`docker compose --profile tunnel up` (see the example's AGENTS.md). With
`PUBLIC_URL` set to that public URL, such as `https://example.trycloudflare.com`:

| Input           | Value |
| --------------- | ----- |
| Authorize URL   | `<PUBLIC_URL>/mock/chat/oauth/authorize` |
| Token URL       | `<PUBLIC_URL>/mock/chat/oauth/token` |
| Scopes          | `channels:read chat:write` (the default) |
| Client ID       | `acme-demo-client` (the default; the backend's `MOCK_OAUTH_CLIENT_ID`) |
| Client Secret   | `acme-demo-secret` (the default; the backend's `MOCK_OAUTH_CLIENT_SECRET`) |

The connection has no separate API URL input: the connector calls the API on
the same host as the token URL, at `<PUBLIC_URL>/mock/chat/api`. A quick
tunnel's URL changes each time it starts, so update the Authorize and Token
URLs when it does.

### Customer-activated connection

The org sets these values once, in a customer-activated connection with stable
key **`chatter-oauth`** built on this connector's `chatterOAuth` connection. Customers
then only click **Connect** and approve access. The backend's
`npm run setup:prismatic` script creates it from `PUBLIC_URL`, or you can
create it under **Connections** in Prismatic with the values above.

### Demo sign-in

Chatter's sign-in page takes any email and password, like Acme's. The first
sign-in for an email creates a new Chatter workspace with channels #general, #support, #engineering, and #customer-success. Open
`<PUBLIC_URL>/mock/chat` to see that workspace and the messages workflows post (it refreshes every few seconds).

## Actions

- **List Channels** returns `{ data: [{ id, name, isPrivate }] }`.
- **Post Message** takes a channel (a dropdown, or a channel ID or name such as
  `support`; a leading `#` is ignored), the message text, and optional
  **Blocks** (a JSON array of rich-layout blocks). It returns the posted
  message, `{ id, channel, ts, text }`.
