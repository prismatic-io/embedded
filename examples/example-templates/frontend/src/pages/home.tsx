import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BookOpen,
  CircleDot,
  Contact,
  TriangleAlert,
  Webhook,
} from "lucide-react";
import { Link } from "react-router";
import { brand } from "@/brand";
import { useMe } from "@/components/auth";
import { Page } from "@/components/page";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { docsUrl, TEMPLATES } from "@/templates/catalog";

export function HomePage() {
  const { user, tenant } = useMe();
  const firstName = user.name.split(/\s+/)[0];

  return (
    <Page
      title={`Welcome back, ${firstName}`}
      description={
        <>
          You're in the <span className="text-foreground">{tenant.name}</span>{" "}
          workspace. Each template below is a live, working example of a
          Prismatic integration experience inside {brand.name}.
        </>
      }
    >
      <div className="flex flex-col gap-10">
        <Stats />
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Templates</h2>
            <p className="text-sm text-muted-foreground">
              Open one to try it, or read how it's built in Prismatic's docs.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {TEMPLATES.map((entry) => (
              <Card
                key={entry.id}
                className="group relative transition-shadow hover:shadow-md"
              >
                <CardHeader>
                  <div className="mb-3 flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <entry.icon className="size-5" />
                  </div>
                  <CardTitle>
                    <Link
                      to={entry.path}
                      className="after:absolute after:inset-0 after:rounded-xl"
                    >
                      {entry.title}
                    </Link>
                  </CardTitle>
                  <CardDescription>{entry.summary}</CardDescription>
                  <div className="mt-3 flex items-center justify-between text-sm">
                    <span className="flex items-center gap-1 font-medium text-primary">
                      Open
                      <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                    </span>
                    <a
                      href={docsUrl(entry)}
                      target="_blank"
                      rel="noreferrer"
                      className="relative z-10 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                    >
                      <BookOpen className="size-3.5" /> How this works
                    </a>
                  </div>
                </CardHeader>
              </Card>
            ))}
          </div>
        </section>
      </div>
    </Page>
  );
}

/** Quick counts from the REST API. */
function Stats() {
  const contacts = useQuery({
    queryKey: ["contacts", "count"],
    queryFn: () => api.contacts.list({ limit: 1 }),
  });
  const open = useQuery({
    queryKey: ["issues", "count", "open"],
    queryFn: async () => {
      const [todo, inProgress] = await Promise.all([
        api.issues.list({ status: "todo", limit: 1 }),
        api.issues.list({ status: "in_progress", limit: 1 }),
      ]);
      return todo.total + inProgress.total;
    },
  });
  const urgent = useQuery({
    queryKey: ["issues", "count", "urgent"],
    queryFn: () => api.issues.list({ priority: "urgent", limit: 1 }),
  });
  const webhooks = useQuery({
    queryKey: ["webhooks"],
    queryFn: api.webhooks.list,
  });

  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Stat
        label={brand.records.contact.plural}
        icon={Contact}
        to="/contacts"
        value={contacts.data?.total}
        loading={contacts.isPending}
      />
      <Stat
        label={`Open ${brand.records.issue.plural.toLowerCase()}`}
        icon={CircleDot}
        to="/issues"
        value={open.data}
        loading={open.isPending}
      />
      <Stat
        label="Urgent"
        icon={TriangleAlert}
        to="/issues?priority=urgent"
        value={urgent.data?.total}
        loading={urgent.isPending}
        tone={urgent.data?.total ? "warn" : undefined}
      />
      <Stat
        label="Webhook subscriptions"
        icon={Webhook}
        to="/settings/developer"
        value={webhooks.data?.data.length}
        loading={webhooks.isPending}
      />
    </div>
  );
}

function Stat({
  label,
  icon: Icon,
  to,
  value,
  loading,
  tone,
}: {
  label: string;
  icon: typeof Contact;
  to: string;
  value: number | undefined;
  loading: boolean;
  tone?: "warn";
}) {
  return (
    <Link
      to={to}
      className="rounded-xl border bg-card p-4 transition-colors hover:bg-accent/50"
    >
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        {label}
        <Icon className={cn("size-4", tone === "warn" && "text-amber-500")} />
      </div>
      <div className="mt-2 text-3xl font-semibold tabular-nums tracking-tight">
        {loading ? (
          <Skeleton className="h-9 w-14" />
        ) : value === undefined ? (
          "–"
        ) : (
          value
        )}
      </div>
    </Link>
  );
}
