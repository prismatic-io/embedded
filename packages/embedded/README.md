# @prismatic-io/embedded

This SDK shows [Prismatic](https://prismatic.io/docs/)'s integration marketplace, embedded workflow builder, and other customer-facing screens inside your web app, in an iframe or a popover.

To build the marketplace and configuration screens with your own components instead, use the headless SDK, Solis: [`@prismatic-io/solis-react`](https://www.npmjs.com/package/@prismatic-io/solis-react) for React, or [`@prismatic-io/solis-core`](https://www.npmjs.com/package/@prismatic-io/solis-core) for other frameworks.

## Install

```bash
npm install @prismatic-io/embedded
```

## Quick start

The SDK authenticates the signed-in user with a JWT that your backend signs. Before you use this example, follow [Embedded authentication](https://prismatic.io/docs/embed/authentication/) to create a signing key and generate tokens.

```javascript
import prismatic from "@prismatic-io/embedded";

prismatic.init();

// `token` is the JWT your backend signed for this user
await prismatic.authenticate({ token });

prismatic.showMarketplace({ selector: "#integration-marketplace" });
```

The marketplace opens in an iframe inside the element that matches `selector`, so that element must already be on the page. To open it in a popover, pass `{ usePopover: true }` instead.

Call `authenticate` again with a new token before the current one expires. Embedded screens that are already open switch to the new token.

If your organization is outside the default US region or uses a custom domain, pass [`prismaticUrl`](https://prismatic.io/docs/embed/get-started/install-embedded-sdk/#initialize-the-prismatic-client) to `init()`.

## Documentation

- [Install the embedded SDK](https://prismatic.io/docs/embed/get-started/install-embedded-sdk/), including with a script tag
- [Embed the marketplace](https://prismatic.io/docs/embed/marketplace/)
- [Add the embedded workflow builder](https://prismatic.io/docs/embed/workflow-builder/workflow-builder/)
- [Generate types for workflow contexts](https://prismatic.io/docs/embed/workflow-builder/workflow-contexts/#generating-types-from-your-organization) with the `generate-types` command
- [Embed other screens](https://prismatic.io/docs/embed/additional-screens/): dashboard, connections, components, and logs
- [Theming](https://prismatic.io/docs/embed/theming/) and [translations](https://prismatic.io/docs/embed/translations-and-internationalization/)
- [React example app](https://github.com/prismatic-io/embedded/tree/main/examples/example-embedded-app)

If you use an AI coding assistant, the `prismatic-embedded` skill in [prismatic-io/agent-skills](https://github.com/prismatic-io/agent-skills) can guide it through setup.

## License

[MIT](https://github.com/prismatic-io/embedded/blob/main/LICENSE)
