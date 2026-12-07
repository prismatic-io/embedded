import {
  type FakeFrame,
  fakeConnectionState,
  fakeInstanceState,
  installFakeFrame,
} from "@prismatic-io/solis-core/testing";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, test } from "vitest";
import { PrismaticProvider, useUserConfiguration } from "./index.js";

const origin = "https://app.example.com";
const Wrapper = ({ children }: { children: ReactNode }) => (
  <PrismaticProvider prismaticUrl={origin} auth={{ token: "alice" }}>
    {children}
  </PrismaticProvider>
);
let frame: FakeFrame | undefined;
afterEach(() => {
  frame?.restore();
  frame = undefined;
});

const install = () => {
  frame = installFakeFrame({
    origin,
    connections: [fakeConnectionState({ id: "slack-mine", status: "ACTIVE" })],
    instances: [
      fakeInstanceState({
        id: "inst-1",
        integrationId: "int-1",
        deployed: true,
      }),
    ],
    configurations: { "int-1": { schema: { type: "object" } } },
    userConfigurations: {
      "int-1": {
        schema: { type: "object" },
        connectionOptions: () => ({
          user: [{ key: "userLevel.slack", options: ["slack-mine"] }],
        }),
      },
    },
  });
  return frame;
};

const loaded = async () => {
  const hook = renderHook(() => useUserConfiguration("inst-1"), {
    wrapper: Wrapper,
  });
  await waitFor(() => expect(hook.result.current.status).toBe("success"));
  return hook;
};

test("a user configuration lists its own connections, with the linked credential", async () => {
  const fake = install();
  const hook = await loaded();
  const userRequirements = () => {
    const current = hook.result.current;
    if (current.status !== "success") return undefined;
    const { connections } = current.data;
    return connections.status === "success" ? connections.data.user : undefined;
  };
  await waitFor(() => expect(userRequirements()).toBeDefined());
  expect(userRequirements()).toMatchObject([
    { key: "userLevel.slack", selected: null, connection: null },
  ]);
  expect(userRequirements()?.[0]?.options.map(({ id }) => id)).toEqual([
    "slack-mine",
  ]);

  await act(async () => {
    const result = await hook.result.current.actions.save.execute({
      value: {},
      connections: [{ key: "userLevel.slack", id: "slack-mine" }],
    });
    expect(result).toEqual({ status: "success", data: undefined });
  });
  expect(fake.userConfigurationRecords.list()[0]).toMatchObject({
    connections: { "userLevel.slack": "slack-mine" },
  });
  await waitFor(() =>
    expect(userRequirements()?.[0]).toMatchObject({
      selected: "slack-mine",
      connection: { id: "slack-mine", data: { status: "ACTIVE" } },
    }),
  );
});
