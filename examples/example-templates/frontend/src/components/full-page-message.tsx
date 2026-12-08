import { BrandMark } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/** A centered message for the whole window, such as while signing in. */
export function FullPageMessage({
  title,
  description,
  loading,
  action,
}: {
  title: string;
  description?: string;
  loading?: boolean;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
      <BrandMark className="size-10" />
      {loading ? (
        <Spinner className="size-5 text-muted-foreground" />
      ) : (
        <div className="flex max-w-sm flex-col items-center gap-2">
          <h1 className="text-lg font-semibold">{title}</h1>
          {description ? (
            <p className="text-sm text-muted-foreground">{description}</p>
          ) : null}
          {action ? (
            <Button className="mt-2" onClick={action.onClick}>
              {action.label}
            </Button>
          ) : null}
        </div>
      )}
      {loading ? <span className="sr-only">{title}</span> : null}
    </div>
  );
}
