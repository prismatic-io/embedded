import type { FeatureName } from "@prismatic-io/solis-core";
import {
  type FakeFrame,
  fakeInstanceState,
  fakeIntegrationState,
  installFakeFrame,
} from "@prismatic-io/solis-core/testing";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, test } from "vitest";
import { PrismaticProvider, useConfiguration } from "./index.js";

const origin = "https://app.example.com";
const Wrapper = ({ children }: { children: ReactNode }) => (
  <PrismaticProvider prismaticUrl={origin} auth={{ token: "jwt-1" }}>
    {children}
  </PrismaticProvider>
);
let frame: FakeFrame | undefined;
afterEach(() => {
  frame?.restore();
  frame = undefined;
});

const definition = { id: "slack-definition", oauth2Type: null };
const FEATURES_BEFORE_DEFINITIONS: FeatureName[] = [
  "authenticatedUser",
  "connections",
  "connections.connect",
  "instances",
  "configuration",
];

test.each([
  { frame: "a current frame", features: undefined },
  {
    frame: "a frame before connections.definitions",
    features: FEATURES_BEFORE_DEFINITIONS,
  },
])("makes a credential from the requirement's definition on $frame", async ({
  features,
}) => {
  frame = installFakeFrame({
    origin,
    ...(features ? { features } : {}),
    integrations: [fakeIntegrationState({ id: "int-1" })],
    instances: [
      fakeInstanceState({
        id: "inst-1",
        integrationId: "int-1",
        deployed: false,
      }),
    ],
    connectionTemplates: {
      [definition.id]: { label: "Slack", oauth2Type: null },
    },
    configurations: {
      "int-1": {
        schema: { type: "object" },
        connectionOptions: () => ({
          init: [{ key: "slack", options: [], template: definition }],
        }),
      },
    },
  });
  const hook = renderHook(() => useConfiguration({ instanceId: "inst-1" }), {
    wrapper: Wrapper,
  });
  const slack = () => {
    const current = hook.result.current;
    if (current.status !== "success") return undefined;
    const { connections } = current.data;
    return connections.status === "success"
      ? connections.data.init[0]
      : undefined;
  };
  await waitFor(() => expect(slack()).toBeDefined());

  let result: unknown;
  await act(async () => {
    result = await slack()?.actions.createConnection.execute({
      label: "Sales",
    });
  });
  expect(result).toMatchObject({ status: "success", data: { label: "Sales" } });
});
