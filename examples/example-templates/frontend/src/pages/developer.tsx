import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronRight,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Send,
  Trash2,
  Webhook,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { brand } from "@/brand";
import { useMe } from "@/components/auth";
import { ConfirmButton } from "@/components/confirm-button";
import { CopyButton } from "@/components/copy-button";
import { Page } from "@/components/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type WebhookDelivery, type WebhookSubscription } from "@/lib/api";
import { formatDateTime, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { NewSubscriptionDialog } from "@/pages/new-subscription-dialog";

/** How often the subscriptions and deliveries refresh. */
const REFRESH_MS = 3_000;

export function DeveloperPage() {
  return (
    <Page
      title="Developer"
      description={`Call ${brand.name}'s REST API, and see the webhook subscriptions that your integrations and automations create.`}
    >
      <div className="flex flex-col gap-6">
        <ApiCredentials />
        <Subscriptions />
        <Deliveries />
      </div>
    </Page>
  );
}

function ApiCredentials() {
  const { tenant } = useMe();
  const [revealed, setRevealed] = useState(false);
  const masked = `${tenant.apiKey.slice(0, 8)}${"•".repeat(24)}`;
  const example = `curl ${tenant.apiBaseUrl}/issues \\\n  -H "Authorization: Bearer ${revealed ? tenant.apiKey : "$ACME_API_KEY"}"`;

  return (
    <Card>
      <CardHeader>
        <CardTitle>API access</CardTitle>
        <CardDescription>
          Send the API key as a bearer token. It acts as the {tenant.name}{" "}
          workspace.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[9rem_1fr]">
          <Field label="API base URL" value={tenant.apiBaseUrl} />
          <Field label="Tenant ID" value={tenant.id} />
          <dt className="pt-1.5 text-muted-foreground">API key</dt>
          <dd className="flex min-w-0 items-center gap-1">
            <code className="truncate rounded bg-muted px-2 py-1 font-mono text-xs">
              {revealed ? tenant.apiKey : masked}
            </code>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setRevealed((value) => !value)}
            >
              {revealed ? <EyeOff /> : <Eye />}
              <span className="sr-only">
                {revealed ? "Hide the API key" : "Show the API key"}
              </span>
            </Button>
            <CopyButton value={tenant.apiKey} label="Copy the API key" />
          </dd>
        </dl>
        <pre className="overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs">
          {example}
        </pre>
      </CardContent>
    </Card>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="pt-1.5 text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 items-center gap-1">
        <code className="truncate rounded bg-muted px-2 py-1 font-mono text-xs">
          {value}
        </code>
        <CopyButton value={value} label={`Copy the ${label.toLowerCase()}`} />
      </dd>
    </>
  );
}

function Subscriptions() {
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const subscriptions = useQuery({
    queryKey: ["webhooks"],
    queryFn: api.webhooks.list,
    refetchInterval: REFRESH_MS,
  });

  const test = useMutation({
    mutationFn: (id: string) => api.webhooks.test(id),
    onSuccess: () => {
      toast.success("Sent a ping event.");
      queryClient.invalidateQueries({ queryKey: ["webhook-deliveries"] });
    },
    onError: (error) => toast.error(error.message),
  });

  const remove = async (subscription: WebhookSubscription) => {
    try {
      await api.webhooks.remove(subscription.id);
      toast.success("Subscription deleted.");
      queryClient.invalidateQueries({ queryKey: ["webhooks"] });
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Webhook subscriptions</CardTitle>
        <CardDescription>
          Integrations and automations subscribe here when they're deployed or
          enabled, and unsubscribe when they're removed.
        </CardDescription>
        <CardAction>
          <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
            <Plus data-icon="inline-start" /> Add
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {subscriptions.isPending ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : subscriptions.isError ? (
          <p className="text-sm text-destructive">
            {subscriptions.error.message}
          </p>
        ) : subscriptions.data.data.length === 0 ? (
          <Empty className="border border-dashed py-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Webhook />
              </EmptyMedia>
              <EmptyTitle>No subscriptions yet</EmptyTitle>
              <EmptyDescription>
                Connect Chatter Issue Alerts, or enable an automation with a{" "}
                {brand.name} trigger, and its subscription appears here.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="divide-y rounded-lg border">
            {subscriptions.data.data.map((subscription) => (
              <li
                key={subscription.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-xs">
                    {subscription.url}
                  </div>
                  {subscription.description ? (
                    <div className="mt-0.5 truncate text-sm">
                      {subscription.description}
                    </div>
                  ) : null}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {subscription.events.map((event) => (
                      <Badge
                        key={event}
                        variant="secondary"
                        className="font-mono"
                      >
                        {event === "*" ? "all events" : event}
                      </Badge>
                    ))}
                    <span className="text-xs text-muted-foreground">
                      · created {timeAgo(subscription.createdAt)}
                    </span>
                  </div>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={
                      test.isPending && test.variables === subscription.id
                    }
                    onClick={() => test.mutate(subscription.id)}
                  >
                    {test.isPending && test.variables === subscription.id ? (
                      <Loader2
                        className="animate-spin"
                        data-icon="inline-start"
                      />
                    ) : (
                      <Send data-icon="inline-start" />
                    )}
                    Test
                  </Button>
                  <ConfirmButton
                    title="Delete this subscription?"
                    description="It stops receiving events. If an integration or automation created it, that integration stops hearing about changes until it subscribes again."
                    onConfirm={() => remove(subscription)}
                  >
                    <Trash2 />
                    <span className="sr-only">Delete</span>
                  </ConfirmButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <NewSubscriptionDialog open={creating} onOpenChange={setCreating} />
    </Card>
  );
}

const DELIVERY_STATUS: Record<
  WebhookDelivery["status"],
  { label: string; className: string }
> = {
  pending: { label: "Pending", className: "bg-amber-500" },
  succeeded: { label: "Succeeded", className: "bg-emerald-500" },
  failed: { label: "Failed", className: "bg-red-500" },
};

function Deliveries() {
  const deliveries = useQuery({
    queryKey: ["webhook-deliveries"],
    queryFn: api.webhooks.deliveries,
    refetchInterval: REFRESH_MS,
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent deliveries</CardTitle>
        <CardDescription>
          The latest events sent to your subscriptions. Refreshes every few
          seconds.
        </CardDescription>
        <CardAction>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
            </span>
            Live
          </span>
        </CardAction>
      </CardHeader>
      <CardContent>
        {deliveries.isPending ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : deliveries.isError ? (
          <p className="text-sm text-destructive">{deliveries.error.message}</p>
        ) : deliveries.data.data.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No deliveries yet. Change a contact or an issue, or send a test
            event.
          </p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {deliveries.data.data.map((delivery) => (
              <DeliveryRow key={delivery.id} delivery={delivery} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function DeliveryRow({ delivery }: { delivery: WebhookDelivery }) {
  const status = DELIVERY_STATUS[delivery.status];
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/50">
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
          <span
            className={cn("size-2 shrink-0 rounded-full", status.className)}
            title={status.label}
          />
          <span className="font-mono text-xs">{delivery.event}</span>
          <span className="hidden min-w-0 flex-1 truncate text-xs text-muted-foreground md:block">
            {delivery.url ?? "Deleted subscription"}
          </span>
          <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
            {delivery.responseStatus ?? "—"} ·{" "}
            <time
              dateTime={delivery.createdAt}
              title={formatDateTime(delivery.createdAt)}
            >
              {timeAgo(delivery.createdAt)}
            </time>
          </span>
        </summary>
        <div className="flex flex-col gap-2 border-t bg-muted/30 px-4 py-3 text-xs">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
            <span>{status.label}</span>
            <span>
              {delivery.attempts} attempt{delivery.attempts === 1 ? "" : "s"}
            </span>
            <span className="font-mono">{delivery.id}</span>
          </div>
          {delivery.error ? (
            <p className="text-destructive">{delivery.error}</p>
          ) : null}
          <pre className="max-h-72 overflow-auto rounded-md bg-background p-3 font-mono ring-1 ring-border">
            {JSON.stringify(delivery.payload, null, 2)}
          </pre>
        </div>
      </details>
    </li>
  );
}
