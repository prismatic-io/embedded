import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Columns3, List, Plus, Search, SquareKanban } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { brand } from "@/brand";
import { Page } from "@/components/page";
import {
  ISSUE_PRIORITY_META,
  ISSUE_STATUS_META,
  IssuePriorityLabel,
  IssueStatusLabel,
} from "@/components/record-badges";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import {
  api,
  ISSUE_PRIORITIES,
  ISSUE_STATUSES,
  type Issue,
  type IssuePriority,
  type IssueStatus,
} from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { IssueDialog } from "@/pages/issue-dialog";

const { singular, plural } = brand.records.issue;
const ALL = "all";
const VIEW_KEY = "acme-issues-view";

export function IssuesPage() {
  const { key } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = (params.get("status") as IssueStatus | null) ?? undefined;
  const priority =
    (params.get("priority") as IssuePriority | null) ?? undefined;
  const [search, setSearch] = useState("");
  const query = useDebouncedValue(search.trim(), 250);
  const [view, setView] = useState<"board" | "table">(
    () => (localStorage.getItem(VIEW_KEY) as "board" | "table") ?? "board",
  );

  const issues = useQuery({
    queryKey: ["issues", "list", { query, status, priority }],
    queryFn: () =>
      api.issues.list({ search: query, status, priority, limit: 200 }),
    placeholderData: keepPreviousData,
  });

  const setFilter = (name: "status" | "priority", value: string) => {
    const next = new URLSearchParams(params);
    if (value === ALL) next.delete(name);
    else next.set(name, value);
    setParams(next, { replace: true });
  };
  const filtered = Boolean(query || status || priority);
  const open = (issue: Issue) =>
    navigate({ pathname: `/issues/${issue.key}`, search: params.toString() });

  return (
    <Page
      title={plural}
      description="Track work for your customers. Chatter Issue Alerts and your automations hear about every change."
      actions={
        <Button onClick={() => navigate("/issues/new")}>
          <Plus data-icon="inline-start" /> New {singular.toLowerCase()}
        </Button>
      }
      className="max-w-none"
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative md:w-72">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={`Search ${plural.toLowerCase()}`}
              aria-label={`Search ${plural.toLowerCase()}`}
              className="pl-8"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Select
              value={status ?? ALL}
              onValueChange={(value) => setFilter("status", value)}
            >
              <SelectTrigger className="w-40" aria-label="Status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All statuses</SelectItem>
                {ISSUE_STATUSES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {ISSUE_STATUS_META[value].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={priority ?? ALL}
              onValueChange={(value) => setFilter("priority", value)}
            >
              <SelectTrigger className="w-40" aria-label="Priority">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All priorities</SelectItem>
                {ISSUE_PRIORITIES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {ISSUE_PRIORITY_META[value].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <ToggleGroup
            type="single"
            variant="outline"
            className="md:ml-auto"
            value={view}
            onValueChange={(value) => {
              if (!value) return;
              setView(value as "board" | "table");
              localStorage.setItem(VIEW_KEY, value);
            }}
          >
            <ToggleGroupItem value="board" aria-label="Board">
              <Columns3 />
            </ToggleGroupItem>
            <ToggleGroupItem value="table" aria-label="Table">
              <List />
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        {issues.isError ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>Couldn't load {plural.toLowerCase()}</EmptyTitle>
              <EmptyDescription>{issues.error.message}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={() => issues.refetch()}>
                Try again
              </Button>
            </EmptyContent>
          </Empty>
        ) : issues.data?.total === 0 && !(view === "board" && !filtered) ? (
          <Empty className="border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SquareKanban />
              </EmptyMedia>
              <EmptyTitle>
                {filtered
                  ? `No ${plural.toLowerCase()} match`
                  : `No ${plural.toLowerCase()} yet`}
              </EmptyTitle>
              <EmptyDescription>
                {filtered
                  ? "Try different filters."
                  : `Create one, and watch your integrations react.`}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : view === "board" ? (
          <Board
            issues={issues.data?.data}
            statuses={status ? [status] : ISSUE_STATUSES}
            onOpen={open}
          />
        ) : (
          <IssueTable issues={issues.data?.data} onOpen={open} />
        )}
      </div>

      <IssueDialog
        idOrKey={key ?? null}
        onClose={() =>
          navigate({ pathname: "/issues", search: params.toString() })
        }
      />
    </Page>
  );
}

function Board({
  issues,
  statuses,
  onOpen,
}: {
  issues: Issue[] | undefined;
  statuses: readonly IssueStatus[];
  onOpen: (issue: Issue) => void;
}) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
      <div
        className="grid min-w-max gap-4 sm:min-w-0"
        style={{
          gridTemplateColumns: `repeat(${statuses.length}, minmax(16rem, 1fr))`,
        }}
      >
        {statuses.map((status) => {
          const column = issues?.filter((issue) => issue.status === status);
          return (
            <section
              key={status}
              className="flex flex-col gap-2 rounded-xl bg-muted/50 p-2"
            >
              <header className="flex items-center justify-between px-2 py-1">
                <IssueStatusLabel status={status} />
                <span className="text-xs text-muted-foreground tabular-nums">
                  {column?.length ?? ""}
                </span>
              </header>
              {column === undefined ? (
                <>
                  <Skeleton className="h-20 rounded-lg" />
                  <Skeleton className="h-20 rounded-lg" />
                </>
              ) : column.length === 0 ? (
                <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                  Nothing here
                </p>
              ) : (
                column.map((issue) => (
                  <button
                    key={issue.id}
                    type="button"
                    onClick={() => onOpen(issue)}
                    className="flex flex-col gap-2 rounded-lg border bg-card p-3 text-left shadow-xs transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="font-mono">{issue.key}</span>
                      <IssuePriorityLabel priority={issue.priority} iconOnly />
                    </div>
                    <span className="line-clamp-2 text-sm font-medium">
                      {issue.title}
                    </span>
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="truncate">
                        {issue.assigneeEmail ?? "Unassigned"}
                      </span>
                      <span className="shrink-0">
                        {timeAgo(issue.updatedAt)}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function IssueTable({
  issues,
  onOpen,
}: {
  issues: Issue[] | undefined;
  onOpen: (issue: Issue) => void;
}) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-24 pl-4">Key</TableHead>
            <TableHead>Title</TableHead>
            <TableHead className="hidden sm:table-cell">Status</TableHead>
            <TableHead className="hidden md:table-cell">Priority</TableHead>
            <TableHead className="hidden lg:table-cell">Assignee</TableHead>
            <TableHead className="hidden pr-4 text-right sm:table-cell">
              Updated
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {issues === undefined
            ? Array.from({ length: 6 }, (_, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: placeholders
                <TableRow key={index}>
                  <TableCell className="pl-4" colSpan={6}>
                    <Skeleton className="h-6 w-full" />
                  </TableCell>
                </TableRow>
              ))
            : issues.map((issue) => (
                <TableRow
                  key={issue.id}
                  className="cursor-pointer"
                  onClick={() => onOpen(issue)}
                >
                  <TableCell className="pl-4 font-mono text-xs text-muted-foreground">
                    {issue.key}
                  </TableCell>
                  <TableCell
                    className={cn(
                      "max-w-md truncate font-medium",
                      issue.status === "canceled" &&
                        "text-muted-foreground line-through",
                    )}
                  >
                    {issue.title}
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <IssueStatusLabel status={issue.status} />
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <IssuePriorityLabel priority={issue.priority} />
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground lg:table-cell">
                    {issue.assigneeEmail ?? "—"}
                  </TableCell>
                  <TableCell className="hidden pr-4 text-right text-muted-foreground sm:table-cell">
                    {timeAgo(issue.updatedAt)}
                  </TableCell>
                </TableRow>
              ))}
        </TableBody>
      </Table>
    </div>
  );
}
