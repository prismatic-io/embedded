import type {
  ConfigurationConnectionSelection,
  ConfigurationResource,
  JsonSchema,
} from "@prismatic-io/solis-react";
import { Hash, Loader2, Lock } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { humanize } from "@/lib/format";
import { useServerFunctionQuery } from "@/prismatic/use-server-function-query";

/**
 * The values the Chatter Issue Alerts integration saves. This mirrors the
 * schema in `integrations/chatter-issue-alerts`; Prismatic validates saved
 * values against that schema, so this type only helps the form.
 */
export interface ChatterConfiguration {
  channelId: string;
  channelName?: string;
  events?: string[];
}

/** What the integration's `listChannels` server function returns. */
interface Channel {
  id: string;
  name: string;
  isPrivate?: boolean;
}

/** Labels for the integration's event choices; others are humanized. */
const EVENT_LABELS: Record<string, string> = {
  "issue.created": "Issue created",
  "issue.status_changed": "Status changed",
  "issue.updated": "Any update",
  "issue.deleted": "Issue deleted",
};

/** The choices for `events`, read from the configuration's JSON Schema. */
function eventChoices(schema: JsonSchema): string[] {
  if (typeof schema !== "object") return [];
  const events = (schema.properties as Record<string, JsonSchema> | undefined)
    ?.events;
  if (!events || typeof events !== "object") return [];
  const items = events.items as { enum?: unknown[] } | undefined;
  return (items?.enum ?? []).filter(
    (value): value is string => typeof value === "string",
  );
}

/**
 * Asks which Chatter channel Acme posts issue alerts to, and which events to
 * announce. The integration's `listChannels` server function reads the
 * channels with the customer's Chatter connection.
 */
export function ChatterConfigurationForm({
  configuration,
  initialValues,
  busy,
  submitLabel,
  fieldErrors,
  connections,
  onSubmit,
  onCancel,
}: {
  configuration: ConfigurationResource;
  initialValues: ChatterConfiguration;
  busy: boolean;
  submitLabel: string;
  fieldErrors: { path: string | null; message: string }[];
  /** The Chatter connection to list channels with, before the instance is linked to it. */
  connections: readonly ConfigurationConnectionSelection[];
  onSubmit: (values: ChatterConfiguration) => void;
  onCancel?: () => void;
}) {
  const [values, setValues] = useState<ChatterConfiguration>(initialValues);
  const channels = useServerFunctionQuery<Record<string, never>, Channel[]>(
    configuration,
    "listChannels",
    {},
    connections,
  );
  const error = fieldErrors.find(({ path }) => path?.endsWith("channelId"));
  const selected = channels.data?.find(({ id }) => id === values.channelId);
  const choices =
    configuration.status === "success"
      ? eventChoices(configuration.data.schema)
      : [];

  const toggleEvent = (event: string, on: boolean) =>
    setValues((current) => {
      const events = new Set(current.events ?? []);
      if (on) events.add(event);
      else events.delete(event);
      return { ...current, events: choices.filter((c) => events.has(c)) };
    });

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(values);
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="chatter-channel">Post alerts to</Label>
        <Select
          value={values.channelId || undefined}
          onValueChange={(channelId) => {
            const channel = channels.data?.find(({ id }) => id === channelId);
            setValues((current) => ({
              ...current,
              channelId,
              channelName: channel?.name,
            }));
          }}
          disabled={channels.status !== "success"}
        >
          <SelectTrigger id="chatter-channel" className="w-full sm:w-80">
            <SelectValue
              placeholder={
                channels.status === "loading"
                  ? "Reading your channels…"
                  : "Choose a channel"
              }
            />
          </SelectTrigger>
          <SelectContent>
            {channels.data?.map((channel) => (
              <SelectItem key={channel.id} value={channel.id}>
                {channel.isPrivate ? <Lock /> : <Hash />}
                {channel.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {channels.status === "error" ? (
          <p className="text-xs text-destructive">{channels.error}</p>
        ) : null}
        {error ? (
          <p className="text-xs text-destructive">{error.message}</p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          {selected?.isPrivate
            ? "Acme posts to this private channel as the account you connected."
            : "Acme can post to any public channel."}
        </p>
      </div>

      {choices.length > 0 ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">Announce</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {choices.map((event) => (
              <Label key={event} className="font-normal">
                <Checkbox
                  checked={values.events?.includes(event) ?? false}
                  onCheckedChange={(on) => toggleEvent(event, on === true)}
                />
                {EVENT_LABELS[event] ?? humanize(event)}
              </Label>
            ))}
          </div>
        </fieldset>
      ) : null}

      <div className="flex justify-end gap-2">
        {onCancel ? (
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={busy}
          >
            Cancel
          </Button>
        ) : null}
        <Button
          type="submit"
          disabled={
            busy ||
            !values.channelId ||
            (choices.length > 0 && !values.events?.length)
          }
        >
          {busy ? <Loader2 className="animate-spin" /> : null}
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
