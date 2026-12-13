import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().default("1h"),
  CLIENT_ORIGIN: z.string().url().default("http://localhost:5173"),
  DEMO_PAYMENTS_ENABLED: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
});

export const env = envSchema.parse(process.env);
export const demoPaymentsEnabled = env.NODE_ENV !== "production" || env.DEMO_PAYMENTS_ENABLED;
