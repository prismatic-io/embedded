import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useApp } from "@modelcontextprotocol/ext-apps/react";
import { listSchema, type ConnectionSummary } from "./schema";
import "./style.css";

const App = () => {
  const { app, error } = useApp({
    appInfo: { name: "Solis connections", version: "0.1.0" },
    capabilities: {},
  });
  const [items, setItems] = useState<ConnectionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState("");
  const [pending, setPending] = useState<string>();
  const [notice, setNotice] = useState("");
  const [truncated, setTruncated] = useState(false);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    if (!app) return;
    setLoading(true);
    setFailure("");
    try {
      const result = await app.callServerTool({
        name: "list_connections",
        arguments: {},
      });
      const parsed = listSchema.safeParse(result._meta?.connections);
      if (!alive.current) return;
      if (result.isError || !parsed.success) throw new Error("read");
      setItems(parsed.data.items);
      setTruncated(parsed.data.truncated);
    } catch {
      if (alive.current)
        setFailure(
          "We couldn't load your connections. Check the server session and try again.",
        );
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [app]);

  useEffect(() => {
    alive.current = true;
    void refresh();
    return () => {
      alive.current = false;
    };
  }, [refresh]);

  const connect = async (id: string) => {
    if (!app) return;
    if (!app.getHostCapabilities()?.openLinks) {
      setFailure(
        "This host cannot open authorization links. Use a host with MCP Apps openLink support.",
      );
      return;
    }
    setPending(id);
    setFailure("");
    setNotice("");
    try {
      const result = await app.callServerTool({
        name: "authorize_connection",
        arguments: { id },
      });
      const url = result._meta?.authorizationUrl;
      if (
        result.isError ||
        typeof url !== "string" ||
        new URL(url).protocol !== "https:"
      )
        throw new Error("authorize");
      if (!alive.current) return;
      const opened = await app.openLink({ url });
      if (opened.isError) throw new Error("open");
      if (alive.current)
        setNotice(
          "Finish authorization in your browser, then refresh to check the connection.",
        );
    } catch {
      if (alive.current)
        setFailure(
          "Authorization couldn't be opened. Refresh to check eligibility, then try again.",
        );
    } finally {
      if (alive.current) setPending(undefined);
    }
  };

  const active = items.filter(({ status }) => status === "ACTIVE").length;
  return (
    <main>
      <header>
        <div className="brand">
          <span className="spark">✳</span> SOLIS{" "}
          <span className="tag">CONNECTIONS</span>
        </div>
        <span className="secure">↗ Secure authorization</span>
      </header>
      <div className="intro">
        <div>
          <p className="eyebrow">YOUR INTEGRATION WORKSPACE</p>
          <h1>Connect your accounts</h1>
          <p className="subtitle">
            Your tools, working together. Authorize securely in your browser.
          </p>
        </div>
        <button
          type="button"
          className="refresh"
          onClick={() => void refresh()}
          disabled={loading || Boolean(pending)}
        >
          {loading ? "Refreshing…" : "↻ Refresh"}
        </button>
      </div>
      <div className="stats">
        <strong>{active}</strong> connected <span>·</span> {items.length}{" "}
        available <span className="server">Server-managed session</span>
      </div>
      {(error || failure) && (
        <div role="alert" className="alert">
          {failure || "The chat host bridge could not connect."}
        </div>
      )}
      {notice && (
        <div role="status" className="notice">
          {notice}
        </div>
      )}
      {loading && items.length === 0 ? (
        <div className="empty" role="status">
          Loading your connections…
        </div>
      ) : (
        <div className="connections">
          {items.map((item) => (
            <article key={item.id}>
              <div className="icon" aria-hidden="true">
                {item.component.slice(0, 1).toUpperCase()}
              </div>
              <div className="details">
                <h2>{item.label}</h2>
                <p>{item.component}</p>
                <span
                  className={`status ${item.status === "ACTIVE" ? "active" : ""}`}
                >
                  ●{" "}
                  {item.status === "ACTIVE"
                    ? "Connected"
                    : item.status === "PENDING"
                      ? "Not connected"
                      : item.status.toLowerCase()}
                </span>
              </div>
              <div className="action">
                <button
                  type="button"
                  disabled={!item.connect.allowed || Boolean(pending)}
                  onClick={() => void connect(item.id)}
                >
                  {pending === item.id
                    ? "Opening…"
                    : item.status === "ACTIVE"
                      ? "Connected ✓"
                      : "Connect ↗"}
                </button>
                {!item.connect.allowed && item.status !== "ACTIVE" && (
                  <small>
                    {item.connect.reason?.replaceAll("_", " ").toLowerCase()}
                  </small>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {!loading && !failure && items.length === 0 && (
        <div className="empty">
          No connections available. Create an existing customer or personal
          connection in Prismatic first.
        </div>
      )}
      {truncated && (
        <p className="notice">Showing the first 100 connections.</p>
      )}
      <footer>
        <span>
          ◇ Credentials stay on the server. Never paste them into chat.
        </span>
        <span>Powered by Solis</span>
      </footer>
    </main>
  );
};

const root = document.getElementById("root");
if (!root) throw new Error("Missing app root.");
createRoot(root).render(<App />);
