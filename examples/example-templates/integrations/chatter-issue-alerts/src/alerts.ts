import type { Issue, IssuePriority, IssueStatus, WebhookEvent } from "./acme";
import type { AlertEvent } from "./configuration";

const STATUS_LABELS: Record<IssueStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
  canceled: "Canceled",
};

const PRIORITY_LABELS: Record<IssuePriority, string> = {
  none: "No priority",
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

const statusLabel = (status: IssueStatus) => STATUS_LABELS[status] ?? status;

/**
 * The heading of the alert for an Acme event, or `null` when the customer
 * didn't choose to announce it.
 */
export function alertHeading(event: WebhookEvent<Issue>, chosen: AlertEvent[]): string | null {
  switch (event.event) {
    case "issue.created":
      return chosen.includes("issue.created") ? "New issue" : null;
    case "issue.deleted":
      return chosen.includes("issue.deleted") ? "Issue deleted" : null;
    case "issue.updated": {
      const before = event.previous?.status;
      const statusChanged = before !== undefined && before !== event.data.status;
      if (
        statusChanged &&
        (chosen.includes("issue.status_changed") || chosen.includes("issue.updated"))
      ) {
        return `Status changed: ${statusLabel(before)} → ${statusLabel(event.data.status)}`;
      }
      return chosen.includes("issue.updated") ? "Issue updated" : null;
    }
    default:
      return null;
  }
}

/** A plain-text Chatter message for an issue, with a link to the issue in Acme. */
export function issueMessage(heading: string, issue: Issue, appUrl?: string): string {
  const details = [
    `Status: ${statusLabel(issue.status)}`,
    `Priority: ${PRIORITY_LABELS[issue.priority] ?? issue.priority}`,
    issue.assigneeEmail ? `Assignee: ${issue.assigneeEmail}` : null,
  ].filter(Boolean);
  const lines = [`${heading}: ${issue.key} ${issue.title}`, details.join(" · ")];
  if (appUrl) lines.push(`${appUrl}/issues/${issue.key}`);
  return lines.join("\n");
}
