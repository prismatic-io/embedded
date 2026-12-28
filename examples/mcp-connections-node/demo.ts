import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { startFixture } from "./fixture.js";
import { createConfiguredClient, createServer } from "./server.js";

const fixture = await startFixture();
Object.assign(process.env, fixture.env);
const client = createConfiguredClient();
const server = createServer(client);
server.server.onclose = () => {
  client.dispose();
  void fixture.close();
};
await server.connect(new StdioServerTransport());
