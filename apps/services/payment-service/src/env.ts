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
  PORT: z.coerce.number().int().positive().default(4105),
  PAYMENT_DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16),
  MESSAGE_BROKER_URL: z.string().min(1),
  PAYMENT_WEBHOOK_SECRET: z.string().min(16),
  PAYMENT_PROVIDER: z.string().default("mock"),
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(2000),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid payment-service environment", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
