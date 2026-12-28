import { createNodeClient } from "../node.js";
import type { ExecutionsApi } from "../protocol/executions.js";
import type { RemoteRuntimeManifest } from "./contract.js";

const options = {
  prismaticUrl: "https://app.example.com",
  trustRemoteCode: true as const,
  session: {
    scope: "tenant:user",
    getAccessToken: async () => "provided-by-host",
  },
};
const client = createNodeClient(options);
const api: ExecutionsApi = client.executions;
const info: Promise<RemoteRuntimeManifest> = client.runtimeInfo();
void api;
void info;

type SDKExports = typeof import("./index.js");
const noBundledFactory: "createExecutionRuntime" extends keyof SDKExports
  ? true
  : false = false;
void noBundledFactory;

const withoutTrust = {
  prismaticUrl: options.prismaticUrl,
  session: options.session,
};
// @ts-expect-error Remote-code trust must be explicit.
createNodeClient(withoutTrust);
// @ts-expect-error Initial contract is read-only.
client.executions.replay({ executionId: "execution" });
