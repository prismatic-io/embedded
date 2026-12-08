import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";

/**
 * Shown in place of a Prismatic screen when signing in to Prismatic, or a
 * Solis request, failed.
 */
export function PrismaticError({
  title = "Couldn't connect to Prismatic",
  error,
  onRetry,
}: {
  title?: string;
  error: { message: string };
  onRetry?: () => void;
}) {
  return (
    <Empty className="border border-dashed">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <CircleAlert />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{error.message}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <p className="text-xs text-muted-foreground">
          Check <code>PRISMATIC_URL</code>, <code>PRISMATIC_ORGANIZATION</code>,
          and the signing key in the app's <code>.env</code>, and that the
          signing key is registered in Prismatic under Settings &gt; Embedded.
        </p>
        {onRetry ? (
          <Button variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        ) : null}
      </EmptyContent>
    </Empty>
  );
}
