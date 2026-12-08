/** Raw Request: call any Acme API endpoint, with the connection's API key added for you. */

import { action } from "@prismatic-io/spectral";
import { inputs as httpInputs, sendRawRequest } from "@prismatic-io/spectral/http";
import { acmeBaseUrl, acmeHeaders } from "../client";
import { connectionInput } from "../inputs";

export const rawRequest = action({
  display: {
    label: "Raw Request",
    description: "Send an HTTP request to any Acme API endpoint. Authentication is added for you.",
  },
  inputs: {
    connection: connectionInput,
    ...httpInputs,
    url: {
      ...httpInputs.url,
      comments:
        "The path after the connection's API base URL. For example, enter /issues to call https://<your Acme host>/api/issues.",
      example: "/issues",
    },
  },
  perform: async (_context, { connection, ...values }) => {
    const { data } = await sendRawRequest(acmeBaseUrl(connection), values, acmeHeaders(connection));
    return { data };
  },
  examplePayload: { data: { ok: true } },
});

export default { rawRequest };
