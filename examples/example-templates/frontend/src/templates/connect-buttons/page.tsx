/**
 * Template: connect buttons.
 *
 * A settings page with one row per app and a one-click Connect button. Each
 * app is a headless integration with one customer-activated OAuth connection.
 * Connect creates an instance, authorizes the customer's account, runs the
 * integration's `init` for suggested settings, asks inline for anything `init`
 * couldn't decide (such as Chatter's channel), then saves and deploys.
 *
 * Docs: https://prismatic.io/docs/gallery/connect-toggles/
 */
import {
  type ConfigurationConnectionRequirement,
  type ConfigurationConnectionSelection,
  type MarketplaceIntegration,
  type MarketplaceIntegrationActions,
  useConfiguration,
  useConnections,
  useInstance,
  useMarketplace,
  usePrismatic,
} from "@prismatic-io/solis-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { HowThisWorks } from "@/components/how-this-works";
import { Page } from "@/components/page";
import {
  ConfigurationEditor,
  type InitProposal,
  readProposal,
  unpopulatedFields,
} from "@/prismatic/configuration-editor";
import { findConfigurationForm } from "@/prismatic/configuration-forms";
import { ConnectionPicker } from "@/prismatic/connection-picker";
import {
  type ConsentWindow,
  openConsentWindow,
  preopenedConsentHost,
} from "@/prismatic/consent-window";
import { HeadlessSession } from "@/prismatic/headless-session";
import { currentInstance } from "@/prismatic/integration-avatar";
import { PrismaticError } from "@/prismatic/prismatic-error";
import { type ConnectedAppRef, INTEGRATIONS } from "@/templates/catalog";
import {
  AppRow,
  AppRowActions,
  AppRowSkeleton,
  InlinePanel,
  type Stage,
  UnavailableRow,
} from "@/templates/connect-buttons/app-row";

/** The apps this page offers, by integration name. See `catalog.ts`. */
const APPS: ConnectedAppRef[] = [
  INTEGRATIONS.chatterIssueAlerts,
  INTEGRATIONS.pipelineCrmContacts,
];

export function ConnectButtonsPage() {
  return (
    <Page
      title="Connected apps"
      description="Connect the apps your team uses, so Acme can send alerts and keep records in sync."
      actions={<HowThisWorks id="connect-buttons" />}
    >
      <div className="relative min-h-60 max-w-3xl">
        {/* `preopenedConsentHost` lets one click open the OAuth consent window
            before the instance it authorizes exists. See consent-window.ts. */}
        <HeadlessSession host={preopenedConsentHost}>
          <AppList />
        </HeadlessSession>
      </div>
    </Page>
  );
}

/** One row per app, matched to the marketplace integration of that name. */
function AppList() {
  const marketplace = useMarketplace({ includeActiveIntegrations: true });
  // Whether the customer has authorized any account already, which a new
  // instance might reuse instead of authorizing again.
  const connections = useConnections({ status: "ACTIVE" });
  const hasConnections =
    connections.status === "success" && connections.data.items.length > 0;
  // One connection at a time: there's one consent window to hand out.
  const [connecting, setConnecting] = useState<string | null>(null);

  if (marketplace.status === "error") {
    return (
      <PrismaticError
        title="Couldn't load your apps"
        error={marketplace.error}
        onRetry={() => marketplace.actions.refresh.execute()}
      />
    );
  }

  return (
    <div className="divide-y overflow-hidden rounded-xl border bg-card">
      {APPS.map((app) => {
        if (marketplace.status === "loading") {
          return <AppRowSkeleton key={app.name} />;
        }
        const item = marketplace.data.items.find(
          (entry) => entry.status === "success" && entry.data.name === app.name,
        );
        if (!item || item.status !== "success") {
          return <UnavailableRow key={app.name} app={app} />;
        }
        return (
          <ConnectRow
            key={item.id}
            app={app}
            integration={item.data}
            createInstance={item.actions.createInstance}
            hasConnections={hasConnections}
            locked={connecting !== null && connecting !== item.id}
            setConnecting={setConnecting}
          />
        );
      })}
    </div>
  );
}

/** A click that's waiting for the instance's connection requirements to load. */
interface Attempt {
  /** `null` when the click skipped the window to offer existing accounts. */
  consent: ConsentWindow | null;
  controller: AbortController;
}

/** What shows below the row: a choice of account, or settings. */
type Panel =
  | { kind: "choose" }
  | { kind: "finish"; proposal?: InitProposal }
  | { kind: "settings" }
  | null;

/** Whether the customer has an active account this requirement can reuse. */
const hasReusable = ({ options }: ConfigurationConnectionRequirement) =>
  options.some(
    (option) => option.status === "success" && option.data.status === "ACTIVE",
  );

const POPUP_BLOCKED =
  "Your browser blocked the sign-in window. Allow pop-ups for this site, then try again.";

/**
 * One app, and the Connect button that sets it up:
 *
 * 1. Create an instance, if the customer has none.
 * 2. Authorize the customer's account with `createConnection`, which opens the
 *    OAuth consent screen. If they already have an active account for it,
 *    such as from an instance they removed, ask whether to reuse it.
 * 3. Run `init` for the integration's suggested configuration.
 * 4. If that fills every required field in the integration's schema, save it,
 *    linking the account, and deploy. Otherwise, ask for the rest inline.
 */
function ConnectRow({
  app,
  integration,
  createInstance,
  hasConnections,
  locked,
  setConnecting,
}: {
  app: ConnectedAppRef;
  integration: MarketplaceIntegration;
  createInstance: MarketplaceIntegrationActions["createInstance"];
  hasConnections: boolean;
  locked: boolean;
  setConnecting: React.Dispatch<React.SetStateAction<string | null>>;
}) {
  const { id, name, permissions } = integration;
  const session = usePrismatic();
  const [createdId, setCreatedId] = useState<string | null>(null);
  // Until the listing reloads, it may not list an instance this row created.
  const instanceId = currentInstance(integration.instances)?.id ?? createdId;
  // Both hooks wait while `instanceId` is null.
  const instance = useInstance(instanceId);
  const configuration = useConfiguration({ instanceId });

  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  /** Accounts chosen in a setup the customer hasn't finished. */
  const [selections, setSelections] = useState<
    ConfigurationConnectionSelection[] | null
  >(null);
  const [panel, setPanel] = useState<Panel>(null);

  // The steps run across several renders, so they read the latest resources.
  const latest = useRef({ instance, configuration });
  latest.current = { instance, configuration };
  const cancel = useRef<AbortController | null>(null);

  const busy = stage !== "idle";
  useEffect(() => {
    setConnecting((current) => (busy ? id : current === id ? null : current));
  }, [busy, id, setConnecting]);

  const requirements =
    configuration.status === "success" &&
    configuration.data.connections.status === "success"
      ? configuration.data.connections.data
      : null;

  const fail = (message: string) => {
    setStage("idle");
    setError(message);
  };

  const done = () => {
    setStage("idle");
    setSelections(null);
    setPanel(null);
    toast.success(`${name} is connected.`);
  };

  /** Steps 3 and 4. */
  const configureAndDeploy = async (
    chosen: ConfigurationConnectionSelection[],
  ) => {
    setSelections(chosen);
    setStage("initializing");
    const current = latest.current.configuration;
    if (current.status !== "success") return fail("Configuration not loaded.");

    // `init` suggests settings and saves nothing. Pass it the accounts it needs.
    const initKeys = requirements?.init.map(({ key }) => key) ?? [];
    const initialized = await current.actions.init.execute({
      connections: chosen.filter(({ key }) => initKeys.includes(key)),
    });
    if (initialized.status === "error") return fail(initialized.error.message);
    const proposal = readProposal(initialized.data);

    // Required fields `init` couldn't fill, such as Chatter's channel, mean the
    // integration needs more than a connection. Ask for them inline.
    if (unpopulatedFields(current.data.schema, proposal.configuration).length) {
      setStage("idle");
      setPanel({ kind: "finish", proposal });
      return;
    }

    // Save the settings, linking the account, then deploy the instance.
    setStage("saving");
    const canLink =
      session.status === "success" &&
      session.data.hasFeature("configuration.connections");
    const saved = await latest.current.configuration.actions.save.execute({
      value: proposal.configuration,
      ...(canLink && chosen.length ? { connections: chosen } : {}),
    });
    if (saved.status === "error") return fail(saved.error.message);

    setStage("deploying");
    const deployed = await latest.current.instance.actions.deploy.execute();
    if (deployed.status === "error") return fail(deployed.error.message);
    done();
  };

  /** Step 2, once the instance's connection requirements have loaded. */
  const authorize = async ({ consent, controller }: Attempt) => {
    if (!requirements) return;
    if (!requirements.instance) {
      consent?.close();
      return fail(
        "This Prismatic stack can't link connections to an instance from Solis yet.",
      );
    }
    if (requirements.instance.length === 0) {
      consent?.close();
      return configureAndDeploy([]);
    }
    if (requirements.instance.length > 1) {
      consent?.close();
      return fail(
        "This integration needs more than one connection, so it can't be set up in one click.",
      );
    }
    const [requirement] = requirements.instance;
    // Offer the customer's existing accounts rather than making another.
    // Without a window, ask either way: only a click can open one now.
    if (!consent || hasReusable(requirement)) {
      consent?.close();
      cancel.current = null;
      setStage("idle");
      setPanel({ kind: "choose" });
      return;
    }

    // Send the consent screen to the window the click opened, and wait for
    // the customer to authorize.
    setStage("authorizing");
    consent.use();
    const created = await requirement.actions.createConnection.execute({
      signal: controller.signal,
    });
    consent.close();
    cancel.current = null;
    if (created.status === "error") {
      if (created.error.code === "PRISMATIC_CONNECT_ABORTED") {
        setStage("idle");
        return;
      }
      return fail(created.error.message);
    }
    await configureAndDeploy([{ key: requirement.key, id: created.data.id }]);
  };

  // A click on Connect opens the consent window, then waits here for the
  // requirements of the instance it may have just created.
  const running = useRef(false);
  const loadError =
    configuration.status === "error"
      ? configuration.error.message
      : configuration.status === "success" &&
          configuration.data.connections.status === "error"
        ? configuration.data.connections.error.message
        : null;
  useEffect(() => {
    if (!attempt || running.current) return;
    if (loadError) {
      setAttempt(null);
      attempt.consent?.close();
      fail(loadError);
      return;
    }
    if (!requirements) return;
    running.current = true;
    setAttempt(null);
    authorize(attempt).finally(() => {
      running.current = false;
    });
  });

  /** Step 1, and everything after it. Runs inside the click. */
  const connect = async () => {
    setError("");
    if (selections) {
      // The customer authorized already, then closed the settings.
      setPanel({ kind: "finish" });
      return;
    }
    const [requirement] = requirements?.instance ?? [];
    if (requirements?.instance?.length === 1 && hasReusable(requirement)) {
      // The customer can reuse an account, so there's no window to open yet.
      setPanel({ kind: "choose" });
      return;
    }
    // Open the consent window now, synchronously, while the browser still
    // counts this as the click. It waits blank until the consent URL arrives.
    // A new instance's requirements aren't known yet, so if the customer has
    // accounts it might reuse, skip the window and ask once they load.
    let consent: ConsentWindow | null = null;
    if (instanceId || !hasConnections) {
      consent = openConsentWindow();
      if (!consent) return fail(POPUP_BLOCKED);
    }
    const controller = new AbortController();
    cancel.current = controller;
    if (!instanceId) {
      setStage("creating");
      const created = await createInstance.execute({ name });
      if (created.status === "error") {
        consent?.close();
        return fail(created.error.message);
      }
      if (controller.signal.aborted) {
        consent?.close();
        setStage("idle");
        return;
      }
      setCreatedId(created.data.id);
    }
    setAttempt({ consent, controller });
  };

  /** Removing the instance stops the integration and deletes its settings. */
  const disconnect = async () => {
    setError("");
    const removed = await instance.actions.remove.execute();
    if (removed.status === "error") return setError(removed.error.message);
    setCreatedId(null);
    setSelections(null);
    setPanel(null);
    toast.success(`${name} is disconnected.`);
  };

  const lifecycle =
    instance.status === "success" ? instance.data.lifecycle : null;
  const hasSettings =
    configuration.status === "success" &&
    findConfigurationForm(configuration.data) !== null;

  return (
    <AppRow
      app={app}
      integration={integration}
      stage={stage}
      lifecycle={lifecycle}
      authorized={selections !== null}
      error={error}
      actions={
        <AppRowActions
          name={name}
          app={app}
          stage={stage}
          lifecycle={lifecycle}
          finishing={selections !== null}
          hasSettings={hasSettings}
          settingsOpen={panel?.kind === "settings"}
          connectDisabled={
            locked ||
            (!instanceId && !permissions.createInstance.allowed) ||
            // An existing instance's requirements must be loaded, so the
            // click can go straight to the consent window.
            (!!instanceId && !requirements && !selections)
          }
          onConnect={connect}
          onCancel={() => cancel.current?.abort()}
          onSettings={() =>
            setPanel((current) =>
              current?.kind === "settings" ? null : { kind: "settings" },
            )
          }
          onResume={() => instance.actions.resume.execute()}
          onDisconnect={disconnect}
        />
      }
    >
      {panel?.kind === "choose" ? (
        <InlinePanel
          title={`Connect ${name}`}
          description="Use an account you've connected already, or connect a new one."
          onClose={() => setPanel(null)}
        >
          <ConnectionPicker
            configuration={configuration}
            onContinue={(chosen) => {
              setPanel(null);
              configureAndDeploy(chosen);
            }}
          />
        </InlinePanel>
      ) : panel && configuration.status === "success" ? (
        <InlinePanel
          title={
            panel.kind === "settings" ? `${name} settings` : "One more step"
          }
          description={
            panel.kind === "settings"
              ? "Saving deploys your changes."
              : `${name} is authorized. Choose the rest of its settings to finish connecting.`
          }
          onClose={() => setPanel(null)}
        >
          {/* Acme's form for this integration, then save and deploy. */}
          <ConfigurationEditor
            configuration={configuration}
            {...(panel.kind === "finish"
              ? {
                  proposal: panel.proposal,
                  connections: selections ?? undefined,
                }
              : {})}
            submitLabel={panel.kind === "finish" ? "Connect" : "Save"}
            onDeployed={
              panel.kind === "settings"
                ? () => {
                    setPanel(null);
                    toast.success(`${name} settings saved.`);
                  }
                : done
            }
            onCancel={() => setPanel(null)}
          />
        </InlinePanel>
      ) : null}
    </AppRow>
  );
}
