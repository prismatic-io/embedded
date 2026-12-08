import type {
  ConfigurationConnectionSelection,
  ConfigurationResource,
  InstanceResource,
  JsonSchema,
} from "@prismatic-io/solis-react";
import { CircleAlert, Pause, Pencil, Play, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmButton } from "@/components/confirm-button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ConfigurationEditor } from "@/prismatic/configuration-editor";
import { ConnectionPicker } from "@/prismatic/connection-picker";
import { LIFECYCLE_LABELS } from "@/prismatic/integration-avatar";

/**
 * A headless integration: connect the customer's accounts, configure it with
 * Acme's form, then manage the deployed instance. The same steps set up a new
 * instance, edit a deployed one, and review an update whose configuration
 * changed shape.
 */
export function HeadlessSetup({
  instance,
  configuration,
  reviewing,
  onReviewed,
  onRemoved,
}: {
  instance: InstanceResource;
  configuration: ConfigurationResource;
  /** `configuration` is for an update the customer must review. */
  reviewing: boolean;
  onReviewed: () => void;
  onRemoved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [selections, setSelections] = useState<
    ConfigurationConnectionSelection[] | null
  >(null);
  if (instance.status !== "success" || configuration.status !== "success") {
    return null;
  }

  const { lifecycle } = instance.data;
  const needsSetup =
    lifecycle === "notDeployed" ||
    lifecycle === "needsReconfiguration" ||
    reviewing;

  if (!needsSetup && !editing) {
    return (
      <InstanceSummary
        instance={instance}
        schema={configuration.data.schema}
        onEdit={() => setEditing(true)}
        onRemoved={onRemoved}
      />
    );
  }

  const { connections } = configuration.data;
  const requirements =
    connections.status === "success" ? (connections.data.instance ?? []) : [];
  const needsConnections = requirements.length > 0 && !selections;

  return (
    <div className="flex flex-col gap-6">
      {reviewing ? (
        <Alert>
          <CircleAlert />
          <AlertDescription>
            Version {configuration.data.versionNumber} changes how this
            integration is configured. Review your settings to update to it.
          </AlertDescription>
        </Alert>
      ) : null}
      {requirements.length > 0 ? (
        <ol className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <Step active={needsConnections} number={1}>
            Connect your accounts
          </Step>
          <Step active={!needsConnections} number={2}>
            Configure {configuration.data.integrationName}
          </Step>
        </ol>
      ) : null}
      {needsConnections || connections.status !== "success" ? (
        // Also shows the requirements' loading and error states.
        <ConnectionPicker
          configuration={configuration}
          onContinue={setSelections}
        />
      ) : (
        <ConfigurationEditor
          key={configuration.data.versionNumber}
          configuration={configuration}
          connections={selections ?? undefined}
          submitLabel={
            lifecycle === "notDeployed"
              ? "Save and activate"
              : "Save and deploy"
          }
          onDeployed={() => {
            toast.success(`${configuration.data.integrationName} is active.`);
            setEditing(false);
            setSelections(null);
            onReviewed();
          }}
          onCancel={
            needsSetup
              ? undefined
              : () => {
                  setEditing(false);
                  setSelections(null);
                }
          }
        />
      )}
    </div>
  );
}

function Step({
  active,
  number,
  children,
}: {
  active: boolean;
  number: number;
  children: React.ReactNode;
}) {
  return (
    <li
      className={cn(
        "flex items-center gap-2",
        active ? "font-medium" : "text-muted-foreground",
      )}
    >
      <span
        className={cn(
          "flex size-5 items-center justify-center rounded-full border text-xs",
          active && "border-primary text-primary",
        )}
      >
        {number}
      </span>
      {children}
    </li>
  );
}

/** A deployed headless instance: its status, saved values, and actions. */
function InstanceSummary({
  instance,
  schema,
  onEdit,
  onRemoved,
}: {
  instance: InstanceResource;
  schema: JsonSchema;
  onEdit: () => void;
  onRemoved: () => void;
}) {
  if (instance.status !== "success") return null;
  const { lifecycle, configuration, permissions, update } = instance.data;
  const { pause, resume, remove, upgrade, deploy } = instance.actions;
  const status = LIFECYCLE_LABELS[lifecycle];

  return (
    <div className="flex flex-col gap-6">
      {update && !update.requiresReconfiguration ? (
        // The new version saves configuration in the same shape, so the
        // instance can move to it keeping its values.
        <div className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-sm">
            Version {update.versionNumber} is available. Your settings carry
            over as they are.
          </span>
          <Button
            size="sm"
            disabled={
              !permissions.upgrade.allowed ||
              upgrade.status === "loading" ||
              deploy.status === "loading"
            }
            onClick={async () => {
              const moved = await upgrade.execute();
              if (moved.status === "success") await deploy.execute();
            }}
          >
            Update to version {update.versionNumber}
          </Button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Badge variant={status.variant}>{status.label}</Badge>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={onEdit}>
            <Pencil data-icon="inline-start" /> Reconfigure
          </Button>
          {lifecycle === "paused" ? (
            <Button
              variant="outline"
              size="sm"
              disabled={!permissions.resume.allowed}
              onClick={() => resume.execute()}
            >
              <Play data-icon="inline-start" /> Resume
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              disabled={!permissions.pause.allowed}
              onClick={() => pause.execute()}
            >
              <Pause data-icon="inline-start" /> Pause
            </Button>
          )}
          <ConfirmButton
            title="Remove this integration?"
            description="Acme stops running it and forgets its settings. You can set it up again later."
            confirmLabel="Remove"
            disabled={!permissions.remove.allowed}
            onConfirm={async () => {
              const removed = await remove.execute();
              if (removed.status === "error") {
                toast.error(removed.error.message);
                return;
              }
              toast.success("Integration removed.");
              onRemoved();
            }}
          >
            <Trash2 data-icon="inline-start" /> Remove
          </ConfirmButton>
        </div>
      </div>
      <SavedValues schema={schema} value={configuration.value} />
    </div>
  );
}

/**
 * Saved values, labeled with the titles in the configuration's JSON Schema.
 * Any headless integration's values display this way, form or no form.
 */
function SavedValues({
  schema,
  value,
}: {
  schema: JsonSchema;
  value: unknown;
}) {
  if (!value || typeof value !== "object" || Object.keys(value).length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        This integration has no settings.
      </p>
    );
  }
  const properties =
    typeof schema === "object"
      ? ((schema.properties ?? {}) as Record<string, { title?: string }>)
      : {};
  const display = (entry: unknown) =>
    Array.isArray(entry)
      ? entry.join(", ")
      : entry && typeof entry === "object"
        ? Object.entries(entry)
            .map(([key, nested]) => `${key} → ${String(nested)}`)
            .join(", ")
        : String(entry);

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">Settings</h3>
      <dl className="grid gap-x-6 gap-y-2 rounded-lg border p-4 text-sm sm:grid-cols-[10rem_1fr]">
        {Object.entries(value).map(([key, entry]) => (
          <div key={key} className="contents">
            <dt className="text-muted-foreground">
              {properties[key]?.title ?? key}
            </dt>
            <dd className="min-w-0 break-words">
              <code className="text-xs">{display(entry)}</code>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
