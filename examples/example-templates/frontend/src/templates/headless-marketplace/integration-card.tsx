import type {
  ListItem,
  MarketplaceIntegrationResource,
} from "@prismatic-io/solis-react";
import { AppWindow, PanelsTopLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  currentInstance,
  IntegrationAvatar,
  LIFECYCLE_LABELS,
} from "@/prismatic/integration-avatar";

/** One integration in Acme's own card, with the customer's status. */
export function IntegrationCard({
  item,
  onOpen,
}: {
  item: ListItem<MarketplaceIntegrationResource>;
  onOpen: () => void;
}) {
  if (item.status !== "success") {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="size-10 rounded-lg" />
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-full" />
        </CardHeader>
      </Card>
    );
  }
  const integration = item.data;
  const instance = currentInstance(integration.instances);
  const lifecycle =
    instance?.status === "success"
      ? LIFECYCLE_LABELS[instance.data.lifecycle]
      : null;
  const headless = integration.configurationExperience === "headless";

  return (
    <Card className="transition-shadow hover:shadow-md">
      <CardHeader>
        <IntegrationAvatar
          name={integration.name}
          avatarUrl={integration.avatarUrl}
          className="mb-2"
        />
        <CardTitle>{integration.name}</CardTitle>
        <CardDescription className="line-clamp-2">
          {integration.description || "No description provided."}
        </CardDescription>
        {lifecycle ? (
          <CardAction>
            <Badge variant={lifecycle.variant}>{lifecycle.label}</Badge>
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-1 flex-wrap items-end gap-2">
        {integration.category ? (
          <Badge variant="outline">{integration.category}</Badge>
        ) : null}
        {/* The marketplace reports its latest version's experience. Setup
            checks the version it actually configures. */}
        {headless ? (
          <Badge variant="secondary">
            <PanelsTopLeft /> Set up in Acme
          </Badge>
        ) : (
          <Badge variant="secondary">
            <AppWindow /> Guided setup
          </Badge>
        )}
      </CardContent>
      <CardFooter>
        <Button
          className="w-full"
          variant={instance ? "outline" : "default"}
          onClick={onOpen}
        >
          {instance ? "Manage" : "Set up"}
        </Button>
      </CardFooter>
    </Card>
  );
}
