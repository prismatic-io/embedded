// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  authenticate,
  configureInstance,
  dispose,
  editInstanceConfiguration,
  editUserLevelConfiguration,
  init,
  showComponent,
  showComponents,
  showConnections,
  showDashboard,
  showDesigner,
  showIntegrations,
  showLogs,
  showMarketplace,
  showWorkflow,
  showWorkflows,
} from "../lib";
import stateService from "../state";
import { EMBEDDED_IFRAME_ID, EMBEDDED_IFRAME_PRELOAD_ID } from "./iframe";

const PRISMATIC_URL = "https://app.example.com";
const SELECTOR = "#screen";

const ready = (prismaticUrl = PRISMATIC_URL) => {
  init({ prismaticUrl });

  // Stand in for authenticate(), which these assertions do not exercise.
  const state = stateService.getStateCopy();
  state.jwt = "test-jwt";
  state.embeddedDesignerEnabled = true;
  stateService.setState(state);

  document.body.insertAdjacentHTML(
    "beforeend",
    `<div id="${SELECTOR.slice(1)}"></div>`,
  );
};

const srcOf = (id: string) =>
  (document.getElementById(id) as HTMLIFrameElement | null)?.getAttribute(
    "src",
  ) ?? "";

afterEach(() => {
  dispose();
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("preload iframe", () => {
  it("loads the preload page under /embed/", () => {
    init({ prismaticUrl: PRISMATIC_URL });

    expect(srcOf(EMBEDDED_IFRAME_PRELOAD_ID)).toBe(
      `${PRISMATIC_URL}/embed/preload/`,
    );
  });

  it("puts exactly one slash after a prismaticUrl that ends with a slash", () => {
    init({ prismaticUrl: `${PRISMATIC_URL}/` });

    expect(srcOf(EMBEDDED_IFRAME_PRELOAD_ID)).toBe(
      `${PRISMATIC_URL}/embed/preload/`,
    );
  });
});

describe("screen iframes", () => {
  const screens: [string, () => void, string, Record<string, string>][] = [
    [
      "showMarketplace",
      () => showMarketplace({ selector: SELECTOR }),
      "/embed/integration-marketplace/",
      {},
    ],
    [
      "configureInstance by integrationName",
      () =>
        configureInstance({
          integrationName: "Salesforce",
          skipRedirectOnRemove: true,
          selector: SELECTOR,
        }),
      "/embed/find-integration-marketplace/",
      { integrationName: "Salesforce", skipRedirectOnRemove: "true" },
    ],
    [
      "configureInstance by integrationId",
      () =>
        configureInstance({
          integrationId: "SW50ZWdyYXRpb246MQ==",
          skipRedirectOnRemove: false,
          selector: SELECTOR,
        }),
      "/embed/find-integration-marketplace/",
      { integrationId: "SW50ZWdyYXRpb246MQ==" },
    ],
    [
      "configureInstance by instanceId",
      () =>
        configureInstance({
          instanceId: "SW5zdGFuY2U6MQ==",
          skipRedirectOnRemove: false,
          selector: SELECTOR,
        }),
      "/embed/find-integration-marketplace/",
      { instanceId: "SW5zdGFuY2U6MQ==" },
    ],
    [
      "editInstanceConfiguration",
      () =>
        editInstanceConfiguration({
          instanceId: "SW5zdGFuY2U6MQ==",
          selector: SELECTOR,
        }),
      "/embed/configure-instance/SW5zdGFuY2U6MQ==/",
      { reconfigure: "true" },
    ],
    [
      "editUserLevelConfiguration",
      () =>
        editUserLevelConfiguration({
          instanceId: "SW5zdGFuY2U6MQ==",
          selector: SELECTOR,
        }),
      "/embed/configure-instance/SW5zdGFuY2U6MQ==/",
      { reconfigure: "true", userLevelConfigured: "true" },
    ],
    [
      "showConnections",
      () => showConnections({ selector: SELECTOR }),
      "/embed/customer-connections/",
      {},
    ],
    [
      "showWorkflows",
      () => showWorkflows({ selector: SELECTOR }),
      "/embed/workflows/",
      {},
    ],
    [
      "showWorkflow",
      () =>
        showWorkflow({ workflowId: "V29ya2Zsb3c6MQ==", selector: SELECTOR }),
      "/embed/builder/V29ya2Zsb3c6MQ==/",
      {},
    ],
    [
      "showDashboard",
      () => showDashboard({ selector: SELECTOR }),
      "/embed/dashboard/",
      {},
    ],
    [
      "showDesigner",
      () =>
        showDesigner({
          integrationId: "SW50ZWdyYXRpb246MQ==",
          selector: SELECTOR,
        }),
      "/embed/integrations/SW50ZWdyYXRpb246MQ==/",
      {},
    ],
    [
      "showIntegrations",
      () => showIntegrations({ selector: SELECTOR }),
      "/embed/integrations/",
      {},
    ],
    [
      "showComponents",
      () => showComponents({ selector: SELECTOR }),
      "/embed/components/",
      {},
    ],
    [
      "showComponent",
      () =>
        showComponent({ componentId: "Q29tcG9uZW50OjE=", selector: SELECTOR }),
      "/embed/components/Q29tcG9uZW50OjE=/",
      {},
    ],
    ["showLogs", () => showLogs({ selector: SELECTOR }), "/embed/logs/", {}],
  ];

  it.each(
    screens,
  )("%s loads its page under /embed/", (_, show, path, params) => {
    ready();
    show();

    const src = srcOf(EMBEDDED_IFRAME_ID);
    const url = new URL(src);

    expect(src.startsWith(`${PRISMATIC_URL}${path}?`)).toBe(true);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      ...params,
      embed: "true",
    });
  });

  it("puts exactly one slash after a prismaticUrl that ends with a slash", () => {
    ready(`${PRISMATIC_URL}/`);
    showMarketplace({ selector: SELECTOR });

    expect(srcOf(EMBEDDED_IFRAME_ID).split("?")[0]).toBe(
      `${PRISMATIC_URL}/embed/integration-marketplace/`,
    );
  });
});

describe("backend requests", () => {
  it("authenticate posts to /embedded/authenticate, not under /embed/", async () => {
    const fetchMock = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            data: {
              authenticatedUser: { customer: { allowEmbeddedDesigner: false } },
            },
          }),
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    init({ prismaticUrl: `${PRISMATIC_URL}/` });

    await authenticate({ token: "test-jwt" });

    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      `${PRISMATIC_URL}/embedded/authenticate`,
      `${PRISMATIC_URL}/api`,
    ]);
  });
});
