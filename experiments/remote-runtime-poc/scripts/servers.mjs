import { createServer } from "vite";
import { readFile } from "node:fs/promises";
import { root } from "./build.mjs";

export const startServers = async () => {
  const servers = [];
  try {
    for (const [directory, port] of [["server", 4317], ["consumers/browser", 4318]]) {
      const server = await createServer({
        configFile: false, root: `${root}${directory}`,
        plugins: directory === "server" ? [{
          name: "immutable-runtime-artifacts",
          configureServer(server) {
            server.middlewares.use(async (request, response, next) => {
              const path = new URL(request.url, "http://127.0.0.1").pathname;
              if (!/^\/modules\/[a-f0-9]{64}\.mjs$/.test(path)) return next();
              try {
                const bytes = await readFile(`${root}server/public${path}`);
                response.setHeader("Content-Type", "text/javascript");
                response.setHeader("Cache-Control", "public, max-age=31536000, immutable");
                response.end(bytes);
              } catch {
                response.statusCode = 404;
                response.end();
              }
            });
          },
        }] : [],
        server: { host: "127.0.0.1", port, strictPort: true, hmr: false, watch: null,
          cors: false, fs: { strict: true, allow: [`${root}${directory}`] } },
      });
      await server.listen();
      servers.push(server);
    }
    return () => Promise.all(servers.map((server) => server.close()));
  } catch (error) {
    await Promise.all(servers.map((server) => server.close()));
    throw error;
  }
};
