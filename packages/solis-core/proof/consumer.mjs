// Unchanged native consumer. It contains no domain query, mapper, or expected result.
import { createNodeClient } from "@prismatic-io/solis-core/node";

if (typeof window !== "undefined" || typeof document !== "undefined")
  throw new Error("This proof must use plain Node without a browser host.");
const clients = new Map();
process.on("message", async ({ id, operation, session }) => {
  try {
    let value;
    if (operation === "open") {
      const client = createNodeClient({
        prismaticUrl: process.env.SOLIS_PROOF_ORIGIN,
        cacheDir: process.env.SOLIS_PROOF_CACHE,
        allowInsecureLocalhost: true,
        trustRemoteCode: true,
        session: {
          scope: session,
          getAccessToken: async () => "proof-only-token",
        },
      });
      clients.set(session, client);
      value = await client.runtimeInfo();
    } else if (operation === "read") {
      const observation = await clients.get(session).executions.get({
        instanceId: "system-instance",
        executionId: "execution",
      });
      const reader = observation.state().getReader();
      try {
        value = (await reader.read()).value;
      } finally {
        await reader.cancel();
        observation[Symbol.dispose]();
      }
    } else if (operation === "close") {
      clients.get(session)?.dispose();
      clients.delete(session);
      value = true;
    } else throw new Error("Unknown proof operation");
    process.send({ id, value });
  } catch (error) {
    process.send({ id, error: { message: error.message, code: error.code } });
  }
});
process.on("disconnect", () => {
  for (const client of clients.values()) client.dispose();
  process.exit(0);
});
