import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { apiFetch } from "../lib/api.js";

export type SessionUser = { id: string; email: string; name: string; role: "USER" | "ADMIN" };
export type AuthSession = { user: SessionUser };
type AuthContextValue = {
  session: AuthSession | null;
  ready: boolean;
  setSession: (session: AuthSession) => void;
  signOut: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function initialSession(): AuthSession | null {
  try {
    const user = sessionStorage.getItem("tickora-user");
    return user ? { user: JSON.parse(user) as SessionUser } : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setCurrentSession] = useState<AuthSession | null>(initialSession);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    apiFetch<{ user?: SessionUser }>("/auth/me")
      .then((result) => {
        if (!active) return;
        if (!result?.user) {
          sessionStorage.removeItem("tickora-user");
          setCurrentSession(null);
          return;
        }
        sessionStorage.setItem("tickora-user", JSON.stringify(result.user));
        setCurrentSession({ user: result.user });
      })
      .catch(() => {
        if (!active) return;
        sessionStorage.removeItem("tickora-user");
        setCurrentSession(null);
      })
      .finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, []);
  const value = useMemo<AuthContextValue>(() => ({
    session,
    ready,
    setSession(next) {
      sessionStorage.setItem("tickora-user", JSON.stringify(next.user));
      setCurrentSession(next);
      setReady(true);
    },
    signOut() {
      sessionStorage.removeItem("tickora-user");
      setCurrentSession(null);
    },
  }), [session, ready]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider.");
  return context;
}
