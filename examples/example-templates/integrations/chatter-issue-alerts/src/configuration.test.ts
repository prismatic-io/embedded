import {
  CONFIGURATION_VERSION,
  configurationSchema,
  DEFAULT_EVENTS,
  integrationConfiguration,
} from "./configuration";

describe("configuration init", () => {
  const definition = integrationConfiguration.init;
  if (!definition) throw new Error("Chatter Issue Alerts must define configuration init");
  const init = definition.perform;

  test("asks for a channel on a new instance, and suggests the default events", async () => {
    const proposal = await init({
      configurationVersion: CONFIGURATION_VERSION,
      configuration: {},
    } as never);

    expect(proposal.configuration).toEqual({ channelId: "", events: DEFAULT_EVENTS });
    // The empty channel is not a valid configuration, so the customer has to choose.
    expect(configurationSchema.safeParse(proposal.configuration).success).toBe(false);
    expect(proposal.unresolvedReasons).toEqual([
      "Choose the Chatter channel Acme posts issue alerts to.",
    ]);
  });

  test("preserves a saved configuration", async () => {
    const configuration = {
      channelId: "ch_support",
      channelName: "acme-issues",
      events: ["issue.created", "issue.deleted"],
    };
    const proposal = await init({
      configurationVersion: CONFIGURATION_VERSION,
      configuration,
    } as never);

    expect(proposal.configuration).toEqual(configuration);
    expect(proposal.unresolvedReasons).toEqual([]);
  });

  test("starts over for an unknown configuration version", async () => {
    const proposal = await init({
      configurationVersion: "chatter-issue-alerts-v1",
      configuration: { channelId: "ch_support" },
    } as never);

    expect(proposal.configuration.channelId).toBe("");
  });
});
