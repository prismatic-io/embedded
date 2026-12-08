import prismatic from "@prismatic-io/embedded";
import { useTheme } from "next-themes";
import { createContext, use, useEffect, useState } from "react";
import { brand } from "@/brand";
import { api } from "@/lib/api";

/**
 * Signs the person in to Prismatic, for both the embedded SDK
 * (`@prismatic-io/embedded`, which renders Prismatic's screens in an iframe)
 * and Solis (`@prismatic-io/solis-react`, the headless hooks).
 *
 * 1. Ask Acme's backend for a JWT: `GET /api/prismatic/token`. The signing key
 *    stays on the server, so the browser never signs a token.
 * 2. Initialize the embedded SDK, once per page load.
 * 3. Authenticate the SDK with the token.
 * 4. Refresh the token before it expires, and authenticate again.
 *
 * Solis takes the same token: `HeadlessSession` passes it to its provider,
 * which applies each refreshed token to the live session.
 */

/** Refresh this many seconds before the token expires. */
const REFRESH_MARGIN_SECONDS = 60;

let initialized = false;

/** `init` resets the SDK, so call it once. Refreshes call `authenticate`. */
function initializeOnce(prismaticUrl: string, theme: "LIGHT" | "DARK") {
  if (initialized) return;
  prismatic.init({
    prismaticUrl,
    theme,
    // Prismatic's screens load the app's font. Colors come from the custom
    // theme in your Prismatic organization's settings.
    fontConfiguration: { google: { families: [brand.googleFont] } },
  });
  initialized = true;
}

export interface PrismaticAuth {
  /** True after `authenticate` succeeds. Embedded screens need this. */
  authenticated: boolean;
  /** The current JWT. */
  token: string | null;
  prismaticUrl: string;
  /** Set if signing in to Prismatic failed. Show it instead of a screen. */
  error: Error | null;
}

const UNAUTHENTICATED: PrismaticAuth = {
  authenticated: false,
  token: null,
  prismaticUrl: "",
  error: null,
};

const PrismaticAuthContext = createContext<PrismaticAuth | null>(null);

export function PrismaticAuthProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [auth, setAuth] = useState<PrismaticAuth>(UNAUTHENTICATED);
  const { resolvedTheme } = useTheme();
  const theme: "LIGHT" | "DARK" = resolvedTheme === "dark" ? "DARK" : "LIGHT";
  // Read once: the theme of later screens is passed to each `show*` call.
  const [initialTheme] = useState(theme);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const connect = async () => {
      try {
        const { token, expiresIn, prismaticUrl } = await api.prismaticToken();
        initializeOnce(prismaticUrl, initialTheme);
        await prismatic.authenticate({ token });
        if (cancelled) return;
        setAuth({ authenticated: true, token, prismaticUrl, error: null });
        timer = setTimeout(
          connect,
          Math.max(expiresIn - REFRESH_MARGIN_SECONDS, 10) * 1000,
        );
      } catch (error) {
        if (cancelled) return;
        setAuth({
          ...UNAUTHENTICATED,
          error: error instanceof Error ? error : new Error(String(error)),
        });
        // Try again in a while, in case the backend was restarting.
        timer = setTimeout(connect, 30_000);
      }
    };

    connect();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [initialTheme]);

  return <PrismaticAuthContext value={auth}>{children}</PrismaticAuthContext>;
}

/** The Prismatic token and sign-in state. */
export function usePrismaticAuth(): PrismaticAuth {
  const context = use(PrismaticAuthContext);
  if (!context) {
    throw new Error(
      "usePrismaticAuth must be used inside a PrismaticAuthProvider.",
    );
  }
  return context;
}
