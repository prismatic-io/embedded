import { createBrowserRouter, Navigate } from "react-router";
import { AppShell } from "@/components/app-shell";
import { RequireAuth } from "@/components/auth";
import { NotFound } from "@/components/not-found";
import { SettingsLayout } from "@/components/settings-layout";
import { ContactsPage } from "@/pages/contacts";
import { DeveloperPage } from "@/pages/developer";
import { HomePage } from "@/pages/home";
import { IssuesPage } from "@/pages/issues";
import { LoginPage } from "@/pages/login";

/**
 * Each template page loads on first visit, so the Prismatic SDKs and the AI
 * SDK stay out of the bundle for the login, contacts, and issues pages.
 */
function template<M extends Record<string, React.ComponentType>>(
  load: () => Promise<M>,
  name: keyof M,
) {
  return async () => ({ Component: (await load())[name] });
}

export const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  {
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <HomePage /> },
      { path: "contacts/:id?", element: <ContactsPage /> },
      { path: "issues/:key?", element: <IssuesPage /> },
      {
        path: "integrations",
        lazy: template(
          () => import("@/templates/headless-marketplace/page"),
          "HeadlessMarketplacePage",
        ),
      },
      {
        path: "settings",
        element: <SettingsLayout />,
        children: [
          {
            index: true,
            element: <Navigate to="/settings/integrations" replace />,
          },
          {
            path: "integrations",
            lazy: template(
              () => import("@/templates/connect-buttons/page"),
              "ConnectButtonsPage",
            ),
          },
          {
            path: "import",
            lazy: template(
              () => import("@/templates/custom-setup/page"),
              "CustomSetupPage",
            ),
          },
          { path: "developer", element: <DeveloperPage /> },
        ],
      },
      {
        path: "assistant",
        lazy: template(
          () => import("@/templates/ai-agent-tools/page"),
          "AiAgentToolsPage",
        ),
      },
      {
        path: "automations",
        lazy: template(
          () => import("@/templates/workflow-builder/page"),
          "WorkflowBuilderPage",
        ),
      },
      {
        path: "marketplace",
        lazy: template(
          () => import("@/templates/hosted-marketplace/page"),
          "HostedMarketplacePage",
        ),
      },
      { path: "*", element: <NotFound /> },
    ],
  },
]);
