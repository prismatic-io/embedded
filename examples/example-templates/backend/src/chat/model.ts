/**
 * Picks the language model for the AI assistant from AI_PROVIDER, AI_MODEL,
 * and the provider's API key. To use another provider, install its AI SDK
 * package and add it here.
 */

import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import type { Config } from "../config.ts";

export function createChatModel(ai: NonNullable<Config["ai"]>) {
  switch (ai.provider) {
    case "anthropic":
      return createAnthropic({ apiKey: ai.apiKey })(ai.model);
    case "openai":
      return createOpenAI({ apiKey: ai.apiKey })(ai.model);
  }
}
