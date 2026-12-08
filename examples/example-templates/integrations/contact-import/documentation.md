# Contact Import

Imports people from Legacy CRM, a stand-in for a Salesforce-like CRM, into Acme as contacts.

This integration uses headless configuration. It has no config wizard. Instead, Acme's
import settings page renders its own form, built with `@prismatic-io/solis-react`:

1. Choose the Legacy CRM record type that holds your people: Lead, Contact, or the custom
   `Event_Attendee__c` object. The `listRecordTypes` server function lists them.
2. Map that record type's fields to Acme's contact fields. The `listFields` server
   function lists the fields to choose from.
3. Preview the Acme contact your mapping makes from a sample record, with the
   `getSampleRecord` server function.

The **Import Contacts** flow runs each time the instance is deployed, and whenever you
send a POST request to its webhook URL. It maps each record of the chosen type and creates
an Acme contact for it. It skips records without an email or last name, and emails Acme
already has.

Legacy CRM's data is bundled with the integration, so the customer connects nothing. The
integration calls Acme's API with `acme-api`, an org-activated customer connection whose
values Acme's backend sets for each customer.
