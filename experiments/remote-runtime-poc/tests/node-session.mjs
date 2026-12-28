import { openSession } from "../consumers/node/loader.mjs";
const sessions = [];
process.on("message", async ({ action, index = 0 }) => {
  try {
    if (action === "open") sessions.push(await openSession());
    process.send({ result: sessions[index].score({ points: 3 }) });
  } catch (error) {
    process.send({ error: error.message });
  }
});
