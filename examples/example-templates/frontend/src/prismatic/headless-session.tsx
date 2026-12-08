import {
  type HostApi,
  PrismaticProvider as SolisProvider,
  usePrismatic,
} from "@prismatic-io/solis-react";
import { EmbedLoading } from "@/prismatic/embed-loading";
import { usePrismaticAuth } from "@/prismatic/prismatic-auth";
import { PrismaticError } from "@/prismatic/prismatic-error";

/**
 * Starts a Solis session for a headless template, and shows its children once
 * the session is ready.
 *
 * Solis (`@prismatic-io/solis-react`) takes the same embedded JWT as the
 * iframe SDK. The token comes from `PrismaticAuthProvider`, which refreshes it
 * before it expires; the Solis provider applies each new token to the live
 * session.
 *
 * Render this inside an element with `position: relative`, which the loading
 * placeholder fills.
 */
export function HeadlessSession({
  host,
  children,
}: {
  /**
   * Capabilities granted to Solis. Pass a module-level object: a new identity
   * restarts the session.
   */
  host?: HostApi;
  children: React.ReactNode;
}) {
  const { token, prismaticUrl, error } = usePrismaticAuth();

  if (error) return <PrismaticError error={error} />;
  if (!token) return <EmbedLoading label="Signing in to Prismatic" />;
  return (
    <SolisProvider
      prismaticUrl={prismaticUrl}
      auth={{ token }}
      {...(host ? { host } : {})}
    >
      <SessionReady>{children}</SessionReady>
    </SolisProvider>
  );
}

function SessionReady({ children }: { children: React.ReactNode }) {
  const session = usePrismatic();
  if (session.status === "error")
    return <PrismaticError error={session.error} />;
  if (session.status === "loading") {
    return <EmbedLoading label="Connecting to Prismatic" />;
  }
  return children;
}
