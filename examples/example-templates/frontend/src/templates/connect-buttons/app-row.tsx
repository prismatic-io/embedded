import type {
  InstanceLifecycle,
  MarketplaceIntegration,
} from "@prismatic-io/solis-react";
import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  ExternalLink,
  Loader2,
  Settings2,
  X,
} from "lucide-react";
import { ConfirmButton } from "@/components/confirm-button";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { LIFECYCLE_LABELS } from "@/prismatic/integration-avatar";
import type { ConnectedAppRef } from "@/templates/catalog";

/** The app's own icon and color. */
function AppIcon({ app }: { app: ConnectedAppRef }) {
  return (
    <div
      aria-hidden
      className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-lg shadow-sm",
        app.app.className,
      )}
    >
      <app.app.icon className="size-5" />
    </div>
  );
}

/** Where a Connect click is. */
export type Stage =
  | "idle"
  | "creating"
  | "authorizing"
  | "initializing"
  | "saving"
  | "deploying";

const STAGE_LABELS: Record<Exclude<Stage, "idle">, string> = {
  creating: "Getting ready…",
  authorizing: "Waiting for you to authorize…",
  initializing: "Loading settings…",
  saving: "Saving settings…",
  deploying: "Turning it on…",
};

/** Whether an instance in this lifecycle counts as connected. */
export const isConnected = (lifecycle: InstanceLifecycle | null) =>
  lifecycle !== null && lifecycle !== "notDeployed";

/** One app's row: icon, name, description, status, and its buttons. */
export function AppRow({
  app,
  integration,
  stage,
  lifecycle,
  authorized,
  error,
  actions,
  children,
}: {
  app: ConnectedAppRef;
  integration: MarketplaceIntegration;
  stage: Stage;
  lifecycle: InstanceLifecycle | null;
  /** The account is authorized, but setup isn't finished. */
  authorized: boolean;
  error: string;
  actions: React.ReactNode;
  /** An inline panel below the row, such as the rest of the settings. */
  children?: React.ReactNode;
}) {
  const { name, description } = integration;
  const busy = stage !== "idle";
  const connected = isConnected(lifecycle);
  const status = busy
    ? STAGE_LABELS[stage]
    : lifecycle === "active"
      ? "Connected"
      : lifecycle && connected
        ? LIFECYCLE_LABELS[lifecycle].label
        : authorized
          ? "Authorized · finish setup to connect"
          : "Not connected";

  return (
    <article className="bg-card">
      <div className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-x-4 gap-y-3 px-5 py-5 sm:grid-cols-[2.5rem_minmax(0,1fr)_auto]">
        <AppIcon app={app} />
        <div className="min-w-0">
          <h3 className="font-semibold">{name}</h3>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {description || "No description provided."}
          </p>
          <p
            aria-live="polite"
            className={cn(
              "mt-2.5 flex items-center gap-1.5 text-xs",
              lifecycle === "active"
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-muted-foreground",
            )}
          >
            {busy ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : connected ? (
              <CircleCheck className="size-3.5" />
            ) : (
              <CircleDashed className="size-3.5" />
            )}
            {status}
          </p>
          {error ? (
            <p
              role="alert"
              className="mt-2 flex items-start gap-1.5 text-xs text-destructive"
            >
              <CircleAlert className="mt-px size-3.5 shrink-0" />
              {error}
            </p>
          ) : null}
        </div>
        <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1 sm:self-center">
          {actions}
        </div>
      </div>
      {children}
    </article>
  );
}

/** The buttons at the end of a row, for its current state. */
export function AppRowActions({
  name,
  app,
  stage,
  lifecycle,
  finishing,
  hasSettings,
  settingsOpen,
  connectDisabled,
  onConnect,
  onCancel,
  onSettings,
  onResume,
  onDisconnect,
}: {
  name: string;
  app: ConnectedAppRef;
  stage: Stage;
  lifecycle: InstanceLifecycle | null;
  finishing: boolean;
  hasSettings: boolean;
  settingsOpen: boolean;
  connectDisabled: boolean;
  onConnect: () => void;
  onCancel: () => void;
  onSettings: () => void;
  onResume: () => void;
  onDisconnect: () => Promise<void>;
}) {
  if (stage !== "idle") {
    return (
      <Button
        variant="outline"
        disabled={stage !== "creating" && stage !== "authorizing"}
        onClick={onCancel}
      >
        Cancel
      </Button>
    );
  }
  if (!isConnected(lifecycle)) {
    return (
      <Button
        className="min-w-28"
        disabled={connectDisabled}
        onClick={onConnect}
      >
        {finishing ? "Finish setup" : "Connect"}
      </Button>
    );
  }
  return (
    <>
      {/* The pretend app, to show the integration's result there. */}
      <Button variant="ghost" asChild>
        <a href={app.app.url} target="_blank" rel="noreferrer">
          Open {app.app.name} <ExternalLink data-icon="inline-end" />
        </a>
      </Button>
      {hasSettings ? (
        <Button
          variant="outline"
          aria-expanded={settingsOpen}
          onClick={onSettings}
        >
          <Settings2 data-icon="inline-start" /> Settings
        </Button>
      ) : null}
      {lifecycle === "paused" ? (
        <Button variant="outline" onClick={onResume}>
          Resume
        </Button>
      ) : null}
      <ConfirmButton
        title={`Disconnect ${name}?`}
        description="Acme stops using this app and removes its settings. You can connect it again at any time."
        confirmLabel="Disconnect"
        size="default"
        onConfirm={onDisconnect}
      >
        Disconnect
      </ConfirmButton>
    </>
  );
}

/** A panel that opens below a row, for the account choice or settings. */
export function InlinePanel({
  title,
  description,
  onClose,
  children,
}: {
  title: string;
  description: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="animate-in fade-in slide-in-from-top-1 border-t bg-muted/40 px-5 py-5 sm:pl-[4.75rem]">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-medium">{title}</h4>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onClose}>
          <X />
          <span className="sr-only">Close</span>
        </Button>
      </div>
      {children}
    </section>
  );
}

export function AppRowSkeleton() {
  return (
    <div className="flex items-center gap-4 px-5 py-5">
      <Skeleton className="size-10 rounded-lg" />
      <div className="flex flex-1 flex-col gap-2">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-3 w-2/3" />
      </div>
      <Skeleton className="h-9 w-28" />
    </div>
  );
}

/** An app whose integration isn't in this customer's marketplace. */
export function UnavailableRow({ app }: { app: ConnectedAppRef }) {
  return (
    <div className="flex items-start gap-4 px-5 py-5">
      <div className="opacity-50">
        <AppIcon app={app} />
      </div>
      <div className="min-w-0">
        <h3 className="font-semibold">{app.name}</h3>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Not available yet. Import <code>{app.folder}</code> into Prismatic and
          add it to the marketplace.
        </p>
      </div>
    </div>
  );
}
