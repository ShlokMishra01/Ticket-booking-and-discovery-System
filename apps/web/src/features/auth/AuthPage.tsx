import { zodResolver } from "@hookform/resolvers/zod";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { useForm, type FieldErrors } from "react-hook-form";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { ArrowRight, LockKeyhole, MapPinned, Ticket } from "lucide-react";
import { apiFetch, jsonBody } from "../../lib/api.js";
import { useAuth, type AuthSession } from "../../state/auth-context.js";

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
});
const registerSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(120),
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(12, "Use at least 12 characters.").max(128),
});
type LoginInput = z.infer<typeof loginSchema>;
type RegisterInput = z.infer<typeof registerSchema>;

const OAUTH_ERRORS: Record<string, string> = {
  google_not_configured: "Google Sign-In is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env on the server.",
  google_auth_failed: "Google sign-in could not be completed. Please try again.",
  google_unverified_email: "Your Google account email is not verified.",
};

export function AuthPage({ mode }: { mode: "login" | "register" }) {
  const isRegister = mode === "register";
  const { session, ready, setSession } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [formError, setFormError] = useState("");
  const [googleEnabled, setGoogleEnabled] = useState<boolean | null>(null);
  const nextPath = safeNextPath(searchParams.get("next"));
  const oauthError = searchParams.get("error");
  const loginForm = useForm<LoginInput>({ resolver: zodResolver(loginSchema) });
  const registerForm = useForm<RegisterInput>({ resolver: zodResolver(registerSchema) });

  useEffect(() => {
    setFormError(oauthError ? (OAUTH_ERRORS[oauthError] ?? "Authentication failed.") : "");
    loginForm.clearErrors();
    registerForm.clearErrors();
  }, [mode, oauthError]);

  useEffect(() => {
    let active = true;
    apiFetch<{ enabled: boolean }>("/auth/google/config")
      .then((res) => { if (active) setGoogleEnabled(res.enabled); })
      .catch(() => { if (active) setGoogleEnabled(false); });
    return () => { active = false; };
  }, []);

  if (session && !ready) return <div className="empty-state" role="status">Checking your session…</div>;
  if (session) return <Navigate to={nextPath} replace />;

  function onInvalid(_errors: FieldErrors<LoginInput | RegisterInput>) {
    setFormError("Please check the highlighted fields below.");
  }

  function handleGoogleClick() {
    if (googleEnabled) {
      window.location.assign(`/api/auth/google?next=${encodeURIComponent(nextPath)}`);
      return;
    }
    setFormError("Google Sign-In requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env. You can sign in or create an account with email below.");
  }

  async function onLogin(input: LoginInput) {
    setFormError("");
    try {
      const next = await apiFetch<AuthSession>("/auth/login", { method: "POST", body: jsonBody(input) });
      setSession(next);
      navigate(nextPath, { replace: true });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Sign in could not be completed.");
    }
  }

  async function onRegister(input: RegisterInput) {
    setFormError("");
    try {
      const next = await apiFetch<AuthSession>("/auth/register", { method: "POST", body: jsonBody(input) });
      setSession(next);
      navigate(nextPath, { replace: true });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Account creation could not be completed.");
    }
  }

  return (
    <div className="auth-page">
      <motion.section
        className="auth-story"
        initial={{ opacity: 0, x: -16 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.3 }}
      >
        <span className="eyebrow">TICKORA · Discover what's happening</span>
        <h1>{isRegister ? "Make room for a good story." : "Your next story starts here."}</h1>
        <p>Find live events around you, see where they’re happening and keep every ticket together in one place.</p>
        <div className="trust-row"><span><MapPinned size={15} /> Explore by place</span><span><Ticket size={15} /> Your tickets, together</span><span><LockKeyhole size={15} /> Protected booking</span></div>
      </motion.section>

      <section className="auth-form-card" aria-labelledby="auth-heading">
        <AnimatePresence mode="wait">
          <motion.div
            key={mode}
            initial={{ opacity: 0, y: 12, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.985 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
          >
            <span className="eyebrow">{isRegister ? "Join TICKORA" : "Welcome back"}</span>
            <h2 id="auth-heading">{isRegister ? "Create your account" : "Sign in to TICKORA"}</h2>
            <p className="auth-subcopy">{isRegister ? "A few details and you’re ready to explore." : "Pick up where your next plan begins."}</p>

            <button type="button" className="google-auth-btn" onClick={handleGoogleClick}>
              <GoogleMark />
              <span>{isRegister ? "Sign up with Google" : "Continue with Google"}</span>
            </button>
            <div className="auth-divider"><span>or with email</span></div>

            {formError && <p className="form-alert" role="alert">{formError}</p>}

            {isRegister ? (
              <form className="form-stack" onSubmit={registerForm.handleSubmit(onRegister, onInvalid)} noValidate>
                <div className="form-field"><label htmlFor="register-name">Your name</label><input id="register-name" autoComplete="name" {...registerForm.register("name")} />{registerForm.formState.errors.name && <p className="field-error">{registerForm.formState.errors.name.message}</p>}</div>
                <div className="form-field"><label htmlFor="register-email">Email address</label><input id="register-email" type="email" autoComplete="email" {...registerForm.register("email")} />{registerForm.formState.errors.email && <p className="field-error">{registerForm.formState.errors.email.message}</p>}</div>
                <div className="form-field"><label htmlFor="register-password">Password</label><input id="register-password" type="password" autoComplete="new-password" {...registerForm.register("password")} /><small className="muted">At least 12 characters</small>{registerForm.formState.errors.password && <p className="field-error">{registerForm.formState.errors.password.message}</p>}</div>
                <button className="button button-amber button-full" type="submit" disabled={registerForm.formState.isSubmitting}>{registerForm.formState.isSubmitting ? "Creating account…" : <>Create account <ArrowRight size={15} /></>}</button>
              </form>
            ) : (
              <form className="form-stack" onSubmit={loginForm.handleSubmit(onLogin, onInvalid)} noValidate>
                <div className="form-field"><label htmlFor="login-email">Email address</label><input id="login-email" type="email" autoComplete="email" {...loginForm.register("email")} />{loginForm.formState.errors.email && <p className="field-error">{loginForm.formState.errors.email.message}</p>}</div>
                <div className="form-field"><label htmlFor="login-password">Password</label><input id="login-password" type="password" autoComplete="current-password" {...loginForm.register("password")} />{loginForm.formState.errors.password && <p className="field-error">{loginForm.formState.errors.password.message}</p>}</div>
                <button className="button button-primary button-full" type="submit" disabled={loginForm.formState.isSubmitting}>{loginForm.formState.isSubmitting ? "Signing in…" : <>Sign in <ArrowRight size={15} /></>}</button>
              </form>
            )}
            <p className="form-switch">{isRegister ? "Already have an account? " : "New to TICKORA? "}<Link to={`${isRegister ? "/login" : "/register"}${searchParams.get("next") ? `?next=${encodeURIComponent(searchParams.get("next")!)}` : ""}`}>{isRegister ? "Sign in" : "Create an account"}</Link></p>
          </motion.div>
        </AnimatePresence>
      </section>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.68-.22-2.47H12v4.68h6.45a5.52 5.52 0 0 1-2.39 3.62v3.01h3.87c2.26-2.08 3.57-5.15 3.57-8.84Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3.01c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.28v3.1A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4-3.1Z" />
      <path fill="#EA4335" d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.1C6.23 6.87 8.88 4.76 12 4.76Z" />
    </svg>
  );
}

function safeNextPath(value: string | null) {
  return value?.startsWith("/") && !value.startsWith("//") ? value : "/";
}
