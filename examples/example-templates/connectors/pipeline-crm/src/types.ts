export interface CrmContact {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  company: string | null;
  jobTitle: string | null;
  lifecycleStage: string | null;
  /** Where the record came from, such as "Synced from Acme". Set by Pipeline CRM. */
  source: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Fields a create or update request may send. */
export type CrmContactInput = Partial<
  Pick<
    CrmContact,
    "email" | "firstName" | "lastName" | "phone" | "company" | "jobTitle" | "lifecycleStage"
  >
>;
