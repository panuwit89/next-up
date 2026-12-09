import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { getMe, logout as apiLogout } from "../lib/api.js";

const SessionContext = createContext(null);

/**
 * Who is logged in. `status` is "loading" until /api/me answers, then
 * "authed" or "anon". Any API call that gets a 401 flips it to "anon" via the
 * `auth:expired` event, so an expired cookie lands on the login page.
 */
export function SessionProvider({ children }) {
  const [state, setState] = useState({ status: "loading", user: null });

  useEffect(() => {
    const controller = new AbortController();
    getMe(controller.signal)
      .then((user) => setState({ status: "authed", user }))
      .catch((error) => {
        if (error.name !== "AbortError") setState({ status: "anon", user: null });
      });

    const expire = () => setState({ status: "anon", user: null });
    window.addEventListener("auth:expired", expire);
    return () => {
      controller.abort();
      window.removeEventListener("auth:expired", expire);
    };
  }, []);

  const logout = useCallback(async () => {
    await apiLogout().catch(() => {});
    setState({ status: "anon", user: null });
  }, []);

  const value = useMemo(() => ({ ...state, logout }), [state, logout]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  return useContext(SessionContext);
}
