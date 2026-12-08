import { Outlet } from "react-router";
import { AppHeader } from "@/components/app-header";
import { AppSidebar } from "@/components/app-sidebar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { PrismaticAuthProvider } from "@/prismatic/prismatic-auth";

/** The signed-in layout: sidebar, header, and the current page. */
export function AppShell() {
  return (
    <PrismaticAuthProvider>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset className="h-svh overflow-hidden">
          <AppHeader />
          <Outlet />
        </SidebarInset>
      </SidebarProvider>
    </PrismaticAuthProvider>
  );
}
