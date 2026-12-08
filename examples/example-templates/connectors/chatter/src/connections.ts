/**
 * Chatter's OAuth 2.0 connection (authorization code). Prismatic sends the
 * customer to Chatter's consent page, exchanges the code for tokens at the
 * token URL, and refreshes the access token there when it expires.
 *
 * The org fills in these inputs once, in a customer-activated connection
 * (stable key `chatter-oauth`); customers only click Connect and approve.
 * The API base URL comes from the token URL (see client.ts).
 */

import { OAuth2Type, oauth2Connection } from "@prismatic-io/spectral";

export const chatterOAuth = oauth2Connection({
  key: "chatterOAuth",
  display: {
    label: "Chatter OAuth 2.0",
    description: "Connect a Chatter workspace. You'll sign in to Chatter and approve access.",
  },
  oauth2Type: OAuth2Type.AuthorizationCode,
  inputs: {
    authorizeUrl: {
      label: "Authorize URL",
      type: "string",
      required: true,
      shown: true,
      placeholder: "https://<public URL>/mock/chat/oauth/authorize",
      example: "https://example.trycloudflare.com/mock/chat/oauth/authorize",
      comments:
        "Chatter's OAuth 2.0 authorization URL: your app's public URL followed by /mock/chat/oauth/authorize.",
    },
    tokenUrl: {
      label: "Token URL",
      type: "string",
      required: true,
      shown: true,
      placeholder: "https://<public URL>/mock/chat/oauth/token",
      example: "https://example.trycloudflare.com/mock/chat/oauth/token",
      comments:
        "Chatter's OAuth 2.0 token URL: your app's public URL followed by /mock/chat/oauth/token. The connector calls Chatter's API at the same host, under /mock/chat/api.",
    },
    scopes: {
      label: "Scopes",
      type: "string",
      required: false,
      shown: true,
      default: "channels:read chat:write",
      comments: "Space-separated permissions to request.",
    },
    clientId: {
      label: "Client ID",
      type: "string",
      required: true,
      shown: true,
      default: "acme-demo-client",
      comments:
        "The OAuth client ID Chatter knows your app by. The demo default is acme-demo-client.",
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

export default [chatterOAuth];
