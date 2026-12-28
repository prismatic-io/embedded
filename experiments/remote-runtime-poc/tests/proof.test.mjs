import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { root, build } from "../scripts/build.mjs";
import { harness } from "../scripts/harness.mjs";
import { openSession } from "../consumers/node/loader.mjs";

test("remote-only update, plain Node, real cross-origin browser and negative cases", async () => {
  const sourcePath = `${root}server/runtime/score.mjs`;
  const original = await readFile(sourcePath, "utf8");
  const consumers = async () => {
    const result = {};
    for (const directory of ["node", "browser"]) {
      for (const file of await readdir(`${root}consumers/${directory}`)) {
        result[`${directory}/${file}`] = await readFile(`${root}consumers/${directory}/${file}`, "utf8");
      }
    }
    return result;
  };
  const before = await consumers();
  const run = await harness();
  try {
    const firstNode = await run.node({ action: "open" });
    const firstBrowser = await run.page.evaluate(async () => {
      window.oldSession = await window.openSession();
      return window.oldSession.score({ points: 3 });
    });
    assert.deepEqual(firstNode.result, firstBrowser);
    assert.equal(typeof firstBrowser.score, "number");

    // Only the server's implementation changes; no consumer build/install occurs.
    await writeFile(sourcePath, original.replace("points * 7", "points * 11").replace("demo-1", "demo-2"));
    await build();
    const secondNode = await run.node({ action: "open", index: 1 });
    const secondBrowser = await run.page.evaluate(async () => {
      const fresh = await window.openSession();
      try { return await fresh.score({ points: 3 }); } finally { fresh.dispose(); }
    });
    assert.deepEqual(secondNode.result, secondBrowser);
    assert.notEqual(secondBrowser.score, firstBrowser.score);
    assert.notEqual(secondBrowser.version, firstBrowser.version);
    assert.deepEqual((await run.node({ action: "score" })).result, firstBrowser);
    assert.deepEqual(await run.page.evaluate(() => window.oldSession.score({ points: 3 })), firstBrowser);
    assert.deepEqual(await consumers(), before);
    for (const text of Object.values(before)) {
      assert.doesNotMatch(text, /points\s*\*|demo-1|server\/runtime|score\.mjs/);
    }
    const forbiddenSource = await run.page.request.get(
      `http://127.0.0.1:4318/@fs/${root}server/runtime/score.mjs`);
    assert.equal(forbiddenSource.status(), 403);

    const manifestPath = `${root}server/public/manifest.json`;
    const metadata = JSON.parse(await readFile(manifestPath, "utf8"));
    await writeFile(manifestPath, JSON.stringify({ ...metadata, contract: 999 }));
    assert.match((await run.node({ action: "open" })).error, /Incompatible contract/);
    let bundleRequested = false;
    await assert.rejects(openSession({ request: async (url) => {
      if (!url.endsWith("manifest.json")) bundleRequested = true;
      return new Response(JSON.stringify({ ...metadata, contract: 999 }));
    } }), /Incompatible contract/);
    assert.equal(bundleRequested, false);
    for (const mismatch of [{ host: 999 }, { capabilities: ["arbitrary"] }]) {
      await assert.rejects(openSession({ request: async () =>
        new Response(JSON.stringify({ ...metadata, ...mismatch })) }), /Incompatible contract/);
    }
    await writeFile(manifestPath, JSON.stringify(metadata));
    const artifact = `${root}server/public${metadata.module}`;
    const bytes = await readFile(artifact);
    try {
      await writeFile(artifact, 'throw new Error("MUST NOT EXECUTE");');
      assert.match((await run.node({ action: "open" })).error, /Artifact digest rejected/);
    } finally { await writeFile(artifact, bytes); }

    const negatives = await run.page.evaluate(async () => {
      const session = window.oldSession;
      const failures = [];
      for (const [op, input] of [["unknown", { points: 3 }], ["score", { points: "bad" }],
        ["score", { points: 3, extra: true }]]) {
        try { await session.request(op, input); failures.push("unexpected success"); }
        catch (error) { failures.push(error.message); }
      }
      try { await session.request("score", { points: "x".repeat(2000) }); }
      catch (error) { failures.push(error.message); }
      const frame = document.querySelector("iframe");
      // Valid source with wrong origin, then valid origin with wrong source.
      window.dispatchEvent(new MessageEvent("message", {
        origin: "http://wrong.invalid", source: frame.contentWindow,
        data: { protocol: 1, id: 999, result: "spoof" },
      }));
      window.dispatchEvent(new MessageEvent("message", {
        origin: "http://127.0.0.1:4317", source: window,
        data: { protocol: 1, id: 999, result: "spoof" },
      }));
      const pending = session.score({ points: 3 }).catch((error) => error.message);
      session.dispose();
      const disposed = await pending;
      return { failures, disposed, frames: document.querySelectorAll("iframe").length };
    });
    assert.deepEqual(negatives.failures, [...Array(3).fill("Invalid operation or input"), "Request too large"]);
    assert.equal(negatives.disposed, "Disposed");
    assert.equal(negatives.frames, 0);

    // Spoof a matching pending response: either incorrect boundary must be ignored.
    await run.page.evaluate(async () => { window.timed = await window.openSession(); });
    const unspoofed = await run.page.evaluate(async () => {
      const frame = document.querySelector("iframe");
      const pending = window.timed.score({ points: 3 });
      for (const [origin, source] of [
        ["http://wrong.invalid", frame.contentWindow], ["http://127.0.0.1:4317", window],
      ]) window.dispatchEvent(new MessageEvent("message", {
        origin, source, data: { protocol: 1, id: 1, result: "spoof" },
      }));
      return pending;
    });
    assert.deepEqual(unspoofed, secondBrowser);
    // Navigate the session's iframe away so it cannot answer any subsequent request.
    const iframe = run.page.frames().find((frame) => frame.url() === "http://127.0.0.1:4317/");
    await iframe.goto("about:blank");
    const timed = await run.page.evaluate(async () => {
      try { await window.timed.score({ points: 3 }); return "unexpected success"; }
      catch (error) { return error.message; }
      finally { window.timed.dispose(); }
    });
    assert.equal(timed, "Request timeout");
    assert.ok(run.requests.some((url) => url.includes("/modules/")));
    console.log("Verified runtime-only update:", firstBrowser, "->", secondBrowser);
  } finally {
    await writeFile(sourcePath, original);
    await build();
    await run.close();
  }
});
