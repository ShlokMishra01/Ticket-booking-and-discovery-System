import { Navigate, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useAuth } from "../state/auth-context.js";

export function ProtectedRoute({ children, admin = false }: { children: ReactNode; admin?: boolean }) {
  const { session, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <div className="empty-state" role="status">Checking your session…</div>;
  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (admin && session.user.role !== "ADMIN") return <Navigate to="/" replace />;
  return children;
}
