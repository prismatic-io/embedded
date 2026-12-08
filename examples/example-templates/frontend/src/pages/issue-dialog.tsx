import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { brand } from "@/brand";
import { ConfirmButton } from "@/components/confirm-button";
import { FormField } from "@/components/form-field";
import {
  ISSUE_PRIORITY_META,
  ISSUE_STATUS_META,
} from "@/components/record-badges";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  ApiError,
  api,
  ISSUE_PRIORITIES,
  ISSUE_STATUSES,
  type Issue,
  type IssueInput,
} from "@/lib/api";
import { formatDateTime } from "@/lib/format";

const { singular } = brand.records.issue;
const NO_CONTACT = "__none__";

const EMPTY: IssueInput = {
  title: "",
  description: "",
  status: "todo",
  priority: "none",
  assigneeEmail: null,
  contactId: null,
};

/** Creates (`idOrKey` is "new") or edits an issue, by id or key. */
export function IssueDialog({
  idOrKey,
  onClose,
}: {
  idOrKey: string | null;
  onClose: () => void;
}) {
  const isNew = idOrKey === "new";
  const issue = useQuery({
    queryKey: ["issues", "one", idOrKey],
    queryFn: () => api.issues.get(idOrKey as string),
    enabled: idOrKey !== null && !isNew,
  });

  return (
    <Dialog open={idOrKey !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {isNew
              ? `New ${singular.toLowerCase()}`
              : (issue.data?.key ?? idOrKey)}
          </DialogTitle>
          <DialogDescription>
            {issue.data
              ? `Updated ${formatDateTime(issue.data.updatedAt)}.`
              : isNew
                ? "Chatter Issue Alerts and your automations hear about it."
                : " "}
          </DialogDescription>
        </DialogHeader>
        {isNew ? (
          <IssueForm key="new" initial={EMPTY} onDone={onClose} />
        ) : issue.isError ? (
          <p className="text-sm text-destructive">{issue.error.message}</p>
        ) : issue.data ? (
          <IssueForm
            key={issue.data.id}
            issue={issue.data}
            initial={{
              title: issue.data.title,
              description: issue.data.description,
              status: issue.data.status,
              priority: issue.data.priority,
              assigneeEmail: issue.data.assigneeEmail,
              contactId: issue.data.contactId,
            }}
            onDone={onClose}
          />
        ) : (
          <div className="grid gap-4">
            <Skeleton className="h-9" />
            <Skeleton className="h-24" />
            <Skeleton className="h-9" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function IssueForm({
  issue,
  initial,
  onDone,
}: {
  issue?: Issue;
  initial: IssueInput;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState<IssueInput>(initial);
  const set = <K extends keyof IssueInput>(key: K, value: IssueInput[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const contacts = useQuery({
    queryKey: ["contacts", "list", "picker"],
    queryFn: () => api.contacts.list({ limit: 200 }),
  });

  const save = useMutation({
    mutationFn: () =>
      issue ? api.issues.update(issue.id, values) : api.issues.create(values),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["issues"] });
      toast.success(`${issue ? "Saved" : "Created"} ${saved.key}.`);
      onDone();
    },
  });
  const fields = save.error instanceof ApiError ? save.error.fields : {};

  const remove = async () => {
    if (!issue) return;
    try {
      await api.issues.remove(issue.id);
      queryClient.invalidateQueries({ queryKey: ["issues"] });
      toast.success(`Deleted ${issue.key}.`);
      onDone();
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <FormField label="Title" id="title" error={fields.title} required>
        <Input
          id="title"
          value={values.title}
          onChange={(event) => set("title", event.target.value)}
          required
          autoFocus
        />
      </FormField>
      <FormField
        label="Description"
        id="description"
        error={fields.description}
      >
        <Textarea
          id="description"
          rows={4}
          value={values.description}
          onChange={(event) => set("description", event.target.value)}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Status" id="status" error={fields.status}>
          <Select
            value={values.status}
            onValueChange={(value) =>
              set("status", value as IssueInput["status"])
            }
          >
            <SelectTrigger id="status" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ISSUE_STATUSES.map((status) => {
                const meta = ISSUE_STATUS_META[status];
                return (
                  <SelectItem key={status} value={status}>
                    <meta.icon className={meta.className} /> {meta.label}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="Priority" id="priority" error={fields.priority}>
          <Select
            value={values.priority}
            onValueChange={(value) =>
              set("priority", value as IssueInput["priority"])
            }
          >
            <SelectTrigger id="priority" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ISSUE_PRIORITIES.map((priority) => {
                const meta = ISSUE_PRIORITY_META[priority];
                return (
                  <SelectItem key={priority} value={priority}>
                    <meta.icon className={meta.className} /> {meta.label}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </FormField>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Assignee" id="assignee" error={fields.assigneeEmail}>
          <Input
            id="assignee"
            type="email"
            placeholder="name@example.com"
            value={values.assigneeEmail ?? ""}
            onChange={(event) =>
              set("assigneeEmail", event.target.value.trim() || null)
            }
          />
        </FormField>
        <FormField label="Reported by" id="contact" error={fields.contactId}>
          <Select
            value={values.contactId ?? NO_CONTACT}
            onValueChange={(value) =>
              set("contactId", value === NO_CONTACT ? null : value)
            }
          >
            <SelectTrigger id="contact" className="w-full">
              <SelectValue
                placeholder={contacts.isPending ? "Loading…" : "No contact"}
              />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_CONTACT}>No contact</SelectItem>
              {contacts.data?.data.map((contact) => (
                <SelectItem key={contact.id} value={contact.id}>
                  {contact.firstName} {contact.lastName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      </div>
      {save.error && Object.keys(fields).length === 0 ? (
        <p role="alert" className="text-sm text-destructive">
          {save.error.message}
        </p>
      ) : null}
      <DialogFooter className="sm:justify-between">
        {issue ? (
          <ConfirmButton
            title={`Delete ${issue.key}?`}
            description="This can't be undone. Integrations subscribed to issue events hear about it."
            onConfirm={remove}
            variant="ghost"
            size="default"
          >
            <Trash2 data-icon="inline-start" /> Delete
          </ConfirmButton>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? <Loader2 className="animate-spin" /> : null}
            {issue ? "Save" : "Create"}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}
