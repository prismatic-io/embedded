import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ApiError,
  api,
  WEBHOOK_EVENTS,
  type WebhookSubscription,
} from "@/lib/api";

/**
 * Subscribes a URL by hand, such as a https://webhook.site URL, to see what
 * Acme sends. Shows the signing secret once, after it's created.
 */
export function NewSubscriptionDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {open ? <NewSubscription onClose={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function NewSubscription({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [events, setEvents] = useState<string[]>(["*"]);
  const [created, setCreated] = useState<WebhookSubscription | null>(null);

  const create = useMutation({
    mutationFn: () =>
      api.webhooks.create({
        url: url.trim(),
        events,
        ...(description.trim() ? { description: description.trim() } : {}),
      }),
    onSuccess: (subscription) => {
      queryClient.invalidateQueries({ queryKey: ["webhooks"] });
      setCreated(subscription);
    },
  });
  const fields = create.error instanceof ApiError ? create.error.fields : {};
  const toggle = (event: string, on: boolean) =>
    setEvents((current) => {
      if (event === "*") return on ? ["*"] : [];
      const rest = current.filter((value) => value !== "*" && value !== event);
      return on ? [...rest, event] : rest;
    });

  if (created) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Subscription created</DialogTitle>
          <DialogDescription>
            Verify each delivery's <code>X-Acme-Signature</code> header with
            this secret. It isn't shown again.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-1">
          <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1.5 font-mono text-xs">
            {created.secret}
          </code>
          {created.secret ? (
            <CopyButton value={created.secret} label="Copy the secret" />
          ) : null}
        </div>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        create.mutate();
      }}
    >
      <DialogHeader>
        <DialogTitle>Add a webhook subscription</DialogTitle>
        <DialogDescription>
          Acme sends a POST request to the URL for each event.
        </DialogDescription>
      </DialogHeader>
      <FormField label="URL" id="webhook-url" error={fields.url} required>
        <Input
          id="webhook-url"
          type="url"
          placeholder="https://webhook.site/..."
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          required
          autoFocus
        />
      </FormField>
      <FormField
        label="Description"
        id="webhook-description"
        error={fields.description}
      >
        <Input
          id="webhook-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </FormField>
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Events</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {["*", ...WEBHOOK_EVENTS].map((event) => (
            <Label key={event} className="font-normal">
              <Checkbox
                checked={events.includes(event)}
                onCheckedChange={(on) => toggle(event, on === true)}
              />
              <span className={event === "*" ? "" : "font-mono text-xs"}>
                {event === "*" ? "All events" : event}
              </span>
            </Label>
          ))}
        </div>
        {fields.events ? (
          <p className="text-xs text-destructive">{fields.events}</p>
        ) : null}
      </fieldset>
      {create.error && Object.keys(fields).length === 0 ? (
        <p role="alert" className="text-sm text-destructive">
          {create.error.message}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={create.isPending || events.length === 0}
        >
          {create.isPending ? <Loader2 className="animate-spin" /> : null}
          Add subscription
        </Button>
      </DialogFooter>
    </form>
  );
}
