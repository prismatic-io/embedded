import {
  AppWindow,
  Bot,
  Building2,
  FileInput,
  type LucideIcon,
  MessagesSquare,
  PlugZap,
  Store,
  Workflow,
} from "lucide-react";

/**
 * The integrations the templates look up by name, as the code-native
 * integrations in `../integrations/` define them. If you rename an integration
 * in Prismatic, change it here.
 *
 * Chatter and Pipeline CRM are pretend apps that Acme's backend hosts at
 * `/mock/*`, so demos need no real third-party accounts.
 */
export const INTEGRATIONS = {
  chatterIssueAlerts: {
    name: "Chatter Issue Alerts",
    /** Stable key of the customer-activated connection. */
    connectionKey: "chatter-oauth",
    folder: "integrations/chatter-issue-alerts",
    /** The pretend app the integration connects to, hosted by the backend. */
    app: {
      name: "Chatter",
      url: "/mock/chat",
      icon: MessagesSquare,
      /** The app's own brand color, for its icon. */
      className: "bg-indigo-600 text-white",
    },
  },
  pipelineCrmContacts: {
    name: "Pipeline CRM Contacts",
    connectionKey: "pipeline-crm-oauth",
    folder: "integrations/pipeline-crm-contacts",
    app: {
      name: "Pipeline CRM",
      url: "/mock/crm",
      icon: Building2,
      className: "bg-emerald-600 text-white",
    },
  },
  contactImport: {
    name: "Contact Import",
    folder: "integrations/contact-import",
  },
} as const;

export type IntegrationRef = (typeof INTEGRATIONS)[keyof typeof INTEGRATIONS];

/** An integration that connects to one of the pretend apps. */
export type ConnectedAppRef =
  | typeof INTEGRATIONS.chatterIssueAlerts
  | typeof INTEGRATIONS.pipelineCrmContacts;

export interface TemplateInfo {
  /** This app's id for the template, and its folder in `src/templates/`. */
  id: string;
  /** The template's page in Prismatic's docs gallery. */
  docsId: string;
  title: string;
  path: string;
  summary: string;
  icon: LucideIcon;
}

/** The six gallery templates, in the order the home page lists them. */
export const TEMPLATES = [
  {
    id: "headless-marketplace",
    docsId: "headless-marketplace",
    title: "Integration marketplace",
    path: "/integrations",
    summary:
      "Every integration in your own cards, with setup in your own forms or Prismatic's wizard.",
    icon: Store,
  },
  {
    id: "connect-buttons",
    docsId: "connect-toggles",
    title: "Connect buttons",
    path: "/settings/integrations",
    summary:
      "A settings page with one row per app and a one-click Connect button.",
    icon: PlugZap,
  },
  {
    id: "custom-setup",
    docsId: "custom-setup",
    title: "Custom setup screens",
    path: "/settings/import",
    summary:
      "A record-type picker, field mapper, and live preview, designed by you.",
    icon: FileInput,
  },
  {
    id: "ai-agent-tools",
    docsId: "ai-agent-tools",
    title: "AI agent tools",
    path: "/assistant",
    summary:
      "An AI assistant that can act in your customer's other apps through Prismatic.",
    icon: Bot,
  },
  {
    id: "workflow-builder",
    docsId: "workflow-builder",
    title: "Workflow builder",
    path: "/automations",
    summary:
      "Customers build their own automations with your triggers and actions.",
    icon: Workflow,
  },
  {
    id: "hosted-marketplace",
    docsId: "hosted-marketplace",
    title: "Hosted marketplace",
    path: "/marketplace",
    summary: "Prismatic's ready-made marketplace, themed to match your app.",
    icon: AppWindow,
  },
] as const satisfies readonly TemplateInfo[];

export type TemplateId = (typeof TEMPLATES)[number]["id"];

export function template(id: TemplateId): TemplateInfo {
  return TEMPLATES.find((entry) => entry.id === id) as TemplateInfo;
}

export function docsUrl(info: TemplateInfo): string {
  return `https://prismatic.io/docs/gallery/${info.docsId}/`;
}
