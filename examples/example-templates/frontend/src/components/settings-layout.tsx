import { NavLink, Outlet } from "react-router";
import { SETTINGS_TABS } from "@/components/navigation";
import { cn } from "@/lib/utils";

/**
 * The Settings area: tab-style links above the current tab's page. Each tab is
 * its own route, so a tab can be linked to directly.
 */
export function SettingsLayout() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <nav
        aria-label="Settings"
        className="shrink-0 border-b bg-background px-4 sm:px-6 lg:px-8"
      >
        <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto">
          {SETTINGS_TABS.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={({ isActive }) =>
                cn(
                  "-mb-px border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors",
                  isActive
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )
              }
            >
              {tab.title}
            </NavLink>
          ))}
        </div>
      </nav>
      <Outlet />
    </div>
  );
}
