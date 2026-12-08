/**
 * A stand-in for a Salesforce-like CRM called "Legacy CRM", the app a customer
 * is moving their people out of. A real integration would call the CRM's API
 * with a connection; this one reads bundled sample data, so the example runs
 * without credentials.
 *
 * Each customer's CRM stores people in a different record type. Some use the
 * standard Lead or Contact objects, and some use a custom object, such as
 * Event_Attendee__c, with its own field names.
 */
import { RECORDS } from "./legacy-crm-data";

export type FieldType = "string" | "email" | "phone" | "number";

export interface RecordType {
  /** The API name, such as `Event_Attendee__c`. This is what gets saved. */
  name: string;
  label: string;
  custom: boolean;
}

export interface Field {
  /** The API name, such as `Work_Email__c`. */
  name: string;
  label: string;
  type: FieldType;
}

export type CrmRecord = Record<string, string | number | null>;

export const RECORD_TYPES: RecordType[] = [
  { name: "Lead", label: "Lead", custom: false },
  { name: "Contact", label: "Contact", custom: false },
  { name: "Event_Attendee__c", label: "Event Attendee", custom: true },
];

const FIELDS: Record<string, Field[]> = {
  Lead: [
    { name: "Id", label: "Lead ID", type: "string" },
    { name: "FirstName", label: "First Name", type: "string" },
    { name: "LastName", label: "Last Name", type: "string" },
    { name: "Email", label: "Email", type: "email" },
    { name: "Phone", label: "Phone", type: "phone" },
    { name: "Company", label: "Company", type: "string" },
    { name: "Title", label: "Title", type: "string" },
    { name: "LeadSource", label: "Lead Source", type: "string" },
    { name: "Status", label: "Lead Status", type: "string" },
  ],
  Contact: [
    { name: "Id", label: "Contact ID", type: "string" },
    { name: "FirstName", label: "First Name", type: "string" },
    { name: "LastName", label: "Last Name", type: "string" },
    { name: "Email", label: "Email", type: "email" },
    { name: "Phone", label: "Business Phone", type: "phone" },
    { name: "MobilePhone", label: "Mobile Phone", type: "phone" },
    { name: "AccountName", label: "Account Name", type: "string" },
    { name: "Title", label: "Title", type: "string" },
    { name: "Department", label: "Department", type: "string" },
    { name: "Lifecycle_Stage", label: "Lifecycle Stage", type: "string" },
  ],
  Event_Attendee__c: [
    { name: "Id", label: "Record ID", type: "string" },
    { name: "Full_Name__c", label: "Full Name", type: "string" },
    { name: "Given_Name__c", label: "Given Name", type: "string" },
    { name: "Surname__c", label: "Surname", type: "string" },
    { name: "Work_Email__c", label: "Work Email", type: "email" },
    { name: "Mobile__c", label: "Mobile", type: "phone" },
    { name: "Employer__c", label: "Employer", type: "string" },
    { name: "Job_Role__c", label: "Job Role", type: "string" },
    { name: "Event_Name__c", label: "Event", type: "string" },
    { name: "Registration_Status__c", label: "Registration Status", type: "string" },
  ],
};

/** The record types the customer's CRM offers. */
export const listRecordTypes = (): RecordType[] => RECORD_TYPES;

/** The fields of one record type, or an empty list for a type that doesn't exist. */
export const listFields = (recordType: string): Field[] => FIELDS[recordType] ?? [];

/** Every record of one record type. */
export const listRecords = (recordType: string): CrmRecord[] => RECORDS[recordType] ?? [];
