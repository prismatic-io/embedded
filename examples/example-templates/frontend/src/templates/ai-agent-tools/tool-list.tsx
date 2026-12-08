import { ChevronRight, CircleAlert, PlugZap, Wrench } from "lucide-react";
import { Link } from "react-router";
import { brand } from "@/brand";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { ChatTool } from "@/lib/api";
import { cn } from "@/lib/utils";

function ToolEntry({ tool }: { tool: ChatTool }) {
  return (
    <details className="group/tool rounded-lg bg-card ring-1 ring-border">
      <summary className="flex cursor-pointer list-none items-start gap-2 px-3 py-2">
        <ChevronRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform group-open/tool:rotate-90" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium">
            {tool.title || tool.name}
          </span>
          {tool.title ? (
            <span className="block truncate font-mono text-[0.7rem] text-muted-foreground">
              {tool.name}
            </span>
          ) : null}
        </span>
      </summary>
      <div className="space-y-2 border-t px-3 pt-2 pb-3">
        {tool.description ? (
          <p className="text-xs leading-relaxed text-muted-foreground">
            {tool.description}
          </p>
        ) : null}
        {tool.parameters.length > 0 ? (
          <dl className="space-y-1.5">
            {tool.parameters.map((parameter) => (
              <div key={parameter.name}>
                <dt className="flex items-baseline gap-1.5 font-mono text-[0.7rem]">
                  {parameter.name}
                  {parameter.type ? (
                    <span className="text-muted-foreground">
                      {parameter.type}
                    </span>
                  ) : null}
                  {parameter.required ? (
                    <span className="text-[0.65rem] text-muted-foreground uppercase">
                      required
                    </span>
                  ) : null}
                </dt>
                {parameter.description ? (
                  <dd className="text-[0.7rem] leading-relaxed text-muted-foreground">
                    {parameter.description}
                  </dd>
                ) : null}
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-[0.7rem] text-muted-foreground">
            This tool takes no parameters.
          </p>
        )}
      </div>
    </details>
  );
}

function ToolGroup({
  title,
  description,
  tools,
}: {
  title: string;
  description: string;
  tools: ChatTool[];
}) {
  return (
    <section className="space-y-2">
      <div>
        <h3 className="flex items-baseline gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {title}
          <span className="font-normal tabular-nums">{tools.length}</span>
        </h3>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {tools.map((tool) => (
        <ToolEntry key={tool.name} tool={tool} />
      ))}
    </section>
  );
}

/** Asks the customer to connect an app, so the assistant can act in it. */
export function ConnectAnAppPrompt() {
  return (
    <div className="rounded-lg border border-dashed p-3 text-xs">
      <div className="flex items-center gap-2 font-medium">
        <PlugZap className="size-3.5 text-primary" />
        Connect an app
      </div>
      <p className="mt-1 text-muted-foreground">
        The assistant can only use {brand.name}'s own tools right now. Connect
        Chatter or Pipeline CRM, and their actions show up here.
      </p>
      <Button size="sm" variant="outline" className="mt-2 w-full" asChild>
        <Link to="/settings/integrations">Connect apps</Link>
      </Button>
    </div>
  );
}

/**
 * The tools the assistant can call, grouped by where they come from: Acme's
 * own tools, and the agentic flows of the customer's deployed integrations,
 * from Prismatic's MCP flow server.
 */
export function ToolList({
  tools,
  loading,
  error,
  className,
}: {
  tools: ChatTool[];
  loading: boolean;
  error: Error | null;
  className?: string;
}) {
  const acme = tools.filter((tool) => tool.source === "acme");
  const prismatic = tools.filter((tool) => tool.source === "prismatic");

  return (
    <aside className={cn("flex min-h-0 flex-col", className)}>
      <h2 className="flex shrink-0 items-center gap-2 pb-3 text-sm font-semibold">
        <Wrench className="size-4 text-muted-foreground" /> Tools
      </h2>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pb-4">
        {error ? (
          <div className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0 break-words">{error.message}</span>
          </div>
        ) : loading ? (
          [0, 1, 2, 3].map((placeholder) => (
            <Skeleton key={placeholder} className="h-9 w-full rounded-lg" />
          ))
        ) : (
          <>
            <ToolGroup
              title="Connected apps"
              description="Agentic flows in your deployed integrations, through Prismatic."
              tools={prismatic}
            />
            {prismatic.length === 0 ? <ConnectAnAppPrompt /> : null}
            <ToolGroup
              title={brand.name}
              description={`${brand.name}'s own data.`}
              tools={acme}
            />
          </>
        )}
      </div>
    </aside>
  );
}
