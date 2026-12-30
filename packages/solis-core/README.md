# @prismatic-io/solis-core

Solis is the headless SDK for [Prismatic](https://prismatic.io/docs/). Your app renders the integration marketplace and configuration screens with its own components, and Solis supplies the data and actions behind them.

`solis-core` works with any framework, or without one. If your app uses React, install [`@prismatic-io/solis-react`](https://www.npmjs.com/package/@prismatic-io/solis-react) instead. It includes `solis-core` and provides hooks. To show Prismatic's own screens in an iframe, use [`@prismatic-io/embedded`](https://www.npmjs.com/package/@prismatic-io/embedded).

## Install

```bash
npm install @prismatic-io/solis-core
```

`solis-core` runs only in the browser. If your app uses server-side rendering, create the client in browser code.

## Quick start

Solis authenticates the signed-in user with a JWT that your backend signs. Before you use this example, follow [Embedded authentication](https://prismatic.io/docs/embed/authentication/) to create a signing key and generate tokens.

This example logs the name of each integration on the first page of your marketplace:

```ts
import { createClient, type IntegrationStub } from "@prismatic-io/solis-core";

export async function logIntegrations(token: string) {
  const client = await createClient({
    prismaticUrl: "https://app.prismatic.io",
    jwt: token,
  });

  const page = await client.authenticated!.marketplace.list();
  for (const stub of page.integrations as unknown as IntegrationStub[]) {
    const reader = (await stub.state()).getReader();
    const { value } = await reader.read();
    console.log(value?.name);
    await reader.cancel();
  }

  client.dispose();
}
```

`createClient` connects to Prismatic through a hidden iframe. The client returns **stubs**, which are references to objects in Prismatic such as integrations and instances. A stub's `state()` stream emits the object's current data, then emits again whenever the data changes. This example reads one value and cancels the stream; to keep your UI up to date, continue reading.

In your app, keep the client for as long as the page uses it:

- When you get a new token, call `client.authenticate(newToken)` instead of creating another client.
- When the user leaves the page, call `client.dispose()` to remove the iframe and release the stubs.

## Documentation

- [Headless SDK (Solis) overview](https://prismatic.io/docs/embed/headless/)
- [Install the headless SDK](https://prismatic.io/docs/embed/headless/install/)
- [Build configuration UIs in Angular, Vue, and Svelte](https://prismatic.io/docs/embed/headless/other-frameworks/)
- [Headless configuration for integrations](https://prismatic.io/docs/integrations/headless-configuration/)
- [Angular example app](https://github.com/prismatic-io/embedded/tree/main/examples/angular-app)

## License

[MIT](https://github.com/prismatic-io/embedded/blob/main/LICENSE)
