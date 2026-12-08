import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createTestApp } from "./helpers.ts";

describe("AI assistant", () => {
  it("returns 503 with setup instructions when no AI key is set", async () => {
    const { login, request } = createTestApp();
    const { cookie } = await login("ai@example.com");

    const chat = await request("POST", "/api/chat", {
      cookie,
      body: { messages: [] },
    });
    assert.equal(chat.status, 503);
    assert.equal(chat.json.error.code, "ai_not_configured");
    assert.match(
      chat.json.error.message,
      /OPENAI_API_KEY or ANTHROPIC_API_KEY/,
    );

    const tools = await request("GET", "/api/chat/tools", { cookie });
    assert.equal(tools.status, 503);
  });

  it("requires a session", async () => {
    const { request } = createTestApp();
    assert.equal((await request("GET", "/api/chat/tools")).status, 401);
  });

  it("lists Acme's tools, and why Prismatic's are missing", async () => {
    // A placeholder key: listing tools never calls the AI provider.
    const { login, request, deps } = createTestApp({
      ANTHROPIC_API_KEY: "placeholder",
    });
    assert.equal(deps.config.ai?.provider, "anthropic");
    assert.equal(deps.config.ai?.model, "claude-sonnet-5-5");
    const { cookie } = await login("ai@example.com");

    const response = await request("GET", "/api/chat/tools", { cookie });
    assert.equal(response.status, 200);
    const names = response.json.tools.map((t: { name: string }) => t.name);
    assert.deepEqual(names, ["searchContacts", "searchIssues", "createIssue"]);
    const createIssue = response.json.tools[2];
    assert.equal(createIssue.source, "acme");
    assert.deepEqual(
      createIssue.parameters.find((p: { name: string }) => p.name === "title"),
      {
        name: "title",
        type: "string",
        description: "A short summary of the issue.",
        required: true,
      },
    );
    assert.match(response.json.prismaticError, /not configured/);
  });

  it("picks the provider from AI_PROVIDER or the key that's set", () => {
    const openai = createTestApp({ OPENAI_API_KEY: "x" }).deps.config.ai;
    assert.equal(openai?.provider, "openai");
    assert.equal(openai?.model, "gpt-5.6-terra");
    const chosen = createTestApp({
      OPENAI_API_KEY: "x",
      ANTHROPIC_API_KEY: "y",
      AI_PROVIDER: "openai",
      AI_MODEL: "m",
    }).deps.config.ai;
    assert.deepEqual(chosen, { provider: "openai", apiKey: "x", model: "m" });
    assert.equal(
      createTestApp({ AI_PROVIDER: "openai", ANTHROPIC_API_KEY: "y" }).deps
        .config.ai,
      undefined,
    );
  });
});
