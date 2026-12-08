import { ArrowRight, Blocks } from "lucide-react";
import { Link } from "react-router";
import { brand } from "@/brand";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** A short explanation of where the Acme steps in the builder come from. */
export function AcmeConnectorNote({ className }: { className?: string }) {
  return (
    <aside
      className={cn(
        "flex flex-col gap-3 rounded-xl border bg-muted/40 p-4 text-sm",
        className,
      )}
    >
      <div className="flex items-center gap-2 font-medium">
        <Blocks className="size-4 text-primary" />
        {brand.name} steps
      </div>
      <p className="text-muted-foreground">
        The {brand.name} triggers and actions come from the {brand.name}{" "}
        connector, a custom connector built with Prismatic's Spectral SDK.
        Actions call {brand.name}'s API; triggers subscribe to its webhooks.
      </p>
      <p className="text-muted-foreground">
        Add a <span className="text-foreground">Contact Events</span> or{" "}
        <span className="text-foreground">Issue Events</span> trigger and enable
        the workflow. A webhook subscription appears on the Developer tab in
        Settings.
      </p>
      <Button variant="outline" size="sm" className="self-start" asChild>
        <Link to="/settings/developer">
          Watch webhook subscriptions <ArrowRight data-icon="inline-end" />
        </Link>
      </Button>
    </aside>
  );
}
