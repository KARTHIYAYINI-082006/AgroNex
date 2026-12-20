import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, tokenStore } from "./api";
import { hasSavedLang, setLang, type Lang } from "./i18n";

export type Role = "owner" | "staff" | "operator" | "mechanic";
export type User = {
  id: number; name: string; phone: string; email: string | null; role: Role;
  preferred_language: Lang; hourly_pay_rate: string; home_village_id: number | null; active: boolean;
};

type AuthCtx = {
  user: User | null;
  loading: boolean;
  login: (login: string, password: string, role?: Role) => Promise<User>;
  loginWithGoogle: (idToken: string, role?: Role) => Promise<User>;
  logout: () => void;
};

const Ctx = React.createContext<AuthCtx | null>(null);

/** Google sign-in is offered only when the Firebase web config is present. */
export const googleEnabled = !!import.meta.env.VITE_FIREBASE_API_KEY;

export const homeFor = (role: Role) =>
  ({ owner: "/app/dashboard", staff: "/app/requests", operator: "/op", mechanic: "/mech" })[role];

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  const [token, setToken] = React.useState(tokenStore.get());
  const me = useQuery({
    queryKey: ["me", token],
    queryFn: () => api<User>("/auth/me"),
    enabled: !!token,
    staleTime: 5 * 60_000,
    retry: false,
  });

  React.useEffect(() => {
    // The user's saved preference wins after login (synced to users.preferred_language).
    if (me.data) setLang(me.data.preferred_language, true);
  }, [me.data]);

  const startSession = React.useCallback(async (path: string, body: unknown) => {
    const res = await api<{ access_token: string; user: User }>(path, { body });
    tokenStore.set(res.access_token);
    qc.setQueryData(["me", res.access_token], res.user);
    setToken(res.access_token);
    return res.user;
  }, [qc]);
  const login = React.useCallback((loginId: string, password: string, role?: Role) =>
    startSession("/auth/login", { login: loginId, password, role }), [startSession]);
  const loginWithGoogle = React.useCallback((idToken: string, role?: Role) =>
    startSession("/auth/google", { id_token: idToken, role }), [startSession]);

  const logout = React.useCallback(() => {
    tokenStore.clear();
    qc.clear();
    setToken(null);
  }, [qc]);

  const value = React.useMemo<AuthCtx>(() => ({
    user: token ? me.data ?? null : null,
    loading: !!token && me.isLoading,
    login,
    loginWithGoogle,
    logout,
  }), [token, me.data, me.isLoading, login, loginWithGoogle, logout]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = React.useContext(Ctx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}

/** Change UI language and persist it on the server for logged-in users. */
export async function changeLanguage(lng: Lang, loggedIn: boolean) {
  setLang(lng);
  if (loggedIn) {
    try { await api("/auth/me/language", { method: "PATCH", body: { preferred_language: lng } }); } catch { /* offline: keep local */ }
  }
}

export { hasSavedLang };
