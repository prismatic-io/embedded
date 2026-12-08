import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={() => setTheme(dark ? "light" : "dark")}
    >
      {dark ? <Sun /> : <Moon />}
      <span className="sr-only">
        {dark ? "Switch to light mode" : "Switch to dark mode"}
      </span>
    </Button>
  );
}

/** Prismatic's embedded screens take `"LIGHT"` or `"DARK"`. */
export function usePrismaticTheme(): "LIGHT" | "DARK" {
  const { resolvedTheme } = useTheme();
  return resolvedTheme === "dark" ? "DARK" : "LIGHT";
}
