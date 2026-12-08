import { brand } from "@/brand";
import { cn } from "@/lib/utils";

/** The logo mark: `brand.logoUrl`, or the first letter on the brand color. */
export function BrandMark({ className }: { className?: string }) {
  if (brand.logoUrl) {
    return (
      <img
        src={brand.logoUrl}
        alt=""
        className={cn("size-8 rounded-lg object-contain", className)}
      />
    );
  }
  return (
    <div
      aria-hidden
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary font-semibold text-primary-foreground shadow-sm",
        className,
      )}
    >
      {brand.name.slice(0, 1).toUpperCase()}
    </div>
  );
}

/** The mark and the product name. */
export function BrandLogo({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <BrandMark />
      <span className="text-lg font-semibold tracking-tight">{brand.name}</span>
    </div>
  );
}
