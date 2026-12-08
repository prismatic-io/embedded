/**
 * Template: AI agent tools.
 *
 * Acme's assistant can act in the customer's other apps. The backend
 * (`POST /api/chat`) gives the model two kinds of tools: Acme's own, and the
 * agentic flows of the customer's deployed integrations, which Prismatic's
 * MCP flow server exposes for that customer. This page streams the chat with
 * the AI SDK's `useChat`, and lists the tools from `GET /api/chat/tools`.
 *
 * Docs: https://prismatic.io/docs/gallery/ai-agent-tools/
 */
import { useChat } from "@ai-sdk/react";
import { useQuery } from "@tanstack/react-query";
import { DefaultChatTransport } from "ai";
import { HowThisWorks } from "@/components/how-this-works";
import { Page } from "@/components/page";
import { ApiError, api } from "@/lib/api";
import { ChatComposer } from "@/templates/ai-agent-tools/chat-composer";
import { ChatMessages } from "@/templates/ai-agent-tools/chat-messages";
import { SetupInstructions } from "@/templates/ai-agent-tools/setup-instructions";
import { ToolList } from "@/templates/ai-agent-tools/tool-list";

/** The chat stream. The backend signs the customer's Prismatic token itself. */
const transport = new DefaultChatTransport({ api: api.chat.endpoint });

export function AiAgentToolsPage() {
  // The tools the assistant can call for this customer. 503 means the
  // backend has no AI provider key yet.
  const tools = useQuery({
    queryKey: ["chat-tools"],
    queryFn: api.chat.tools,
  });
  const notConfigured =
    tools.error instanceof ApiError && tools.error.status === 503
      ? tools.error
      : null;

  return (
    <Page
      title="Assistant"
      description="Ask about your contacts and issues, or have the assistant act in the apps you've connected."
      actions={<HowThisWorks id="ai-agent-tools" />}
      fullHeight
    >
      {notConfigured ? (
        <SetupInstructions message={notConfigured.message} />
      ) : (
        <div className="flex h-full gap-8">
          <Chat />
          <ToolList
            className="hidden w-72 shrink-0 lg:flex"
            tools={tools.data?.tools ?? []}
            loading={tools.isPending}
            error={tools.error}
          />
        </div>
      )}
    </Page>
  );
}

function Chat() {
  const { messages, sendMessage, status, error, stop, regenerate } = useChat({
    transport,
  });

  return (
    <div className="mx-auto flex h-full min-w-0 max-w-3xl flex-1 flex-col">
      <ChatMessages
        messages={messages}
        status={status}
        error={error}
        onRetry={() => regenerate()}
        onSuggestion={(text) => sendMessage({ text })}
      />
      <ChatComposer
        status={status}
        onSend={(text) => sendMessage({ text })}
        onStop={stop}
      />
    </div>
  );
}
