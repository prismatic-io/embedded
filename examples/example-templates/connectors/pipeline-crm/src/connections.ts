/**
 * Pipeline CRM's OAuth 2.0 connection (authorization code). Prismatic sends the
 * customer to Pipeline CRM's consent page, exchanges the code for tokens at the
 * token URL, and refreshes the access token there when it expires.
 *
 * The org fills in these inputs once, in a customer-activated connection
 * (stable key `pipeline-crm-oauth`); customers only click Connect and approve.
 * The API base URL comes from the token URL (see client.ts).
 */

import { OAuth2Type, oauth2Connection } from "@prismatic-io/spectral";

export const pipelineCrmOAuth = oauth2Connection({
  key: "pipelineCrmOAuth",
  display: {
    label: "Pipeline CRM OAuth 2.0",
    description:
      "Connect a Pipeline CRM workspace. You'll sign in to Pipeline CRM and approve access.",
  },
  oauth2Type: OAuth2Type.AuthorizationCode,
  inputs: {
    authorizeUrl: {
      label: "Authorize URL",
      type: "string",
      required: true,
      shown: true,
      placeholder: "https://<public URL>/mock/crm/oauth/authorize",
      example: "https://example.trycloudflare.com/mock/crm/oauth/authorize",
      comments:
        "Pipeline CRM's OAuth 2.0 authorization URL: your app's public URL followed by /mock/crm/oauth/authorize.",
    },
    tokenUrl: {
      label: "Token URL",
      type: "string",
      required: true,
      shown: true,
      placeholder: "https://<public URL>/mock/crm/oauth/token",
      example: "https://example.trycloudflare.com/mock/crm/oauth/token",
      comments:
        "Pipeline CRM's OAuth 2.0 token URL: your app's public URL followed by /mock/crm/oauth/token. The connector calls Pipeline CRM's API at the same host, under /mock/crm/api.",
    },
    scopes: {
      label: "Scopes",
      type: "string",
      required: false,
      shown: true,
      default: "contacts:read contacts:write",
      comments: "Space-separated permissions to request.",
    },
    clientId: {
      label: "Client ID",
      type: "string",
      required: true,
      shown: true,
      default: "acme-demo-client",
      comments:
        "The OAuth client ID Pipeline CRM knows your app by. The demo default is acme-demo-client.",
    },
    clientSecret: {
      label: "Client Secret",
      type: "password",
      required: true,
      shown: true,
      default: "acme-demo-secret",
      comments: "The OAuth client secret. The demo default is acme-demo-secret.",
    },
  },
});

export default [pipelineCrmOAuth];
