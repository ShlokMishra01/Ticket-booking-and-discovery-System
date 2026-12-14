import { zodResolver } from "@hookform/resolvers/zod";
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

export function AuthPage({ mode }: { mode: "login" | "register" }) {
  const isRegister = mode === "register";
  const { session, ready, setSession } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [formError, setFormError] = useState("");
  const nextPath = safeNextPath(searchParams.get("next"));
  const loginForm = useForm<LoginInput>({ resolver: zodResolver(loginSchema) });
  const registerForm = useForm<RegisterInput>({ resolver: zodResolver(registerSchema) });

  useEffect(() => {
    setFormError("");
    loginForm.clearErrors();
    registerForm.clearErrors();
  }, [mode]);

  if (session && !ready) return <div className="empty-state" role="status">Checking your session…</div>;
  if (session) return <Navigate to={nextPath} replace />;

  function onInvalid(errors: FieldErrors<LoginInput | RegisterInput>) {
    const firstMessage = Object.values(errors).find((e) => e?.message)?.message;
    setFormError(typeof firstMessage === "string" ? firstMessage : "Please check the highlighted fields below.");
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
      <section className="auth-story">
        <span className="eyebrow">TICKORA · Discover what's happening</span>
        <h1>{isRegister ? "Make room for a good story." : "Your next story starts here."}</h1>
        <p>Find live events around you, see where they’re happening and keep every ticket together in one place.</p>
        <div className="trust-row"><span><MapPinned size={15} /> Explore by place</span><span><Ticket size={15} /> Your tickets, together</span><span><LockKeyhole size={15} /> Protected booking</span></div>
      </section>

      <section className="auth-form-card" aria-labelledby="auth-heading">
        <span className="eyebrow">{isRegister ? "Join TICKORA" : "Welcome back"}</span>
        <h2 id="auth-heading">{isRegister ? "Create your account" : "Sign in to TICKORA"}</h2>
        <p>{isRegister ? "A few details and you’re ready to explore." : "Pick up where your next plan begins."}</p>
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
      </section>
    </div>
  );
}

function safeNextPath(value: string | null) {
  return value?.startsWith("/") && !value.startsWith("//") ? value : "/";
}
