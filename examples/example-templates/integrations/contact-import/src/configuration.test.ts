import {
  CONFIGURATION_VERSION,
  configurationSchema,
  getSampleRecordFunction,
  integrationConfiguration,
  listFieldsFunction,
  listRecordTypesFunction,
} from "./configuration";

describe("configuration init", () => {
  const definition = integrationConfiguration.init;
  if (!definition) throw new Error("Contact Import must define configuration init");
  const init = definition.perform;

  test("suggests a complete mapping for a new instance", async () => {
    const proposal = await init({
      configurationVersion: CONFIGURATION_VERSION,
      configuration: {},
    } as never);

    expect(proposal.configuration.recordType).toBe("Lead");
    expect(proposal.configuration.fieldMapping).toMatchObject({
      email: "Email",
      lastName: "LastName",
      status: "Status",
    });
    expect(configurationSchema.safeParse(proposal.configuration).success).toBe(true);
    expect(proposal.unresolvedReasons).toEqual([]);
  });

  test("preserves valid saved configuration", async () => {
    const configuration = {
      recordType: "Event_Attendee__c",
      fieldMapping: { email: "Work_Email__c", lastName: "Surname__c" },
    };
    const proposal = await init({
      configurationVersion: CONFIGURATION_VERSION,
      configuration,
    } as never);

    expect(proposal.configuration).toEqual(configuration);
    expect(proposal.unresolvedReasons).toEqual([]);
  });

  test("explains an unknown configuration version", async () => {
    const proposal = await init({
      configurationVersion: "old-version",
      configuration: {},
    } as never);

    expect(proposal.configuration.recordType).toBe("Lead");
    expect(proposal.unresolvedReasons).toEqual([
      'Saved configuration version "old-version" is unknown. Review the suggested values.',
    ]);
  });
});

describe("server functions", () => {
  test("listRecordTypes includes the custom record type", async () => {
    const types = await listRecordTypesFunction.perform({} as never, {});
    expect(types).toContainEqual({
      name: "Event_Attendee__c",
      label: "Event Attendee",
      custom: true,
    });
  });

  test("listFields returns the fields of a record type", async () => {
    const fields = await listFieldsFunction.perform({} as never, { recordType: "Contact" });
    expect(fields.map(({ name }) => name)).toContain("AccountName");
  });

  test("getSampleRecord previews an unsaved mapping", async () => {
    const preview = await getSampleRecordFunction.perform({} as never, {
      recordType: "Lead",
      fieldMapping: { email: "Email", lastName: "LastName", status: "Status" },
    });
    expect(preview.record?.Id).toBe("00Q8d00000L0001");
    expect(preview.acmeContact).toEqual({
      email: preview.record?.Email,
      lastName: preview.record?.LastName,
      status: "lead",
    });
  });

  test("getSampleRecord returns no record for an unknown type", async () => {
    const preview = await getSampleRecordFunction.perform({} as never, { recordType: "Nope" });
    expect(preview).toEqual({ record: null, acmeContact: {} });
  });
});
