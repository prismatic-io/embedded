import { chromium } from "playwright";
import { fork } from "node:child_process";
import { once } from "node:events";
import { root, build } from "./build.mjs";
import { startServers } from "./servers.mjs";

export const harness = async () => {
  await build();
  const close = await startServers();
  let browser;
  let child;
  try {
    browser = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
    const page = await browser.newPage();
    const requests = [];
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== "127.0.0.1" || !["4317", "4318"].includes(url.port)) {
        throw new Error(`External request prohibited: ${url}`);
      }
      requests.push(url.href);
      await route.continue();
    });
    await page.goto("http://127.0.0.1:4318");
    await page.waitForFunction(() => Boolean(window.openSession));
    child = fork(`${root}tests/node-session.mjs`, { cwd: root, stdio: ["ignore", "inherit", "inherit", "ipc"] });
    const node = async (message) => {
      const reply = once(child, "message", { signal: AbortSignal.timeout(10000) });
      child.send(message);
      return (await reply)[0];
    };
    return { page, node, requests, close: async () => {
      child.kill();
      await once(child, "exit");
      await browser.close();
      await close();
    } };
  } catch (error) {
    child?.kill();
    await browser?.close();
    await close();
    throw error;
  }
};
