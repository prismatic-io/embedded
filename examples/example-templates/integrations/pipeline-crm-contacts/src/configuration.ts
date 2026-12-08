import {
  configuration,
  customerActivatedConnection,
  organizationActivatedConnection,
} from "@prismatic-io/spectral";
import { z } from "zod";

/**
 * The shape of the values an instance saves. Pipeline CRM needs nothing from
 * the customer but a connection, so there are no fields, and Acme deploys the
 * integration as soon as the customer connects Pipeline CRM.
 */
export const configurationSchema = z.object({});

export type Configuration = z.infer<typeof configurationSchema>;

/**
 * Names this shape of the configuration. Change it when the schema changes in a
 * way saved values can't satisfy, so `init` can tell which shape a saved value is in.
 */
export const CONFIGURATION_VERSION = "pipeline-crm-contacts-v1";

/**
 * The customer's Pipeline CRM account: a customer-activated OAuth 2.0
 * connection that your organization defines once and each customer authorizes.
 * The stable key must match that connection's stable key in Prismatic.
 */
export const pipelineCrmConnection = customerActivatedConnection({
  stableKey: "pipeline-crm-oauth",
});

/**
 * The customer's Acme account: an org-activated customer connection. Acme's
 * backend sets each customer's values (the API's base URL and the customer's
 * own API key), so customers never see or choose it.
 */
export const acmeConnection = organizationActivatedConnection({ stableKey: "acme-api" });

export const integrationConfiguration = configuration({
  instance: {
    schema: configurationSchema,
    version: CONFIGURATION_VERSION,
    connections: { pipelineCrm: pipelineCrmConnection, acme: acmeConnection },
  },
  init: {
    /** There's nothing to choose, so the configuration is always complete. */
    perform: async () => ({ configuration: {} }),
  },
});

/**
 * Types `context.configuration` and `context.connections` in flow contexts
 * from the configuration above.
 */
declare module "@prismatic-io/spectral" {
  interface IntegrationDefinitionConfiguration extends TIntegrationConfiguration {}
}

type TIntegrationConfiguration = typeof integrationConfiguration;
