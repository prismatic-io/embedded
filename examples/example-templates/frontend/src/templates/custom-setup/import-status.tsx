import type { InstanceResource } from "@prismatic-io/solis-react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Users } from "lucide-react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { LIFECYCLE_LABELS } from "@/prismatic/integration-avatar";

/** Keep checking the contact count this long after a deploy starts an import. */
const WATCH_MS = 60_000;

/**
 * The instance's status, and how many contacts Acme has now, from
 * `GET /api/contacts`. After a deploy, the count refreshes every few seconds
 * while the import flow creates contacts.
 */
export function ImportStatus({
  instance,
  deployedAt,
}: {
  instance: InstanceResource;
  deployedAt: number | null;
}) {
  const watching = deployedAt !== null && Date.now() - deployedAt < WATCH_MS;
  const contacts = useQuery({
    queryKey: ["contacts", "count"],
    queryFn: () => api.contacts.list({ limit: 1 }),
    refetchInterval: watching ? 2_000 : false,
  });
  if (instance.status !== "success") return null;
  const status = LIFECYCLE_LABELS[instance.data.lifecycle];

  return (
    <div className="flex flex-col gap-4 rounded-xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-4">
        <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Users className="size-5" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">Contact Import</span>
            <Badge variant={status.variant}>{status.label}</Badge>
          </div>
          <div className="text-sm text-muted-foreground">
            {contacts.isPending ? (
              <Skeleton className="mt-1 h-4 w-40" />
            ) : contacts.isError ? (
              "Couldn't count contacts."
            ) : (
              <>
                Acme has{" "}
                <span className="font-medium text-foreground tabular-nums">
                  {contacts.data.total}
                </span>{" "}
                contacts
                {watching ? " · importing…" : ""}
              </>
            )}
          </div>
        </div>
      </div>
      <Button variant="outline" size="sm" asChild>
        <Link to="/contacts">
          View contacts <ArrowRight data-icon="inline-end" />
        </Link>
      </Button>
    </div>
  );
}
