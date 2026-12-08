/**
 * Template: hosted marketplace.
 *
 * Prismatic's ready-made integration marketplace, embedded in an iframe with
 * `prismatic.showMarketplace`. It follows Acme's light or dark mode and font;
 * its colors come from the custom theme in your Prismatic organization.
 *
 * Docs: https://prismatic.io/docs/gallery/hosted-marketplace/
 */
import prismatic from "@prismatic-io/embedded";
import { useEffect } from "react";
import { HowThisWorks } from "@/components/how-this-works";
import { Page } from "@/components/page";
import { usePrismaticTheme } from "@/components/theme-toggle";
import { EmbedLoading } from "@/prismatic/embed-loading";
import { usePrismaticAuth } from "@/prismatic/prismatic-auth";
import { PrismaticError } from "@/prismatic/prismatic-error";

/** The element Prismatic renders its iframe into. */
const CONTAINER_ID = "acme-marketplace";

export function HostedMarketplacePage() {
  // `authenticated` turns true once the embedded SDK has a token. See
  // `src/prismatic/prismatic-auth.tsx`.
  const { authenticated, error } = usePrismaticAuth();
  const theme = usePrismaticTheme();

  useEffect(() => {
    if (!authenticated) return;
    prismatic.showMarketplace({ selector: `#${CONTAINER_ID}`, theme });
  }, [authenticated, theme]);

  return (
    <Page
      title="Marketplace"
      description="Browse and activate integrations for your Acme workspace."
      actions={<HowThisWorks id="hosted-marketplace" />}
      fullHeight
    >
      <div className="relative h-full min-h-[32rem] overflow-hidden rounded-xl border bg-card">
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
                  <EmbedLoading label="Loading the marketplace" />
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Page>
  );
}
