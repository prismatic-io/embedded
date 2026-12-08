/**
 * The Acme API connection: the API base URL and an Acme API key (`acme_tk_...`).
 * The key belongs to one Acme account, so Acme knows whose data to use.
 *
 * In the example app, customers never type these. Prismatic gets them from an
 * organization-activated customer connection (stable key `acme-api`) built on
 * this connection. Acme's backend sets each customer's base URL and API key
 * when it provisions the customer in Prismatic.
 */

import { connection } from "@prismatic-io/spectral";

export const acmeConnection = connection({
  key: "acmeConnection",
  display: {
    label: "Acme API",
    description: "Connect to your Acme account with its API base URL and an API key.",
  },
  inputs: {
    baseUrl: {
      label: "API Base URL",
      type: "string",
      required: true,
      example: "https://acme.example.com/api",
      comments:
        "The Acme API base URL, ending in /api. Find it on the Developer tab of Acme's settings. Prismatic calls it from the cloud, so it must be publicly reachable.",
    },
    apiKey: {
      label: "API Key",
      type: "password",
      required: true,
      example: "acme_tk_...",
      comments: "Your Acme API key (acme_tk_...), from the Developer tab of Acme's settings.",
    },
  },
});

export default [acmeConnection];
