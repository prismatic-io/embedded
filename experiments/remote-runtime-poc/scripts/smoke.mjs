import { readFile } from "node:fs/promises";
import { harness } from "./harness.mjs";
import { root } from "./build.mjs";
const run = await harness();
try {
  console.log("Source:", (await readFile(`${root}server/runtime/score.mjs`, "utf8")).trim());
  console.log("Manifest:", await (await fetch("http://127.0.0.1:4317/manifest.json")).json());
  console.log("Node:", await run.node({ action: "open" }));
  console.log("Browser:", await run.page.evaluate(async () => {
    const session = await window.openSession();
    try { return await session.score({ points: 3 }); } finally { session.dispose(); }
  }));
  console.log("Browser requests:", run.requests);
} finally {
  await run.close();
}
