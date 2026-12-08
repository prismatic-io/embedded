import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleSlash,
  Minus,
  TriangleAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { ContactStatus, IssuePriority, IssueStatus } from "@/lib/api";
import { cn } from "@/lib/utils";

const CONTACT_STATUS_STYLES: Record<ContactStatus, string> = {
  lead: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  customer: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  churned: "bg-muted text-muted-foreground",
};

export function ContactStatusBadge({ status }: { status: ContactStatus }) {
  return (
    <Badge
      variant="secondary"
      className={cn("capitalize", CONTACT_STATUS_STYLES[status])}
    >
      {status}
    </Badge>
  );
}

export const ISSUE_STATUS_META: Record<
  IssueStatus,
  { label: string; icon: typeof Circle; className: string }
> = {
  todo: { label: "Todo", icon: Circle, className: "text-muted-foreground" },
  in_progress: {
    label: "In progress",
    icon: CircleDot,
    className: "text-amber-500",
  },
  done: { label: "Done", icon: CircleCheck, className: "text-emerald-500" },
  canceled: {
    label: "Canceled",
    icon: CircleSlash,
    className: "text-muted-foreground",
  },
};

export const ISSUE_PRIORITY_META: Record<
  IssuePriority,
  { label: string; icon: typeof Circle; className: string }
> = {
  none: {
    label: "No priority",
    icon: Minus,
    className: "text-muted-foreground",
  },
  low: { label: "Low", icon: ArrowDown, className: "text-muted-foreground" },
  medium: { label: "Medium", icon: ArrowRight, className: "text-sky-500" },
  high: { label: "High", icon: ArrowUp, className: "text-amber-500" },
  urgent: { label: "Urgent", icon: TriangleAlert, className: "text-red-500" },
};

export function IssueStatusLabel({ status }: { status: IssueStatus }) {
  const meta = ISSUE_STATUS_META[status] ?? {
    label: status,
    icon: CircleDashed,
    className: "",
  };
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <meta.icon className={cn("size-4", meta.className)} />
      {meta.label}
    </span>
  );
}

export function IssuePriorityLabel({
  priority,
  iconOnly,
}: {
  priority: IssuePriority;
  iconOnly?: boolean;
}) {
  const meta = ISSUE_PRIORITY_META[priority];
  return (
    <span
      className="inline-flex items-center gap-1.5 text-sm"
      title={meta.label}
    >
      <meta.icon className={cn("size-4", meta.className)} />
      {iconOnly ? <span className="sr-only">{meta.label}</span> : meta.label}
    </span>
  );
}
