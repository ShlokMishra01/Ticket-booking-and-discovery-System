import type { NextFunction, Request, Response } from "express";
import jwt, { type JwtPayload } from "jsonwebtoken";
import { prisma } from "../db/prisma.js";
import { env } from "../config/env.js";
import { HttpError } from "../shared/http-error.js";

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; email: string; role: "USER" | "ADMIN" };
    }
  }
}

export async function authenticate(request: Request, _response: Response, next: NextFunction) {
  const authorization = request.header("authorization");
  const bearerToken = authorization?.startsWith("Bearer ") ? authorization.slice(7) : undefined;
  const token = bearerToken ?? cookieValue(request.headers.cookie, "tickora_access");
  if (!token) return next(new HttpError(401, "UNAUTHENTICATED", "Sign in to continue."));

  let payload: JwtPayload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
  } catch {
    return next(new HttpError(401, "INVALID_TOKEN", "The access token is invalid or expired."));
  }
  if (typeof payload.sub !== "string") {
    return next(new HttpError(401, "INVALID_TOKEN", "The access token is invalid."));
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, role: true },
    });
    if (!user) return next(new HttpError(401, "INVALID_TOKEN", "The access token is invalid."));

    request.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

function cookieValue(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  const prefix = `${name}=`;
  const cookie = header.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix));
  if (!cookie) return undefined;
  try {
    return decodeURIComponent(cookie.slice(prefix.length));
  } catch {
    return undefined;
  }
}

export function requireAdmin(request: Request, _response: Response, next: NextFunction) {
  if (request.user?.role !== "ADMIN") {
    next(new HttpError(403, "FORBIDDEN", "Administrator access is required."));
    return;
  }
  next();
}

export async function optionalAuthenticate(request: Request, _response: Response, next: NextFunction) {
  const authorization = request.header("authorization");
  const bearerToken = authorization?.startsWith("Bearer ") ? authorization.slice(7) : undefined;
  const token = bearerToken ?? cookieValue(request.headers.cookie, "tickora_access");
  if (!token) return next();

  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
    if (typeof payload.sub === "string") {
      const user = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, email: true, role: true },
      });
      if (user) request.user = user;
    }
  } catch {
    // Ignore invalid/expired token for optional auth
  }
  next();
}
