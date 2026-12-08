/**
 * The AI assistant (the ai-agent-tools template).
 *
 * - `POST /api/chat` streams a reply in the AI SDK's UI message stream
 *   format, which the frontend's `useChat` hook reads.
 * - `GET /api/chat/tools` lists the tools the assistant can call.
 *
 * The assistant has two kinds of tools:
 *
 * - Acme's own (chat/acme-tools.ts), which read and change Acme records.
 * - Prismatic's MCP flow server, which offers the agentic flows of the
 *   integrations this customer has deployed, such as "Post Chatter Message".
 *   It connects as the signed-in user, so each customer sees
 *   only their own tools.
 *
 * Without OPENAI_API_KEY or ANTHROPIC_API_KEY, both routes return 503.
 */

import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { Hono } from "hono";
import { z } from "zod";
import { type AppDeps, type AppEnv, scopeOf } from "../app.ts";
import type { Tenant, User } from "../auth.ts";
import { requireUser } from "../auth.ts";
import { acmeTools, describeAcmeTools } from "../chat/acme-tools.ts";
import { createChatModel } from "../chat/model.ts";
import { ApiError, readBody } from "../http.ts";
import {
  connectPrismaticMcp,
  describePrismaticTools,
} from "../prismatic/mcp.ts";

const INSTRUCTIONS = `You are the AI assistant built into Acme, an app for managing contacts and support issues.
- For Acme data (contacts and issues), use the Acme tools: searchContacts, searchIssues, and createIssue.
- For the customer's other apps (like Chatter or Pipeline CRM), use the other tools. They come from integrations the customer has connected.
- If no tool fits a request, say so, and suggest connecting a matching integration on Acme's Integrations page.
- Refer to issues by key, such as ACME-12. Be concise.`;

const chatBodySchema = z.object({
  messages: z.array(
    z.custom<UIMessage>((value) => typeof value === "object" && value !== null),
  ),
});

/**
 * Connects to Prismatic's MCP flow server for this user. If Prismatic isn't
 * configured or can't be reached, the assistant still works with Acme's own
 * tools, and `error` says why the Prismatic tools are missing.
 */
async function prismaticTools(deps: AppDeps, user: User, tenant: Tenant) {
  if (deps.config.prismatic.problems.length > 0) {
    return {
      error: "Prismatic is not configured, so only Acme tools are available.",
    };
  }
  try {
    return await connectPrismaticMcp(deps.config, user, tenant);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(
      `[chat] Couldn't connect to Prismatic's MCP flow server: ${message}`,
    );
    return {
      error: `Couldn't connect to Prismatic's MCP flow server: ${message}`,
    };
  }
}

export function chatRoutes(deps: AppDeps) {
  return new Hono<AppEnv>()
    .use(requireUser(deps))
    .use(async (_c, next) => {
      if (!deps.config.ai) {
        throw new ApiError(
          503,
          "ai_not_configured",
          "The AI assistant needs an AI provider key. Set OPENAI_API_KEY or ANTHROPIC_API_KEY in .env at the example-templates root, then restart the backend.",
        );
      }
      await next();
    })
    .post("/", async (c) => {
      const { messages } = await readBody(c, chatBodySchema);
      const user = c.var.user as User;
      const ai = deps.config.ai as NonNullable<AppDeps["config"]["ai"]>;

      const mcp = await prismaticTools(deps, user, c.var.tenant);
      const tools = {
        ...("tools" in mcp ? mcp.tools : {}),
        ...acmeTools(scopeOf(deps, c.var.tenant)),
      };
      const closeMcp = () => ("client" in mcp ? mcp.client.close() : undefined);

      const result = streamText({
        model: createChatModel(ai),
        instructions: INSTRUCTIONS,
        messages: await convertToModelMessages(messages, { tools }),
        tools,
        stopWhen: isStepCount(5),
        abortSignal: c.req.raw.signal,
        // Close the MCP connection however the response ends.
        onEnd: closeMcp,
        onError: ({ error }) => {
          console.error("[chat]", error);
          return closeMcp();
        },
        onAbort: closeMcp,
      });

      return createUIMessageStreamResponse({
        stream: toUIMessageStream({
          stream: result.stream,
          tools,
          originalMessages: messages,
        }),
      });
    })
    .get("/tools", async (c) => {
      const mcp = await prismaticTools(deps, c.var.user as User, c.var.tenant);
      const tools = [
        ...describeAcmeTools(),
        ...("tools" in mcp ? describePrismaticTools(mcp.tools) : []),
      ];
      if ("client" in mcp) await mcp.client.close();

      return c.json({
        tools,
        // Why there are no Prismatic tools, if there aren't.
        ...("error" in mcp && { prismaticError: mcp.error }),
      });
    });
}
