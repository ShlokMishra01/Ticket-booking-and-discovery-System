import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { env } from "../config/env.js";
import { currentUser, googleCallback, googleConfig, googleStart, login, logout, register } from "../controllers/auth-controller.js";
import { authenticate } from "../middleware/authenticate.js";

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === "production" ? 10 : 50,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many authentication attempts. Try again later." } },
});

export const authRoutes = Router();
authRoutes.post("/register", authLimiter, register);
authRoutes.post("/login", authLimiter, login);
authRoutes.post("/logout", logout);
authRoutes.get("/me", authenticate, currentUser);
authRoutes.get("/google/config", googleConfig);
authRoutes.get("/google", googleStart);
authRoutes.get("/google/callback", googleCallback);
