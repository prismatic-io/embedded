import {
  CONFIGURATION_VERSION,
  configurationSchema,
  integrationConfiguration,
} from "./configuration";

describe("configuration init", () => {
  const definition = integrationConfiguration.init;
  if (!definition) throw new Error("Pipeline CRM Contacts must define configuration init");
  const init = definition.perform;

  test("returns a complete, empty configuration", async () => {
    const proposal = await init({
      configurationVersion: CONFIGURATION_VERSION,
      configuration: {},
    } as never);

    expect(proposal.configuration).toEqual({});
    expect(configurationSchema.safeParse(proposal.configuration).success).toBe(true);
  });

  test("needs nothing from a configuration of any version", async () => {
    const proposal = await init({ configurationVersion: null, configuration: {} } as never);
    expect(proposal.configuration).toEqual({});
  });
});
