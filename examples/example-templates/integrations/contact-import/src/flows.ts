import { flow } from "@prismatic-io/spectral";
import {
  type AcmeClient,
  type AcmeContactInput,
  acmeClient,
  createContact,
  listContactEmails,
  toAcmeContact,
} from "./acme";
import type { Configuration } from "./configuration";
import { listRecords } from "./legacy-crm";

/**
 * Reads every record of the configured type from Legacy CRM and maps each one
 * to an Acme contact. Kept apart from the flow so it can be tested directly.
 */
export function buildAcmeContacts(configuration: Configuration): AcmeContactInput[] {
  return listRecords(configuration.recordType).map((record) =>
    toAcmeContact(record, configuration.fieldMapping),
  );
}

export interface ImportResult {
  created: string[];
  skipped: { email: string | null; reason: string }[];
}

/**
 * Creates an Acme contact for each mapped record. It skips records without the
 * fields Acme requires, and emails Acme already has, so running it again
 * imports only what's new.
 */
export async function importContacts(
  client: AcmeClient,
  contacts: AcmeContactInput[],
): Promise<ImportResult> {
  const existing = await listContactEmails(client);
  const result: ImportResult = { created: [], skipped: [] };

  for (const contact of contacts) {
    const email = contact.email?.toLowerCase() ?? null;
    if (!email || !contact.lastName) {
      result.skipped.push({ email, reason: "missing email or last name" });
    } else if (existing.has(email)) {
      result.skipped.push({ email, reason: "already in Acme" });
    } else {
      await createContact(client, contact);
      existing.add(email);
      result.created.push(email);
    }
  }
  return result;
}

export const importContactsFlow = flow({
  name: "Import Contacts",
  stableKey: "import-contacts",
  description: "Imports the mapped Legacy CRM records into Acme as contacts",
  /**
   * Starts an import each time the instance is deployed. Deploy functions must
   * finish within 30 seconds and don't receive the saved configuration, so
   * this one only calls the flow's own webhook URL. The import runs as a
   * normal execution of this flow, which you can also start yourself by
   * sending a POST request to the same URL.
   */
  onInstanceDeploy: async (context) => {
    const url = context.webhookUrls[context.flow.name];
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "instance deployed" }),
    });
    context.logger.info(`Started an import of contacts: ${response.status}`);
  },
  /** A plain webhook trigger. Defining it keeps the flow free of component references. */
  onTrigger: async (_context, payload) => ({ payload }),
  onExecution: async (context) => {
    // Typed from the configuration schema and already validated when it was saved.
    const { configuration } = context;
    if (!configuration?.recordType) {
      throw new Error("This instance has no saved configuration.");
    }

    const contacts = buildAcmeContacts(configuration);
    context.logger.info(`Importing ${contacts.length} ${configuration.recordType} records`);
    const client = acmeClient(context.connections?.instance?.acme);
    const result = await importContacts(client, contacts);
    context.logger.info(
      `Created ${result.created.length} contacts; skipped ${result.skipped.length}`,
    );
    return { data: { recordType: configuration.recordType, ...result } };
  },
});

export default [importContactsFlow];
