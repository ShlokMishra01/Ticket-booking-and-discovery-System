import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LogOut, ShieldCheck, UserRound } from "lucide-react";
import { useAuth } from "../../state/auth-context.js";
import { apiFetch } from "../../lib/api.js";

export function ProfilePage() {
  const { session, signOut } = useAuth();
  const navigate = useNavigate();
  const [signOutError, setSignOutError] = useState("");
  if (!session) return null;

  async function onSignOut() {
    try {
      await apiFetch<void>("/auth/logout", { method: "POST" });
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : "Sign out could not be completed.");
      return;
    }
    signOut();
    navigate("/", { replace: true });
  }

  return (
    <>
      <section className="page-title"><span className="eyebrow">Your account</span><h1>Profile</h1><p>Manage your TICKORA sign-in and see your account details.</p></section>
      <section className="profile-card">
        {signOutError && <p className="form-alert" role="alert">{signOutError}</p>}
        <div className="profile-identity"><span className="profile-avatar"><UserRound size={22} /></span><div><h2>{session.user.name}</h2><p>{session.user.email}</p></div></div>
        <div className="profile-row"><span>Account type</span><strong>{session.user.role === "ADMIN" ? <><ShieldCheck size={15} /> Administrator</> : "Customer"}</strong></div>
        <div className="profile-actions"><Link className="button button-quiet" to="/my-tickets">View my tickets</Link><button className="button button-outline" type="button" onClick={() => void onSignOut()}><LogOut size={15} /> Sign out</button></div>
      </section>
    </>
  );
}
