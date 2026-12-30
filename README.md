<div align="center">
  <img src="https://prismatic.io/favicon-48x48.png" alt="Prismatic" />
  <h1>Prismatic embedded SDKs</h1>
</div>

These TypeScript SDKs let your customers set up and manage [Prismatic](https://prismatic.io/docs/) integrations from inside your web app. You can show Prismatic's integration marketplace and embedded workflow builder in an iframe, or use the headless SDK, Solis, to build the marketplace and configuration screens yourself.

| Package | Use it when |
| --- | --- |
| [`@prismatic-io/embedded`](https://www.npmjs.com/package/@prismatic-io/embedded) | You want Prismatic's hosted screens (marketplace, embedded workflow builder, dashboard, connections, and logs) in an iframe or popover. |
| [`@prismatic-io/solis-react`](https://www.npmjs.com/package/@prismatic-io/solis-react) | You want to build the marketplace and configuration screens with your own React components. |
| [`@prismatic-io/solis-core`](https://www.npmjs.com/package/@prismatic-io/solis-core) | You want to build those screens in another framework, or without one. |

You can use hosted and headless screens in the same app. For a comparison, see [Choosing headless or hosted](https://prismatic.io/docs/embed/#choosing-headless-or-hosted).

## Quick start

All three packages authenticate the signed-in user with a JWT that your backend signs. Before you use the examples below, follow [Embedded authentication](https://prismatic.io/docs/embed/authentication/) to create a signing key and generate tokens.

### Hosted screens

```bash
npm install @prismatic-io/embedded
```

```javascript
import prismatic from "@prismatic-io/embedded";

prismatic.init();

// `token` is the JWT your backend signed for this user
await prismatic.authenticate({ token });

prismatic.showMarketplace({ selector: "#integration-marketplace" });
```

The marketplace opens in an iframe inside the element that matches `selector`, so that element must already be on the page.

To show the embedded workflow builder instead, call [`prismatic.showWorkflows()`](https://prismatic.io/docs/embed/workflow-builder/workflow-builder/). It's disabled for all customers by default, so enable it for the customer first.

If your organization is outside the default US region or uses a custom domain, pass [`prismaticUrl`](https://prismatic.io/docs/embed/get-started/install-embedded-sdk/#initialize-the-prismatic-client) to `init()`.

### Headless (Solis)

```bash
npm install @prismatic-io/solis-react
```

This example lists the first page of integrations in your marketplace by name:

```tsx
import { PrismaticProvider, useMarketplace } from "@prismatic-io/solis-react";

export const Integrations = ({ token }: { token: string }) => (
  <PrismaticProvider prismaticUrl="https://app.prismatic.io" auth={{ token }}>
    <Marketplace />
  </PrismaticProvider>
);

const Marketplace = () => {
  const marketplace = useMarketplace({});
  if (marketplace.status === "loading") return <p>Loading…</p>;
  if (marketplace.status === "error") return <p>{marketplace.error.message}</p>;
  return (
    <ul>
      {marketplace.data.items.map((item) => (
        <li key={item.id}>{item.status === "success" ? item.data.name : item.status}</li>
      ))}
    </ul>
  );
};
```

The [`solis-react` README](https://github.com/prismatic-io/embedded/blob/main/packages/solis-react/README.md) describes every hook. If you don't use React, see [Building configuration UIs in Angular, Vue, and Svelte](https://prismatic.io/docs/embed/headless/other-frameworks/).

## Documentation

- [Embedding overview](https://prismatic.io/docs/embed/)
- [Install the embedded SDK](https://prismatic.io/docs/embed/get-started/install-embedded-sdk/)
- [Embed the marketplace](https://prismatic.io/docs/embed/marketplace/)
- [Add the embedded workflow builder](https://prismatic.io/docs/embed/workflow-builder/workflow-builder/)
- [Embed other screens](https://prismatic.io/docs/embed/additional-screens/): dashboard, connections, components, and logs
- [Theming](https://prismatic.io/docs/embed/theming/) and [translations](https://prismatic.io/docs/embed/translations-and-internationalization/)
- [Headless SDK (Solis) overview](https://prismatic.io/docs/embed/headless/), [installation](https://prismatic.io/docs/embed/headless/install/), and [React guide](https://prismatic.io/docs/embed/headless/react/)

## Examples

- [React example app](https://github.com/prismatic-io/embedded/tree/main/examples/example-embedded-app): hosted screens, headless configuration, one-click connect, and workflow contexts
- [Angular example app](https://github.com/prismatic-io/embedded/tree/main/examples/angular-app): hosted marketplace and a headless marketplace built on `solis-core`

## AI coding assistants

If you use an AI coding assistant, the `prismatic-embedded` skill can guide it through authentication, embedded SDK setup, and theming. Install it from [prismatic-io/agent-skills](https://github.com/prismatic-io/agent-skills):

```bash
npx skills add prismatic-io/agent-skills
```

For the other available skills, see the [agent skills docs](https://prismatic.io/docs/agent-skills/).

## Local development

The three packages are in `packages/`, in one Bun workspace. [mise](https://mise.jdx.dev/) installs the pinned tool versions and runs the tasks in [`mise.toml`](https://github.com/prismatic-io/embedded/blob/main/mise.toml):

```bash
mise install          # install Bun and Node.js
mise run install      # install dependencies
mise run build        # build every package
mise run test         # test @prismatic-io/embedded
mise run test:solis   # test the Solis packages
```

## License

This repository is [MIT licensed](https://github.com/prismatic-io/embedded/blob/main/LICENSE).
