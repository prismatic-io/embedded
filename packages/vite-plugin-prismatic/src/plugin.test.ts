import { generateKeyPairSync } from "node:crypto";
import type { AddressInfo } from "node:net";
import jsonwebtoken, { type JwtPayload } from "jsonwebtoken";
import { createServer, type ViteDevServer } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import type { PrismaticConfig } from "./auth.js";
import { type PrismaticPluginOptions, prismatic } from "./plugin.js";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

const config: PrismaticConfig = {
  prismaticUrl: "https://app.prismatic.io",
  sub: "user-1",
  name: "Demo User",
  organization: "T3JnYW5pemF0aW9uOg==",
  customer: "customer-1",
  customerName: "Demo Customer",
  role: "admin",
  tokenValidSeconds: 3600,
  signingKey: privateKey,
};

let server: ViteDevServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

const start = async (options: PrismaticPluginOptions) => {
  server = await createServer({
    configFile: false,
    logLevel: "silent",
    root: import.meta.dirname,
    server: { port: 0, host: "127.0.0.1", ws: false },
    plugins: [prismatic(options)],
  });
  await server.listen();
  const { port } = server.httpServer?.address() as AddressInfo;
  return (path: string) => fetch(`http://127.0.0.1:${port}${path}`);
};

const json = async (res: Response) =>
  (await res.json()) as { token: string; error: string };

const verify = (token: string) =>
  jsonwebtoken.verify(token, publicKey, {
    algorithms: ["RS256"],
  }) as JwtPayload;

describe("prismatic plugin", () => {
  it("only applies to the dev server", () => {
    const plugin = prismatic({ auth: { config } });
    expect(plugin.name).toBe("prismatic");
    expect(plugin.apply).toBe("serve");
  });

  it("serves a signed token at /_pio/api/authenticate by default", async () => {
    const get = await start({ auth: { config } });
    const res = await get("/_pio/api/authenticate");

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    const claims = verify((await json(res)).token);
    expect(claims).toMatchObject({
      sub: "user-1",
      name: "Demo User",
      organization: config.organization,
      customer: "customer-1",
      customer_name: "Demo Customer",
      role: "admin",
    });
    expect(claims.exp).toBe((claims.iat ?? 0) + config.tokenValidSeconds);
  });

  it("does not serve the auth route outside the prefix", async () => {
    const get = await start({ auth: { config } });
    const res = await get("/api/authenticate");
    expect(res.headers.get("content-type")).not.toBe("application/json");
  });

  it("moves the auth route with a custom prefix", async () => {
    const get = await start({ routePrefix: "/dev/", auth: { config } });

    expect((await get("/dev/api/authenticate")).status).toBe(200);
    expect(
      (await get("/_pio/api/authenticate")).headers.get("content-type"),
    ).not.toBe("application/json");
  });

  it("honors a custom auth path under the prefix", async () => {
    const get = await start({ auth: { config, path: "/token/" } });
    expect((await get("/_pio/token")).status).toBe(200);
  });

  it("serves named identities merged over the base config", async () => {
    const get = await start({
      auth: {
        config,
        identities: { viewer: { sub: "user-2", role: "user" } },
      },
    });

    const claims = verify(
      (await json(await get("/_pio/api/authenticate/viewer?x=1"))).token,
    );
    expect(claims).toMatchObject({
      sub: "user-2",
      role: "user",
      customer: "customer-1",
    });
  });

  it("404s an unknown identity", async () => {
    const get = await start({
      auth: { config, identities: { viewer: { sub: "user-2" } } },
    });
    const res = await get("/_pio/api/authenticate/toString");

    expect(res.status).toBe(404);
    expect(await json(res)).toEqual({ error: "Unknown identity: toString" });
  });

  it("returns 500 with the signing error", async () => {
    const get = await start({
      auth: { config: { ...config, signingKey: "not a key" } },
    });
    const res = await get("/_pio/api/authenticate");

    expect(res.status).toBe(500);
    expect((await json(res)).error).toEqual(expect.any(String));
  });

  it("registers nothing without auth", async () => {
    const get = await start({});
    const res = await get("/_pio/api/authenticate");
    expect(res.headers.get("content-type")).not.toBe("application/json");
  });
});
