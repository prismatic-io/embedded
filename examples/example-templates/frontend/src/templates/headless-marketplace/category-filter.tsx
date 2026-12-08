import { cn } from "@/lib/utils";

/** Category chips: "All", then each marketplace category. */
export function CategoryFilter({
  categories,
  value,
  onChange,
}: {
  categories: readonly string[];
  value: string | null;
  onChange: (category: string | null) => void;
}) {
  const chips = [null, ...categories];
  return (
    <div
      role="radiogroup"
      aria-label="Category"
      className="flex flex-wrap items-center gap-1.5"
    >
      {chips.map((category) => {
        const active = category === value;
        return (
          // biome-ignore lint/a11y/useSemanticElements: chips styled as buttons
          <button
            key={category ?? "all"}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(category)}
            className={cn(
              "h-8 rounded-full border px-3 text-sm transition-colors",
              active
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {category ?? "All"}
          </button>
        );
      })}
    </div>
  );
}
