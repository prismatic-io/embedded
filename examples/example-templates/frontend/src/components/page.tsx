import { cn } from "@/lib/utils";

/**
 * A page's title, description, and actions above its content.
 *
 * `fullHeight` fits the content to the space below the header, for embedded
 * screens and chat, instead of scrolling the page.
 */
export function Page({
  title,
  description,
  actions,
  fullHeight,
  className,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  fullHeight?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <main
      className={cn(
        "min-h-0 flex-1",
        fullHeight ? "overflow-hidden" : "overflow-y-auto",
      )}
    >
      <div
        className={cn(
          "mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8",
          fullHeight && "flex h-full flex-col",
          className,
        )}
      >
        <div className="mb-6 flex shrink-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            {description ? (
              <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
                {description}
              </p>
            ) : null}
          </div>
          {actions ? (
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {actions}
            </div>
          ) : null}
        </div>
        {fullHeight ? (
          <div className="relative min-h-0 flex-1">{children}</div>
        ) : (
          children
        )}
      </div>
    </main>
  );
}
