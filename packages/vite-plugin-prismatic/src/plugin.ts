import type { ViteDevServer } from "vite";
import {
  createAuthHandler,
  DEFAULT_AUTH_PATH,
  type PrismaticAuthOptions,
} from "./auth.js";
import { createRoute, DEFAULT_ROUTE_PREFIX } from "./routes.js";

export interface PrismaticPluginOptions {
  /**
   * Prefix for every dev-server route the plugin owns. Defaults to `_pio`, so
   * the auth route is `/_pio/api/authenticate`. Slashes are optional; an empty
   * string mounts routes at the root.
   */
  routePrefix?: string;
  /** Serve signed embedded JWTs. Omit to leave the auth route unregistered. */
  auth?: PrismaticAuthOptions;
}

/**
 * Returned as a structural plugin object rather than vite's own `Plugin`.
 *
 * A consumer in a different workspace resolves its own copy of vite, and a
 * `Plugin` from this package's copy is then a nominally different type: passing
 * it to `defineConfig` fails to match. The shape is what vite actually
 * consumes, so widening the declaration costs nothing and works against any
 * 8.x install.
 */
export type PrismaticDevServerPlugin = {
  name: string;
  apply: "serve";
  configureServer: (server: ViteDevServer) => void;
};

/**
 * Dev-server support for building against Prismatic locally.
 *
 * With `auth`, serves a freshly signed Prismatic embedded JWT, so a local app
 * can authenticate without standing up a backend.
 *
 * Dev only — this holds a private key in the vite process and will mint a token
 * for anyone who can reach the route. `configureServer` is not called for
 * `vite build`, so it cannot reach production, but do not port the approach
 * there.
 *
 * ```ts
 * import prismaticConfig from "./prismatic.config.local";
 *
 * export default defineConfig({
 *   plugins: [prismatic({ auth: { config: prismaticConfig } })],
 * });
 * ```
 */
export const prismatic = ({
  routePrefix = DEFAULT_ROUTE_PREFIX,
  auth,
}: PrismaticPluginOptions = {}): PrismaticDevServerPlugin => {
  const route = createRoute(routePrefix);

  return {
    name: "prismatic",
    apply: "serve",
    configureServer: (server) => {
      if (auth) {
        server.middlewares.use(
          route(auth.path ?? DEFAULT_AUTH_PATH),
          createAuthHandler(auth),
        );
      }
    },
  };
};
