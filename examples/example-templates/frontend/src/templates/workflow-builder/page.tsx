/**
 * Template: workflow builder.
 *
 * Prismatic's embedded workflow builder, where customers build their own
 * automations. The Acme triggers and actions in it come from the Acme custom
 * connector (`connectors/acme/`): add an Acme trigger to a workflow and enable it,
 * and the connector subscribes to Acme's webhooks for that customer.
 *
 * Docs: https://prismatic.io/docs/gallery/workflow-builder/
 */
import prismatic from "@prismatic-io/embedded";
import { useEffect } from "react";
import { HowThisWorks } from "@/components/how-this-works";
import { Page } from "@/components/page";
import { usePrismaticTheme } from "@/components/theme-toggle";
import { EmbedLoading } from "@/prismatic/embed-loading";
import { usePrismaticAuth } from "@/prismatic/prismatic-auth";
import { PrismaticError } from "@/prismatic/prismatic-error";
import { AcmeConnectorNote } from "@/templates/workflow-builder/acme-connector-note";

/** The element Prismatic renders its iframe into. */
const CONTAINER_ID = "acme-workflows";

export function WorkflowBuilderPage() {
  // `authenticated` turns true once the embedded SDK has a token. See
  // `src/prismatic/prismatic-auth.tsx`.
  const { authenticated, error } = usePrismaticAuth();
  // Follow Acme's light or dark mode.
  const theme = usePrismaticTheme();

  useEffect(() => {
    if (!authenticated) return;
    // Renders the customer's workflows, and the builder, in the container.
    prismatic.showWorkflows({ selector: `#${CONTAINER_ID}`, theme });
  }, [authenticated, theme]);

  return (
    <Page
      title="Automations"
      description="Build your own workflows that react to changes in Acme and act in your other apps."
      actions={<HowThisWorks id="workflow-builder" />}
      fullHeight
      className="max-w-none"
    >
      <div className="flex h-full flex-col gap-4 xl:flex-row">
        <div className="relative min-h-[32rem] flex-1 overflow-hidden rounded-xl border bg-card">
          {error ? (
            <div className="p-6">
              <PrismaticError error={error} />
            </div>
          ) : (
            <>
              <div id={CONTAINER_ID} className="h-full" />
              {authenticated ? null : (
                <div className="absolute inset-0 p-6">
                  <div className="relative h-full">
                    <EmbedLoading label="Loading the workflow builder" />
                  </div>
                </div>
              )}
            </>
          )}
        </div>
        <AcmeConnectorNote className="shrink-0 xl:w-72" />
      </div>
    </Page>
  );
}
