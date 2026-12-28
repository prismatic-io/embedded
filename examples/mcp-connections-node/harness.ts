import {
  AppBridge,
  PostMessageTransport,
} from "@modelcontextprotocol/ext-apps/app-bridge";
import type { CallToolResult } from "@modelcontextprotocol/client";

declare global {
  interface Window {
    hostCallTool(params: {
      name: string;
      arguments?: Record<string, unknown>;
    }): Promise<CallToolResult>;
    hostOpenLink(params: { url: string }): Promise<{ isError?: boolean }>;
    mountApp(html: string, openLinks?: boolean): Promise<void>;
  }
}

window.mountApp = async (html, openLinks = true) => {
  const frame = document.createElement("iframe");
  frame.title = "Connection manager";
  frame.setAttribute("sandbox", "allow-scripts");
  frame.style.cssText = "width:100%;height:850px;border:0";
  document.body.append(frame);
  const bridge = new AppBridge(
    null,
    { name: "restrictive-test-host", version: "1" },
    {
      serverTools: {},
      ...(openLinks ? { openLinks: {} } : {}),
    },
  );
  bridge.oncalltool = (params) => window.hostCallTool(params);
  bridge.onopenlink = (params) => window.hostOpenLink(params);
  const target = frame.contentWindow;
  if (!target) throw new Error("Missing harness frame window.");
  await bridge.connect(new PostMessageTransport(target, target));
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; img-src data:; frame-src blob: data:; base-uri 'none'; form-action 'none'">`;
  frame.srcdoc = html.replace("<head>", `<head>${csp}`);
};
