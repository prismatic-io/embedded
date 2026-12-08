/**
 * Prismatic's MCP flow server presents the agentic flows of the integrations
 * a customer has deployed as MCP tools. The AI assistant connects as the
 * signed-in user, so it only sees that customer's tools.
 * See https://prismatic.io/docs/ai/model-context-protocol/
 */

import { createMCPClient } from "@ai-sdk/mcp";
import type { Tenant, User } from "../auth.ts";
import type { Config } from "../config.ts";
import { signPrismaticToken } from "./token.ts";

/** One tool parameter, in the shape `GET /api/chat/tools` returns. */
export interface ToolParameter {
  name: string;
  type?: string;
  description?: string;
  required: boolean;
}

/** One tool, in the shape `GET /api/chat/tools` returns. */
export interface ToolInfo {
  name: string;
  title?: string;
  description?: string;
  source: "acme" | "prismatic";
  parameters: ToolParameter[];
}

/** The part of a JSON Schema that describes a tool's input. */
export interface JsonSchemaObject {
  properties?: Record<
    string,
    { type?: string | string[]; description?: string }
  >;
  required?: string[];
}

/** Flattens a JSON Schema's top-level properties into `ToolParameter`s. */
export function describeParameters(schema: JsonSchemaObject | undefined) {
  const required = new Set(schema?.required ?? []);
  return Object.entries(schema?.properties ?? {}).map(
    ([name, property]): ToolParameter => ({
      name,
      type: Array.isArray(property.type)
        ? property.type.join(" | ")
        : property.type,
      description: property.description,
      required: required.has(name),
    }),
  );
}

/**
 * Connects to the MCP flow server as `user` and returns its tools. Close the
 * client when you're done with it.
 */
export async function connectPrismaticMcp(
  config: Config,
  user: User,
  tenant: Tenant,
) {
  const client = await createMCPClient({
    transport: {
      type: "http",
      url: config.prismatic.mcpUrl,
      headers: {
        Authorization: `Bearer ${signPrismaticToken(config, user, tenant)}`,
      },
    },
  });

  // Drop the built-in `me` tool, which describes the Prismatic user.
  const { me: _me, ...tools } = await client.tools();
  return { client, tools };
}

export type PrismaticToolSet = Awaited<
  ReturnType<typeof connectPrismaticMcp>
>["tools"];

/** Describes the MCP tools for the frontend's tool list. */
export function describePrismaticTools(tools: PrismaticToolSet): ToolInfo[] {
  return Object.entries(tools).map(([name, tool]) => ({
    name,
    title: tool.title,
    // The MCP client always sets a string description.
    description:
      typeof tool.description === "string" ? tool.description : undefined,
    source: "prismatic",
    // The MCP client wraps the JSON Schema the server sent.
    parameters: describeParameters(
      (tool.inputSchema as { jsonSchema?: JsonSchemaObject }).jsonSchema,
    ),
  }));
}
