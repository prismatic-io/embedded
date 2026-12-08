import definition from "./index";

test("builds an integration definition Prismatic can import", () => {
  expect(definition.codeNativeIntegrationYAML).toContain("isCodeNative: true");
});
