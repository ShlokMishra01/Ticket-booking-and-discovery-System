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
