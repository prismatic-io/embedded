import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { brand } from "@/brand";
import { ConfirmButton } from "@/components/confirm-button";
import { FormField } from "@/components/form-field";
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
import {
  ApiError,
  api,
  CONTACT_STATUSES,
  type Contact,
  type ContactInput,
} from "@/lib/api";
import { formatDateTime, humanize } from "@/lib/format";

const { singular } = brand.records.contact;

const EMPTY: ContactInput = {
  firstName: "",
  lastName: "",
  email: "",
  phone: null,
  company: null,
  title: null,
  status: "lead",
};

/**
 * Creates (`id` is "new") or edits a contact. The URL holds the id, so a
 * contact can be linked to as `/contacts/:id`.
 */
export function ContactDialog({
  id,
  onClose,
}: {
  id: string | null;
  onClose: () => void;
}) {
  const isNew = id === "new";
  const contact = useQuery({
    queryKey: ["contacts", "one", id],
    queryFn: () => api.contacts.get(id as string),
    enabled: id !== null && !isNew,
  });

  return (
    <Dialog open={id !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {isNew
              ? `New ${singular.toLowerCase()}`
              : `Edit ${singular.toLowerCase()}`}
          </DialogTitle>
          <DialogDescription>
            {contact.data
              ? `Updated ${formatDateTime(contact.data.updatedAt)}.`
              : isNew
                ? "Integrations subscribed to contact events hear about it."
                : " "}
          </DialogDescription>
        </DialogHeader>
        {isNew ? (
          <ContactForm key="new" initial={EMPTY} onDone={onClose} />
        ) : contact.isError ? (
          <p className="text-sm text-destructive">{contact.error.message}</p>
        ) : contact.data ? (
          <ContactForm
            key={contact.data.id}
            contact={contact.data}
            initial={{
              firstName: contact.data.firstName,
              lastName: contact.data.lastName,
              email: contact.data.email,
              phone: contact.data.phone,
              company: contact.data.company,
              title: contact.data.title,
              status: contact.data.status,
            }}
            onDone={onClose}
          />
        ) : (
          <div className="grid gap-4">
            <Skeleton className="h-9" />
            <Skeleton className="h-9" />
            <Skeleton className="h-9" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ContactForm({
  contact,
  initial,
  onDone,
}: {
  contact?: Contact;
  initial: ContactInput;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState<ContactInput>(initial);
  const set = <K extends keyof ContactInput>(key: K, value: ContactInput[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const text = (key: "phone" | "company" | "title") => ({
    value: values[key] ?? "",
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      set(key, event.target.value.trim() ? event.target.value : null),
  });

  const save = useMutation({
    mutationFn: () =>
      contact
        ? api.contacts.update(contact.id, values)
        : api.contacts.create(values),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["contacts"] });
      toast.success(
        `${contact ? "Saved" : "Created"} ${saved.firstName} ${saved.lastName}.`,
      );
      onDone();
    },
  });
  const fields = save.error instanceof ApiError ? save.error.fields : {};

  const remove = async () => {
    if (!contact) return;
    try {
      await api.contacts.remove(contact.id);
      queryClient.invalidateQueries({ queryKey: ["contacts"] });
      toast.success(`Deleted ${contact.firstName} ${contact.lastName}.`);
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
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="First name" id="firstName" error={fields.firstName}>
          <Input
            id="firstName"
            value={values.firstName}
            onChange={(event) => set("firstName", event.target.value)}
            autoFocus
          />
        </FormField>
        <FormField
          label="Last name"
          id="lastName"
          error={fields.lastName}
          required
        >
          <Input
            id="lastName"
            value={values.lastName}
            onChange={(event) => set("lastName", event.target.value)}
            required
          />
        </FormField>
      </div>
      <FormField label="Email" id="email" error={fields.email} required>
        <Input
          id="email"
          type="email"
          value={values.email}
          onChange={(event) => set("email", event.target.value)}
          required
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Company" id="company" error={fields.company}>
          <Input id="company" {...text("company")} />
        </FormField>
        <FormField label="Title" id="title" error={fields.title}>
          <Input id="title" {...text("title")} />
        </FormField>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Phone" id="phone" error={fields.phone}>
          <Input id="phone" type="tel" {...text("phone")} />
        </FormField>
        <FormField label="Status" id="status" error={fields.status}>
          <Select
            value={values.status}
            onValueChange={(status) =>
              set("status", status as ContactInput["status"])
            }
          >
            <SelectTrigger id="status" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CONTACT_STATUSES.map((status) => (
                <SelectItem key={status} value={status}>
                  {humanize(status)}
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
        {contact ? (
          <ConfirmButton
            title={`Delete ${contact.firstName} ${contact.lastName}?`}
            description="This can't be undone. Integrations subscribed to contact events hear about it."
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
            {contact ? "Save" : "Create"}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}
