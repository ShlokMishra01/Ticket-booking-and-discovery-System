import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { PrismaAuthRepository } from "../repositories/prisma-auth-repository.js";
import { AuthService } from "./auth-service.js";

export const authService = new AuthService(
  new PrismaAuthRepository(),
  {
    hash: (password) => bcrypt.hash(password, 12),
    compare: (password, digest) => bcrypt.compare(password, digest),
  },
  {
    issue: (userId) => jwt.sign({ sub: userId }, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions["expiresIn"] }),
  },
);
