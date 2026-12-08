/**
 * Template: custom setup screens.
 *
 * Acme configures the Contact Import integration with a screen it designed
 * itself: a record type picker, a field mapper, and a live preview. Prismatic
 * supplies the data (the configuration's JSON Schema and the integration's
 * server functions); Acme decides how it looks.
 *
 * Docs: https://prismatic.io/docs/gallery/custom-setup/
 */
import {
  type ConfigurationResource,
  type InstanceResource,
  useConfiguration,
  useInstance,
  useMarketplace,
} from "@prismatic-io/solis-react";
import { FileInput, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { HowThisWorks } from "@/components/how-this-works";
import { Page } from "@/components/page";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  type InitProposal,
  readProposal,
} from "@/prismatic/configuration-editor";
import { EmbedLoading } from "@/prismatic/embed-loading";
import { HeadlessSession } from "@/prismatic/headless-session";
import { currentInstance } from "@/prismatic/integration-avatar";
import { PrismaticError } from "@/prismatic/prismatic-error";
import { INTEGRATIONS } from "@/templates/catalog";
import {
  type ContactImportConfiguration,
  ContactImportForm,
} from "@/templates/custom-setup/contact-import-form";
import { ImportStatus } from "@/templates/custom-setup/import-status";

const CONTACT_IMPORT = INTEGRATIONS.contactImport.name;

export function CustomSetupPage() {
  return (
    <Page
      title="Import contacts"
      description="Bring your contacts over from Legacy CRM. Choose where you keep them, match their fields to Acme's, and check a sample before you import."
      actions={<HowThisWorks id="custom-setup" />}
    >
      <div className="relative min-h-96">
        <HeadlessSession>
          <ContactImportSetup />
        </HeadlessSession>
      </div>
    </Page>
  );
}

/** Finds the Contact Import integration, and the customer's instance of it. */
function ContactImportSetup() {
  const marketplace = useMarketplace({ includeActiveIntegrations: true });
  // Until the listing reloads, it may not list the instance created here.
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [error, setError] = useState("");

  if (marketplace.status === "loading") {
    return <EmbedLoading label="Loading Contact Import" />;
  }
  if (marketplace.status === "error") {
    return (
      <PrismaticError
        error={marketplace.error}
        onRetry={() => marketplace.actions.refresh.execute()}
      />
    );
  }
  const item = marketplace.data.items.find(
    (entry) => entry.status === "success" && entry.data.name === CONTACT_IMPORT,
  );
  if (!item || item.status !== "success") {
    return <NotInMarketplace />;
  }

  const integration = item.data;
  const instanceId = currentInstance(integration.instances)?.id ?? createdId;
  if (instanceId) return <InstanceSetup instanceId={instanceId} />;

  // Activating the integration creates an instance, which stays "Not
  // deployed" until the customer saves a configuration.
  const { createInstance } = item.actions;
  const start = async () => {
    setError("");
    const created = await createInstance.execute({ name: integration.name });
    if (created.status === "error") setError(created.error.message);
    else setCreatedId(created.data.id);
  };

  return (
    <Empty className="border border-dashed">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FileInput />
        </EmptyMedia>
        <EmptyTitle>Import from Legacy CRM</EmptyTitle>
        <EmptyDescription>
          Pick the records to import and map their fields. Nothing is imported
          until you save.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          onClick={start}
          disabled={
            !integration.permissions.createInstance.allowed ||
            createInstance.status === "loading"
          }
        >
          {createInstance.status === "loading" ? (
            <Loader2 className="animate-spin" data-icon="inline-start" />
          ) : null}
          Set up contact import
        </Button>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
      </EmptyContent>
    </Empty>
  );
}

/** Loads the instance and its configuration, then runs `init`. */
function InstanceSetup({ instanceId }: { instanceId: string }) {
  const instance = useInstance(instanceId);
  const configuration = useConfiguration({ instanceId });
  const [proposal, setProposal] = useState<InitProposal | null>(null);
  const [error, setError] = useState("");

  // `init` suggests a configuration: the saved one, or a record type and a
  // mapping guessed from field names. It saves nothing, so it's safe to run
  // whenever the screen opens.
  const ready = configuration.status === "success";
  // biome-ignore lint/correctness/useExhaustiveDependencies: run once per configuration load, not on every resource update
  useEffect(() => {
    if (!ready || configuration.status !== "success") return;
    let current = true;
    configuration.actions.init.execute({}).then((result) => {
      if (!current) return;
      if (result.status === "error") return setError(result.error.message);
      try {
        setProposal(readProposal(result.data));
      } catch (thrown) {
        setError((thrown as Error).message);
      }
    });
    return () => {
      current = false;
    };
  }, [ready]);

  if (instance.status === "error") {
    return <PrismaticError error={instance.error} />;
  }
  if (configuration.status === "error") {
    return <PrismaticError error={configuration.error} />;
  }
  if (error)
    return (
      <PrismaticError
        title="Couldn't load settings"
        error={{ message: error }}
      />
    );
  if (!proposal || instance.status !== "success" || !ready) {
    return <EmbedLoading label="Preparing your import settings" />;
  }

  return (
    <SetupScreen
      instance={instance}
      configuration={configuration}
      initialValues={proposal.configuration as ContactImportConfiguration}
    />
  );
}

/**
 * Acme's setup screen, then save and deploy. Deploying runs the integration's
 * import flow, which creates the contacts through Acme's API.
 */
function SetupScreen({
  instance,
  configuration,
  initialValues,
}: {
  instance: InstanceResource;
  configuration: ConfigurationResource;
  initialValues: ContactImportConfiguration;
}) {
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<
    { path: string | null; message: string }[]
  >([]);
  const [deployedAt, setDeployedAt] = useState<number | null>(null);

  const saveAndImport = async (value: ContactImportConfiguration) => {
    if (configuration.status !== "success") return;
    setBusy(true);
    setFieldErrors([]);

    // Prismatic validates the value against the integration's schema.
    // Invalid fields come back on the error, by JSON path.
    const saved = await configuration.actions.save.execute({ value });
    if (saved.status === "error") {
      setBusy(false);
      setFieldErrors([...(saved.error.fields ?? [])]);
      toast.error(saved.error.message);
      return;
    }

    // Saving stores values. Deploying makes the instance run with them.
    const deployed = await instance.actions.deploy.execute();
    setBusy(false);
    if (deployed.status === "error") {
      toast.error(deployed.error.message);
      return;
    }
    setDeployedAt(Date.now());
    toast.success("Import started. New contacts appear in a few seconds.");
  };

  return (
    <div className="flex flex-col gap-6">
      <ImportStatus instance={instance} deployedAt={deployedAt} />
      <div className="rounded-xl border bg-card p-5 sm:p-6">
        <ContactImportForm
          configuration={configuration}
          initialValues={initialValues}
          busy={busy}
          submitLabel="Save and import"
          fieldErrors={fieldErrors}
          layout="single-page"
          onSubmit={saveAndImport}
        />
      </div>
    </div>
  );
}

function NotInMarketplace() {
  return (
    <Empty className="border border-dashed">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FileInput />
        </EmptyMedia>
        <EmptyTitle>Contact Import isn't available</EmptyTitle>
        <EmptyDescription>
          Import <code>{INTEGRATIONS.contactImport.folder}</code> into Prismatic
          and add it to the marketplace to try this screen.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
