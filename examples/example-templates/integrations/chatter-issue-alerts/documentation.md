# Chatter Issue Alerts

Posts Acme issue alerts to a channel in Chatter, a pretend team chat app that Acme's
backend hosts at `/mock/chat`.

This integration uses headless configuration. After the customer connects Chatter, they
choose a channel, which the `listChannels` server function reads from their workspace,
and the issue events to announce. In Acme, that choice appears right after the customer
clicks **Connect**.

- **Issue Alerts** subscribes its webhook URL to Acme's issue events when the instance is
  deployed, and removes the subscription when the instance is deleted. It checks each
  request's `X-Acme-Signature`, then posts the issue's key, title, status, priority, and a
  link to the chosen channel.
- **Post Chatter Message** is an agentic flow. It lets an AI agent acting for the
  customer, such as Acme's assistant, post to a channel in their workspace.

Connections:

- `chatter-oauth`: a customer-activated OAuth 2.0 connection to Chatter. The integration
  calls Chatter's API with the connection's access token. Chatter runs wherever Acme's
  backend runs, so the integration finds its API from the connection's token URL:
  `https://<host>/mock/chat/oauth/token` means the API is at `https://<host>/mock/chat/api`.
- `acme-api`: an org-activated customer connection to the Acme API. Acme's backend sets
  each customer's base URL and API key, so the customer never enters them.
