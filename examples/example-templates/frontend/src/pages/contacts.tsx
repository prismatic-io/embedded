import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus, Search, Users } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { brand } from "@/brand";
import { Page } from "@/components/page";
import { Pagination } from "@/components/pagination";
import { ContactStatusBadge } from "@/components/record-badges";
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
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { ContactDialog } from "@/pages/contact-dialog";

const PAGE_SIZE = 25;
const { singular, plural } = brand.records.contact;

export function ContactsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const query = useDebouncedValue(search.trim(), 250);

  const contacts = useQuery({
    queryKey: ["contacts", "list", { query, offset }],
    queryFn: () =>
      api.contacts.list({ search: query, limit: PAGE_SIZE, offset }),
    placeholderData: keepPreviousData,
  });

  return (
    <Page
      title={plural}
      description="Everyone your team works with. Integrations can add and update contacts too."
      actions={
        <Button onClick={() => navigate("/contacts/new")}>
          <Plus data-icon="inline-start" /> New {singular.toLowerCase()}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="relative sm:w-80">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setOffset(0);
            }}
            placeholder={`Search ${plural.toLowerCase()}`}
            aria-label={`Search ${plural.toLowerCase()}`}
            className="pl-8"
          />
        </div>

        {contacts.isError ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>Couldn't load {plural.toLowerCase()}</EmptyTitle>
              <EmptyDescription>{contacts.error.message}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={() => contacts.refetch()}>
                Try again
              </Button>
            </EmptyContent>
          </Empty>
        ) : contacts.data?.total === 0 ? (
          <Empty className="border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Users />
              </EmptyMedia>
              <EmptyTitle>
                {query
                  ? `No ${plural.toLowerCase()} match`
                  : `No ${plural.toLowerCase()} yet`}
              </EmptyTitle>
              <EmptyDescription>
                {query
                  ? "Try a different search."
                  : "Add one yourself, or import them from Legacy CRM in Settings."}
              </EmptyDescription>
            </EmptyHeader>
            {query ? null : (
              <EmptyContent>
                <Button onClick={() => navigate("/contacts/new")}>
                  <Plus data-icon="inline-start" /> New {singular.toLowerCase()}
                </Button>
              </EmptyContent>
            )}
          </Empty>
        ) : (
          <div className="overflow-hidden rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Name</TableHead>
                  <TableHead className="hidden md:table-cell">
                    Company
                  </TableHead>
                  <TableHead className="hidden lg:table-cell">Title</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden pr-4 text-right sm:table-cell">
                    Updated
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {contacts.isPending
                  ? Array.from({ length: 6 }, (_, index) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: placeholders
                      <TableRow key={index}>
                        <TableCell className="pl-4" colSpan={5}>
                          <Skeleton className="h-8 w-full" />
                        </TableCell>
                      </TableRow>
                    ))
                  : contacts.data.data.map((contact) => (
                      <TableRow
                        key={contact.id}
                        className="cursor-pointer"
                        onClick={() => navigate(`/contacts/${contact.id}`)}
                      >
                        <TableCell className="pl-4">
                          <div className="font-medium">
                            {contact.firstName} {contact.lastName}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {contact.email}
                          </div>
                        </TableCell>
                        <TableCell className="hidden md:table-cell">
                          {contact.company ?? "—"}
                        </TableCell>
                        <TableCell className="hidden text-muted-foreground lg:table-cell">
                          {contact.title ?? "—"}
                        </TableCell>
                        <TableCell>
                          <ContactStatusBadge status={contact.status} />
                        </TableCell>
                        <TableCell className="hidden pr-4 text-right text-muted-foreground sm:table-cell">
                          {timeAgo(contact.updatedAt)}
                        </TableCell>
                      </TableRow>
                    ))}
              </TableBody>
            </Table>
          </div>
        )}

        {contacts.data && contacts.data.total > PAGE_SIZE ? (
          <Pagination
            offset={offset}
            limit={PAGE_SIZE}
            total={contacts.data.total}
            onChange={setOffset}
          />
        ) : null}
      </div>

      <ContactDialog id={id ?? null} onClose={() => navigate("/contacts")} />
    </Page>
  );
}
