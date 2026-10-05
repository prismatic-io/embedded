/** Prefix for every dev-server route the plugin owns, so they stay clear of the app's own. */
export const DEFAULT_ROUTE_PREFIX = "_pio";

const trimSlashes = (value: string): string => value.replace(/^\/+|\/+$/g, "");

/**
 * Builds plugin route paths under one prefix. Every route the plugin registers
 * goes through this, so changing `routePrefix` moves all of them together.
 *
 * Leading and trailing slashes on both the prefix and the path are ignored, and
 * an empty prefix mounts routes at the root.
 *
 * ```ts
 * createRoute("_pio")("api/authenticate"); // "/_pio/api/authenticate"
 * createRoute("/dev/")("/api/authenticate/"); // "/dev/api/authenticate"
 * ```
 */
export const createRoute = (
  prefix: string = DEFAULT_ROUTE_PREFIX,
): ((path: string) => string) => {
  const base = trimSlashes(prefix);
  return (path) =>
    `/${[base, trimSlashes(path)].filter((part) => part.length > 0).join("/")}`;
};
