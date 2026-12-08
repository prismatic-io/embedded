import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, use, useEffect } from "react";
import { Navigate, useLocation } from "react-router";
import { FullPageMessage } from "@/components/full-page-message";
import { ApiError, api, type Me, setUnauthorizedHandler } from "@/lib/api";

export const ME_QUERY_KEY = ["me"] as const;

/** The signed-in person and their tenant, or `null` when signed out. */
export function useMeQuery() {
  return useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: async (): Promise<Me | null> => {
      try {
        return await api.me();
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: Number.POSITIVE_INFINITY,
  });
}

const MeContext = createContext<Me | null>(null);

/** The signed-in person and their tenant. Use inside `RequireAuth`. */
export function useMe(): Me {
  const me = use(MeContext);
  if (!me) throw new Error("useMe must be used inside RequireAuth.");
  return me;
}

/** Shows its children to a signed-in person, and sends anyone else to log in. */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const me = useMeQuery();
  const location = useLocation();
  const queryClient = useQueryClient();

  // A 401 from any request means the session ended.
  useEffect(() => {
    setUnauthorizedHandler(() => queryClient.setQueryData(ME_QUERY_KEY, null));
    return () => setUnauthorizedHandler(null);
  }, [queryClient]);

  if (me.isPending) {
    return <FullPageMessage loading title="Loading" />;
  }
  if (me.isError) {
    return (
      <FullPageMessage
        title="Can't reach the Acme API"
        description={me.error.message}
        action={{ label: "Try again", onClick: () => me.refetch() }}
      />
    );
  }
  if (!me.data) {
    const next = location.pathname + location.search;
    return (
      <Navigate
        to={next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`}
        replace
      />
    );
  }
  return <MeContext value={me.data}>{children}</MeContext>;
}

/**
 * Logs out and reloads the page, which also resets Prismatic's embedded SDK
 * and Solis session for the next person.
 */
export async function logout() {
  try {
    await api.auth.logout();
  } finally {
    window.location.assign("/login");
  }
}
