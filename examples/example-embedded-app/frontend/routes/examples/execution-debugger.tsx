import { PrismaticProvider } from "@prismatic-io/solis-react";
import { createFileRoute } from "@tanstack/react-router";
import { ExecutionDebugger } from "#/components/execution-debugger";
import { HelperText } from "#/components/helper-text";
import { Page } from "#/components/page";
import { usePrismaticAuth } from "#/hooks/use-prismatic-auth";

export const Route = createFileRoute("/examples/execution-debugger")({
  component: ExecutionDebuggerPage,
});

function ExecutionDebuggerPage() {
  const { authenticated, token, prismaticUrl, error } = usePrismaticAuth();
  return (
    <Page
      title="Execution debugger"
      description="Explore execution history, trace individual operations, and inspect data in your own app."
      actions={<HelperText id="execution-debugger" />}
    >
      {error ? (
        <p role="alert">{error.message}</p>
      ) : !authenticated || !token ? (
        <output>Authenticating with Prismatic…</output>
      ) : (
        <PrismaticProvider prismaticUrl={prismaticUrl} auth={{ token }}>
          <ExecutionDebugger key={token} />
        </PrismaticProvider>
      )}
    </Page>
  );
}
