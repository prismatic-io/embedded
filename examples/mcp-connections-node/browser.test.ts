import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { startFixture, fixtureToken } from "./fixture.js";
import { connectStdio } from "./protocol.js";
import { resourceUri } from "./server.js";

const fixture = await startFixture();
const host = await connectStdio(fixture.env);
const browser = await chromium.launch({
  ...(process.env.SOLIS_BROWSER_CHANNEL
    ? { channel: process.env.SOLIS_BROWSER_CHANNEL }
    : {}),
});
try {
  const page = await browser.newPage({ viewport: { width: 920, height: 950 } });
  const network: string[] = [];
  const errors: string[] = [];
  const opened: string[] = [];
  const calls: string[] = [];
  page.on("request", (request) => network.push(request.url()));
  page.on("pageerror", (error) => errors.push(error.message));
  await page.exposeFunction(
    "hostCallTool",
    async (params: { name: string; arguments?: Record<string, unknown> }) => {
      calls.push(params.name);
      return host.client.callTool(params);
    },
  );
  await page.exposeFunction(
    "hostOpenLink",
    async ({ url }: { url: string }) => {
      opened.push(url);
      // A fixture gesture substitutes only browser consent, not the SDK/runtime.
      fixture.completeConsent();
      return {};
    },
  );
  await page.setContent(
    await readFile(
      new URL("./dist-harness/harness.html", import.meta.url),
      "utf8",
    ),
  );
  const resource = await host.client.readResource({ uri: resourceUri });
  assert("text" in resource.contents[0]);
  const html = resource.contents[0].text;
  await page.evaluate((content) => window.mountApp(content), html);
  const app = page.frameLocator('iframe[title="Connection manager"]');
  await app.getByRole("heading", { name: "Fixture OAuth" }).waitFor();
  assert.equal(opened.length, 0, "No authorization without a user gesture.");
  assert.equal(
    calls.filter((name) => name === "authorize_connection").length,
    0,
  );
  await app.getByRole("button", { name: "Connect ↗", exact: true }).click();
  await app
    .getByRole("status")
    .filter({ hasText: "Finish authorization" })
    .waitFor();
  assert.equal(opened.length, 1);
  assert(opened[0].startsWith("https://oauth.example.test/"));
  assert.equal(
    calls.filter((name) => name === "authorize_connection").length,
    1,
  );
  await app.getByRole("button", { name: "↻ Refresh" }).click();
  await app.getByRole("button", { name: "Connected ✓", exact: true }).waitFor();
  assert.equal(
    await app
      .getByRole("button", { name: "Connected ✓", exact: true })
      .isDisabled(),
    true,
  );
  fixture.setFailure(true);
  await app.getByRole("button", { name: "↻ Refresh" }).click();
  await app.getByRole("alert").waitFor();
  fixture.setFailure(false);
  await app.getByRole("button", { name: "↻ Refresh" }).click();
  await app.getByRole("button", { name: "Connected ✓", exact: true }).waitFor();
  assert.equal(await app.locator("iframe").count(), 0);
  assert.equal(
    page.frames().length,
    2,
    "Only host and MCP App, no nested frames.",
  );
  assert.deepEqual(
    network,
    [],
    "The UI must make no browser network requests, including platform/token/runtime calls.",
  );
  assert.deepEqual(errors, []);
  assert(!(await page.content()).includes(fixtureToken));
  const screenshot = process.env.SOLIS_SCREENSHOT_PATH;
  if (screenshot) await page.screenshot({ path: screenshot });
  console.log(
    "Browser proof passed: actual stdio + published remote runtime; gesture -> app-only authorize -> official host openLink -> fake consent -> refresh ACTIVE; frame-src blob:data, connect-src none, zero UI requests.",
  );
} finally {
  await browser.close();
  await host.close();
  await fixture.close();
}
