import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { loginSchema, registerSchema } from "../schemas/auth-schemas.js";
import { authService } from "../services/auth-runtime.js";
import { asyncHandler } from "../shared/async-handler.js";
import { env } from "../config/env.js";

export const register = asyncHandler(async (request: Request, response: Response) => {
  const input = registerSchema.parse(request.body);
  const session = await authService.register(input);
  setAccessCookie(response, session.token);
  response.status(201).json({ user: session.user });
});

export const login = asyncHandler(async (request: Request, response: Response) => {
  const input = loginSchema.parse(request.body);
  const session = await authService.login(input.email, input.password);
  setAccessCookie(response, session.token);
  response.status(200).json({ user: session.user });
});

export const logout = asyncHandler(async (_request: Request, response: Response) => {
  response.clearCookie("tickora_access", {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api",
  });
  response.status(204).end();
});

export const currentUser = asyncHandler(async (request: Request, response: Response) => {
  response.json({ user: request.user });
});

function setAccessCookie(response: Response, token: string) {
  response.cookie("tickora_access", token, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api",
  });
}

function safeNextPath(value: unknown): string {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : "/";
}

function getGoogleRedirectUri(request: Request): string {
  if (env.GOOGLE_REDIRECT_URI) return env.GOOGLE_REDIRECT_URI;
  const proto = request.header("x-forwarded-proto") ?? request.protocol;
  const host = request.header("x-forwarded-host") ?? request.get("host");
  return `${proto}://${host}/api/auth/google/callback`;
}

function signOAuthState(payload: string): string {
  const sig = createHmac("sha256", env.JWT_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyOAuthState(signed: string): string | null {
  const idx = signed.lastIndexOf(".");
  if (idx <= 0) return null;
  const payload = signed.slice(0, idx);
  const expected = signOAuthState(payload);
  const a = Buffer.from(signed);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return payload;
}

function readCookie(request: Request, name: string): string | null {
  const raw = request.header("cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export const googleConfig = asyncHandler(async (_request: Request, response: Response) => {
  const enabled = Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim());
  response.json({ enabled, clientId: enabled ? env.GOOGLE_CLIENT_ID!.trim() : null });
});

export const googleStart = asyncHandler(async (request: Request, response: Response) => {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  const next = safeNextPath(request.query.next);
  if (!clientId || !clientSecret) {
    response.redirect(`${env.CLIENT_ORIGIN}/login?error=google_not_configured`);
    return;
  }

  const nonce = randomBytes(16).toString("hex");
  const statePayload = Buffer.from(JSON.stringify({ nonce, next })).toString("base64url");
  response.cookie("tickora_oauth_state", signOAuthState(statePayload), {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/auth/google",
    maxAge: 10 * 60 * 1000,
  });

  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", getGoogleRedirectUri(request));
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "openid email profile");
  authUrl.searchParams.set("access_type", "online");
  authUrl.searchParams.set("prompt", "select_account");
  authUrl.searchParams.set("state", nonce);
  response.redirect(authUrl.toString());
});

export const googleCallback = asyncHandler(async (request: Request, response: Response) => {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  const cookieVal = readCookie(request, "tickora_oauth_state");
  response.clearCookie("tickora_oauth_state", { path: "/api/auth/google" });

  if (!clientId || !clientSecret || !cookieVal) {
    response.redirect(`${env.CLIENT_ORIGIN}/login?error=google_auth_failed`);
    return;
  }

  const verifiedPayload = verifyOAuthState(cookieVal);
  if (!verifiedPayload) {
    response.redirect(`${env.CLIENT_ORIGIN}/login?error=google_auth_failed`);
    return;
  }

  let parsedState: { nonce?: string; next?: string } = {};
  try {
    parsedState = JSON.parse(Buffer.from(verifiedPayload, "base64url").toString("utf8"));
  } catch {
    response.redirect(`${env.CLIENT_ORIGIN}/login?error=google_auth_failed`);
    return;
  }

  const code = typeof request.query.code === "string" ? request.query.code : "";
  const state = typeof request.query.state === "string" ? request.query.state : "";
  if (!code || !state || state !== parsedState.nonce) {
    response.redirect(`${env.CLIENT_ORIGIN}/login?error=google_auth_failed`);
    return;
  }

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: getGoogleRedirectUri(request),
        grant_type: "authorization_code",
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!tokenRes.ok) {
      response.redirect(`${env.CLIENT_ORIGIN}/login?error=google_auth_failed`);
      return;
    }
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      response.redirect(`${env.CLIENT_ORIGIN}/login?error=google_auth_failed`);
      return;
    }

    const userRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!userRes.ok) {
      response.redirect(`${env.CLIENT_ORIGIN}/login?error=google_auth_failed`);
      return;
    }
    const profile = (await userRes.json()) as { email?: string; email_verified?: boolean; name?: string };
    if (!profile.email || !profile.email_verified) {
      response.redirect(`${env.CLIENT_ORIGIN}/login?error=google_unverified_email`);
      return;
    }

    const session = await authService.findOrCreateGoogleUser({
      email: profile.email,
      name: profile.name ?? profile.email.split("@")[0] ?? "TICKORA User",
    });
    setAccessCookie(response, session.token);
    response.redirect(`${env.CLIENT_ORIGIN}${safeNextPath(parsedState.next)}`);
  } catch {
    response.redirect(`${env.CLIENT_ORIGIN}/login?error=google_auth_failed`);
  }
});
