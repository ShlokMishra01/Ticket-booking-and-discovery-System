import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { currentUser, login, logout, register } from "../controllers/auth-controller.js";
import { authenticate } from "../middleware/authenticate.js";

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many authentication attempts. Try again later." } },
});

export const authRoutes = Router();
authRoutes.post("/register", authLimiter, register);
authRoutes.post("/login", authLimiter, login);
authRoutes.post("/logout", logout);
authRoutes.get("/me", authenticate, currentUser);
