import { resolve } from "node:path";
import { loadEnvFile } from "node:process";
import { z } from "zod";

// Local development reads the monorepo root .env. In Docker, variables are
// injected by the container environment so the file does not exist.
try {
  loadEnvFile(resolve(__dirname, "../../../.env"));
} catch {
  // No .env file: rely on process environment.
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  WEB_ORIGIN: z.string().min(1).default("http://localhost:3000"),
  CORS_ORIGIN: z.string().optional(),
  LOG_LEVEL: z.string().default("info"),
  TRUST_PROXY: z.coerce.boolean().default(false),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  METRICS_TOKEN: z.string().optional(),
  AUTH_SERVICE_URL: z.string().url().default("http://localhost:4101"),
  PROVIDER_SERVICE_URL: z.string().url().default("http://localhost:4102"),
  CATALOG_SERVICE_URL: z.string().url().default("http://localhost:4103"),
  ORDER_SERVICE_URL: z.string().url().default("http://localhost:4104"),
  PAYMENT_SERVICE_URL: z.string().url().default("http://localhost:4105"),
  SEARCH_SERVICE_URL: z.string().url().default("http://localhost:4106"),
  NOTIFICATION_SERVICE_URL: z.string().url().default("http://localhost:4107"),
  REVIEW_SERVICE_URL: z.string().url().default("http://localhost:4108"),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid api-gateway environment", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
