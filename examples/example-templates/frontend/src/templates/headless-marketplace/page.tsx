/**
 * Template: headless marketplace.
 *
 * Acme renders Prismatic's integration marketplace with its own components,
 * using Solis (`@prismatic-io/solis-react`). Integrations that support headless
 * configuration are set up in Acme's own forms; the rest open Prismatic's
 * configuration wizard in an iframe, with `HostedConfiguration`.
 *
 * Docs: https://prismatic.io/docs/gallery/headless-marketplace/
 */
import {
  HostedConfiguration,
  useConfiguration,
  useInstance,
  useMarketplace,
  useMarketplaceFilterOptions,
  useMarketplaceIntegration,
} from "@prismatic-io/solis-react";
import { Loader2, Search, Store } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { HowThisWorks } from "@/components/how-this-works";
import { Page } from "@/components/page";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { EmbedLoading } from "@/prismatic/embed-loading";
import { HeadlessSession } from "@/prismatic/headless-session";
import {
  currentInstance,
  IntegrationAvatar,
} from "@/prismatic/integration-avatar";
import { PrismaticError } from "@/prismatic/prismatic-error";
import { CategoryFilter } from "@/templates/headless-marketplace/category-filter";
import { HeadlessSetup } from "@/templates/headless-marketplace/headless-setup";
import { IntegrationCard } from "@/templates/headless-marketplace/integration-card";

export function HeadlessMarketplacePage() {
  return (
    <Page
      title="Integrations"
      description="Connect Acme to the other apps your team uses. Some integrations are set up right here; others open a guided setup."
      actions={<HowThisWorks id="headless-marketplace" />}
    >
      <div className="relative min-h-96">
        {/* Starts a Solis session with the signed-in customer's token. */}
        <HeadlessSession>
          <Marketplace />
        </HeadlessSession>
      </div>
    </Page>
  );
}

/** Every integration in the customer's marketplace, with search and categories. */
function Marketplace() {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const query = useDebouncedValue(search, 300);

  // The categories that marketplace integrations use, for the filter.
  const filterOptions = useMarketplaceFilterOptions();
  // The marketplace listing. `includeActiveIntegrations` also lists
  // integrations the customer activated that are no longer in the marketplace.
  const marketplace = useMarketplace({
    includeActiveIntegrations: true,
    ...(query ? { search: query } : {}),
    ...(category ? { category } : {}),
  });
  const [selected, setSelected] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative md:w-72">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search integrations"
            className="pl-8"
            aria-label="Search integrations"
          />
        </div>
        <CategoryFilter
          categories={
            filterOptions.status === "success"
              ? filterOptions.data.categories
              : []
          }
          value={category}
          onChange={setCategory}
        />
      </div>

      <div className="relative min-h-80">
        {marketplace.status === "loading" ? (
          <EmbedLoading label="Loading integrations" />
        ) : marketplace.status === "error" ? (
          <PrismaticError
            title="Couldn't load integrations"
            error={marketplace.error}
            onRetry={() => marketplace.actions.refresh.execute()}
          />
        ) : marketplace.data.items.length === 0 ? (
          <NoIntegrations filtered={Boolean(query || category)} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {marketplace.data.items.map((item) => (
              <IntegrationCard
                key={item.id}
                item={item}
                onOpen={() => setSelected(item.id)}
              />
            ))}
          </div>
        )}
      </div>

      <Dialog
        open={selected !== null}
        onOpenChange={(open) => !open && setSelected(null)}
      >
        <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-4xl">
          {selected ? (
            <IntegrationSetup
              key={selected}
              integrationId={selected}
              onClose={() => setSelected(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * Sets up or manages one integration. Opening an integration the customer
 * hasn't activated creates an instance of it, which stays "Not deployed"
 * until the customer finishes setup.
 */
function IntegrationSetup({
  integrationId,
  onClose,
}: {
  integrationId: string;
  onClose: () => void;
}) {
  const integration = useMarketplaceIntegration(integrationId);
  const [error, setError] = useState("");
  // Until the listing reloads, it may not list the instance created here.
  const [createdId, setCreatedId] = useState<string | null>(null);
  const started = useRef(false);

  const data = integration.status === "success" ? integration.data : null;
  const instanceId = (data && currentInstance(data.instances)?.id) ?? createdId;
  const canCreate =
    !!data && !data.instancesError && data.permissions.createInstance.allowed;

  // The customer chose "Set up", so activate the integration right away.
  const { createInstance } = integration.actions;
  useEffect(() => {
    if (!data || instanceId || !canCreate || started.current) return;
    started.current = true;
    createInstance.execute({ name: data.name }).then((result) => {
      if (result.status === "success") setCreatedId(result.data.id);
      else setError(result.error.message);
    });
  }, [data, instanceId, canCreate, createInstance]);

  if (integration.status === "loading") {
    return <Loader2 className="m-6 animate-spin text-muted-foreground" />;
  }
  if (integration.status === "error") {
    return <p className="text-destructive">{integration.error.message}</p>;
  }
  const { name, overview, description, avatarUrl, permissions } =
    integration.data;

  return (
    <>
      <DialogHeader className="flex-row items-center gap-3 text-left">
        <IntegrationAvatar name={name} avatarUrl={avatarUrl} />
        <div className="flex min-w-0 flex-col gap-1">
          <DialogTitle>{name}</DialogTitle>
          <DialogDescription className="line-clamp-2">
            {overview || description}
          </DialogDescription>
        </div>
      </DialogHeader>
      <div className="min-h-0 flex-1 overflow-y-auto p-1">
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : integration.data.instancesError ? (
          <PrismaticError
            title={`Couldn't load your ${name} setup`}
            error={integration.data.instancesError}
            onRetry={() => integration.actions.refresh.execute()}
          />
        ) : instanceId ? (
          <InstanceSetup instanceId={instanceId} onClose={onClose} />
        ) : !canCreate ? (
          <p className="text-sm text-muted-foreground">
            You can't activate this integration (
            {permissions.createInstance.reason}).
          </p>
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Activating {name}…
          </p>
        )}
      </div>
    </>
  );
}

/**
 * The version being configured decides who renders its configuration: a
 * headless version gets Acme's forms, and any other version gets Prismatic's
 * configuration wizard in an iframe.
 */
function InstanceSetup({
  instanceId,
  onClose,
}: {
  instanceId: string;
  onClose: () => void;
}) {
  const instance = useInstance(instanceId);
  // Saving an update moves the instance to it, after which it offers no
  // update. Remember the version under review so the review can finish.
  const [reviewing, setReviewing] = useState<string | null>(null);
  const update = instance.status === "success" ? instance.data.update : null;
  const reviewVersionId =
    reviewing ??
    (update?.requiresReconfiguration ? update.integrationVersionId : null);
  useEffect(() => {
    if (reviewVersionId && !reviewing) setReviewing(reviewVersionId);
  }, [reviewVersionId, reviewing]);

  // Leave out `integrationVersionId` for the version the instance runs, or
  // pass an update's version to configure it before moving to it.
  const configuration = useConfiguration({
    instanceId,
    integrationVersionId: reviewVersionId ?? undefined,
  });

  if (instance.status === "loading" || configuration.status === "loading") {
    return <Loader2 className="m-6 animate-spin text-muted-foreground" />;
  }
  if (instance.status === "error") {
    return <p className="text-destructive">{instance.error.message}</p>;
  }
  if (configuration.status === "error") {
    return <p className="text-destructive">{configuration.error.message}</p>;
  }

  if (configuration.data.configurationExperience === "hosted") {
    // Prismatic's wizard closes itself when the customer finishes or cancels,
    // and Solis refreshes what it changed, such as the instance's status.
    return (
      <div className="h-[70vh] overflow-hidden rounded-lg border">
        <HostedConfiguration
          instanceId={instanceId}
          className="h-full w-full"
          onClose={onClose}
        />
      </div>
    );
  }

  // Connect accounts, then Acme's form, then save and deploy. See
  // `headless-setup.tsx`.
  return (
    <HeadlessSetup
      instance={instance}
      configuration={configuration}
      reviewing={reviewVersionId !== null}
      onReviewed={() => setReviewing(null)}
      onRemoved={onClose}
    />
  );
}

function NoIntegrations({ filtered }: { filtered: boolean }) {
  return (
    <Empty className="border border-dashed">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Store />
        </EmptyMedia>
        <EmptyTitle>
          {filtered ? "No integrations match" : "No integrations yet"}
        </EmptyTitle>
        <EmptyDescription>
          {filtered ? (
            "Try another search or category."
          ) : (
            <>
              Add integrations to your marketplace in Prismatic, or import the
              ones in this app's <code>integrations/</code> folder.
            </>
          )}
        </EmptyDescription>
      </EmptyHeader>
      {filtered ? null : (
        <Button variant="outline" size="sm" asChild>
          <a
            href="https://prismatic.io/docs/embed/marketplace/"
            target="_blank"
            rel="noreferrer"
          >
            About the marketplace
          </a>
        </Button>
      )}
    </Empty>
  );
}
