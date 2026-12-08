import {
  AppWindow,
  Bot,
  Contact,
  House,
  type LucideIcon,
  Settings,
  SquareKanban,
  Store,
  Workflow,
} from "lucide-react";
import { brand } from "@/brand";

export interface NavItem {
  title: string;
  to: string;
  icon: LucideIcon;
}

export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Workspace",
    items: [
      { title: "Home", to: "/", icon: House },
      { title: brand.records.contact.plural, to: "/contacts", icon: Contact },
      { title: brand.records.issue.plural, to: "/issues", icon: SquareKanban },
      { title: "Assistant", to: "/assistant", icon: Bot },
    ],
  },
  {
    label: "Integrations",
    items: [
      { title: "Integrations", to: "/integrations", icon: Store },
      { title: "Automations", to: "/automations", icon: Workflow },
      { title: "Marketplace", to: "/marketplace", icon: AppWindow },
    ],
  },
];

/** Shown at the bottom of the sidebar. */
export const SETTINGS_NAV: NavItem = {
  title: "Settings",
  to: "/settings",
  icon: Settings,
};

/** The tabs of the Settings area. */
export const SETTINGS_TABS = [
  { title: "Integrations", to: "/settings/integrations" },
  { title: "Import", to: "/settings/import" },
  { title: "Developer", to: "/settings/developer" },
] as const;

/** The nav item for a path, matching nested paths such as `/contacts/:id`. */
export function navItemFor(pathname: string): NavItem | undefined {
  const items = [...NAV_GROUPS.flatMap(({ items }) => items), SETTINGS_NAV];
  return (
    items.find((item) => item.to === pathname) ??
    items.find((item) => item.to !== "/" && pathname.startsWith(`${item.to}/`))
  );
}
