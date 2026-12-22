import { resolve } from "node:path";
import { loadEnvFile } from "node:process";
import { z } from "zod";

try {
  loadEnvFile(resolve(__dirname, "../../../../.env"));
} catch {
  // No .env file: rely on process environment.
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4101),
  AUTH_DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16),
  MESSAGE_BROKER_URL: z.string().min(1),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(2000),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid auth-service environment", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
