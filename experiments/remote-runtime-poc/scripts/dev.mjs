import { watch } from "node:fs";
import { build, root } from "./build.mjs";
import { startServers } from "./servers.mjs";

await build();
const close = await startServers();
let building = Promise.resolve();
const watcher = watch(`${root}server/runtime/score.mjs`, () => {
  building = building.then(build).catch(console.error);
});
console.log("Runtime http://127.0.0.1:4317 | Consumer http://127.0.0.1:4318");
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, async () => {
  watcher.close();
  await building;
  await close();
  process.exit();
});
