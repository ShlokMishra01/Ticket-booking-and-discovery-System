import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().default("1h"),
  CLIENT_ORIGIN: z.string().url().default("http://localhost:5173"),
  DEMO_PAYMENTS_ENABLED: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  ENABLE_AUTO_INGESTION: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
  GROQ_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  NVIDIA_API_KEY: z.string().optional(),
  TICKETMASTER_API_KEY: z.string().optional(),
  OLLAMA_BASE_URL: z.string().url().default("http://127.0.0.1:11434"),
  OLLAMA_MODEL: z.string().default("llama3.2"),
  LLM_PROVIDER: z.string().optional(),
  LLM_MODEL: z.string().optional(),
  LLM_API_KEY: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().url().optional(),
});

export const env = envSchema.parse(process.env);
export const demoPaymentsEnabled = env.NODE_ENV !== "production" || env.DEMO_PAYMENTS_ENABLED;

export function getConfiguredProviders() {
  const active: string[] = [];
  if (env.GROQ_API_KEY?.trim()) active.push("groq");
  if (env.GEMINI_API_KEY?.trim()) active.push("gemini");
  if (env.OPENROUTER_API_KEY?.trim()) active.push("openrouter");
  if (env.NVIDIA_API_KEY?.trim()) active.push("nvidia");
  if (env.TICKETMASTER_API_KEY?.trim()) active.push("ticketmaster");
  active.push("ollama-local-fallback");
  return active;
}
