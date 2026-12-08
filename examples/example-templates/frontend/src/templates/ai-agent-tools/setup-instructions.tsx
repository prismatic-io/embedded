import { Sparkles } from "lucide-react";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";

/** Shown instead of the chat when the backend has no AI provider key. */
export function SetupInstructions({ message }: { message: string }) {
  return (
    <Empty className="border border-dashed">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Sparkles />
        </EmptyMedia>
        <EmptyTitle>Set up the assistant</EmptyTitle>
        <EmptyDescription>{message}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="max-w-lg text-left">
        <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
          <li>
            Add an AI provider key to the <code>.env</code> file at the root of
            the example:
            <pre className="mt-2 overflow-x-auto rounded-md bg-muted p-3 text-xs text-foreground">
              {"ANTHROPIC_API_KEY=sk-ant-...\n# or\nOPENAI_API_KEY=sk-..."}
            </pre>
          </li>
          <li>Restart the backend, then reload this page.</li>
          <li>
            Deploy an integration with agentic flows, such as Chatter Issue
            Alerts, so the assistant has tools beyond Acme's own.
          </li>
        </ol>
      </EmptyContent>
    </Empty>
  );
}
