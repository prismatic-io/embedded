# Pipeline CRM Contacts

Creates and updates contacts in Pipeline CRM, a pretend sales CRM that Acme's backend
hosts at `/mock/crm`, from Acme contacts.

This integration uses headless configuration, and needs nothing from the customer except
a Pipeline CRM connection. Its configuration has no fields, so Acme deploys it as soon as
the customer authorizes Pipeline CRM: one click on **Connect**.

- **Sync Contacts to Pipeline CRM** subscribes its webhook URL to Acme's
  `contact.created` and `contact.updated` events when the instance is deployed, and
  removes the subscription when the instance is deleted. It checks each request's
  `X-Acme-Signature`, then creates or updates the Pipeline CRM contact with the same email.
- **Search Pipeline CRM Contacts** is an agentic flow. It lets an AI agent acting for the
  customer, such as Acme's assistant, search their Pipeline CRM contacts.

Connections:

- `pipeline-crm-oauth`: a customer-activated OAuth 2.0 connection to Pipeline CRM. The
  integration calls Pipeline CRM's API with the connection's access token. Pipeline CRM
  runs wherever Acme's backend runs, so the integration finds its API from the
  connection's token URL: `https://<host>/mock/crm/oauth/token` means the API is at
  `https://<host>/mock/crm/api`.
- `acme-api`: an org-activated customer connection to the Acme API. Acme's backend sets
  each customer's base URL and API key, so the customer never enters them.
