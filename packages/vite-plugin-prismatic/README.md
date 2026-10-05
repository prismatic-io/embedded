<div align="center">
  <img src="https://prismatic.io/favicon-48x48.png" />
  <h1>@prismatic-io/vite-plugin-prismatic</h1>
</div>

`@prismatic-io/vite-plugin-prismatic` adds dev-server support for building against [Prismatic](https://prismatic.io/) locally. Today it mints signed [embedded JWTs](https://prismatic.io/docs/embed/authenticate-users/), so a local app can authenticate without standing up a backend.

**Dev only.** With `auth`, the plugin holds an RS256 private key in the vite process and will sign a token for anyone who can reach the route. It declares `apply: "serve"`, so it is inert during `vite build`.

## Usage

Keep your claims in a gitignored file and import them:

```ts
// vite.config.ts
import { defineConfig } from "vite";
import { prismatic } from "@prismatic-io/vite-plugin-prismatic";
import prismaticConfig from "./prismatic.config.local";

export default defineConfig({
  plugins: [prismatic({ auth: { config: prismaticConfig } })],
});
```

```ts
// prismatic.config.local.ts  (gitignored)
import type { PrismaticConfig } from "@prismatic-io/vite-plugin-prismatic";

const config: PrismaticConfig = {
  prismaticUrl: "https://app.prismatic.io",
  sub: "00000000-0000-0000-0000-000000000000",
  organization: "T3JnYW5pemF0aW9uOg==",
  customer: "my-customer-external-id",
  customerName: "Demo Customer",
  name: "Demo User",
  role: "admin",
  tokenValidSeconds: 3600,
  signingKey: `-----BEGIN PRIVATE KEY-----
PASTE_YOUR_KEY_HERE
-----END PRIVATE KEY-----`,
};

export default config;
```

Then fetch a token in the app:

```ts
const { token } = await fetch("/_pio/api/authenticate").then((r) => r.json());
```

## Routes

Every route the plugin owns sits under `routePrefix` (default `_pio`), so it stays clear of the app's own routes and the vite proxy.

| Route | Returns |
|---|---|
| `/_pio/api/authenticate` | `{ token }` signed from `auth.config` |
| `/_pio/api/authenticate/<name>` | `{ token }` signed from `auth.identities[name]` merged over `auth.config`; 404 for an unknown name |

## Options

| Option | Default | What it does |
|---|---|---|
| `routePrefix` | `_pio` | Prefix for every plugin route. Slashes are optional; `""` mounts at the root. |
| `auth` | — | Enables the auth route. Omit to register nothing. |
| `auth.config` | — | Required with `auth`. The claims to sign, as `PrismaticConfig`. |
| `auth.identities` | `{}` | Named identities, each a partial `PrismaticConfig` merged over `config`. |
| `auth.path` | `api/authenticate` | Auth route path under the prefix. |

Several identities against one config — switch users or customers from the app by name:

```ts
prismatic({
  auth: {
    config: prismaticConfig,
    identities: {
      admin: { sub: "demo-admin", role: "admin" },
      viewer: { sub: "demo-viewer", role: "user" },
      other: { customer: "other-customer", sub: "other-admin" },
    },
  },
});
// fetch("/_pio/api/authenticate/viewer")
```

The config is a plugin parameter rather than a path the plugin loads, so where the file lives, what it is called, and how it is kept out of version control are yours to decide — and a missing config is a compile error rather than a 500 at request time.

A token is signed per request, not once at startup: `exp` is relative to signing time, and a dev server routinely outlives `tokenValidSeconds`.

## Claims

`PrismaticConfig` maps to the JWT as Prismatic expects it — `customerName` is signed as `customer_name`, and `nbf`/`iat`/`exp` are derived at signing time:

```
sub, external_id, name, organization, customer,
customer_name  ← customerName
nbf = iat = now,  exp = now + tokenValidSeconds,  role
```

`prismaticUrl` is not a claim; it is carried here so an app can read the target stack from the same config it signs against.

## License

MIT
