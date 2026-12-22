import { z } from "zod";

const DEFAULT_ACCESS_SECRET = "local-dev-access-secret-change-in-production-32chars";
const DEFAULT_REFRESH_SECRET = "local-dev-refresh-secret-change-in-production-32chars";
const DEFAULT_COOKIE_SECRET = "local-dev-cookie-secret-change-in-production-32chars";
const DEFAULT_MEDIA_SECRET = "local-dev-media-signing-secret-change-in-production";
const DEFAULT_MFA_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_ENV: z.enum(["local", "development", "staging", "production"]).default("local"),
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().default("0.0.0.0"),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),
  APP_BASE_URL: z.string().url().default("http://localhost:3000"),
  TRUST_PROXY: z
    .string()
    .transform((v) => v === "true")
    .default("false"),
  DATABASE_URL: z.string().optional(),
  ENABLE_POSTGRES_RLS: z
    .string()
    .transform((v) => v === "true")
    .default("false"),
  JWT_ACCESS_SECRET: z.string().min(16).default(DEFAULT_ACCESS_SECRET),
  JWT_REFRESH_SECRET: z.string().min(16).default(DEFAULT_REFRESH_SECRET),
  COOKIE_SECRET: z.string().min(16).default(DEFAULT_COOKIE_SECRET),
  MFA_ENCRYPTION_KEY: z.string().length(64).default(DEFAULT_MFA_KEY),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(2_592_000),
  R2_ACCOUNT_ID: z.string().default("local-r2"),
  R2_ACCESS_KEY_ID: z.string().default("placeholder"),
  R2_SECRET_ACCESS_KEY: z.string().default("placeholder"),
  R2_BUCKET_NAME: z.string().default("edu-platform-local"),
  CLOUDFLARE_STREAM_ACCOUNT_ID: z.string().default("local-stream"),
  CLOUDFLARE_STREAM_API_TOKEN: z.string().default("placeholder"),
  PAYSTACK_SECRET_KEY: z.string().default("sk_test_local_placeholder"),
  PAYSTACK_WEBHOOK_SECRET: z.string().default("whsec_local_placeholder"),
  PLATFORM_FEE_BPS: z.coerce.number().int().min(0).max(5000).default(500),
  MEDIA_SIGNING_SECRET: z.string().min(16).default(DEFAULT_MEDIA_SECRET),
  RESEND_API_KEY: z.string().default(""),
  EMAIL_FROM: z.string().default("noreply@educational-platform.local"),
  GOOGLE_CLIENT_ID: z.string().default(""),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  return envSchema.parse(source);
}

/**
 * Fails fast during boot if production mode is active with insecure local defaults
 * or without a real PostgreSQL connection string.
 */
export function assertProductionEnv(
  env: AppEnv,
  rawEnv: Record<string, string | undefined> = process.env,
): void {
  if (env.APP_ENV !== "production" && env.NODE_ENV !== "production") {
    return;
  }

  const violations: string[] = [];

  if (rawEnv.USE_IN_MEMORY_STORE === "true") {
    violations.push("USE_IN_MEMORY_STORE=true is forbidden in production");
  }
  if (!env.DATABASE_URL || env.DATABASE_URL.trim().length === 0) {
    violations.push("DATABASE_URL is required in production");
  }
  if (env.JWT_ACCESS_SECRET === DEFAULT_ACCESS_SECRET || env.JWT_ACCESS_SECRET.includes("local-dev")) {
    violations.push("JWT_ACCESS_SECRET must be rotated from the local default");
  }
  if (env.JWT_REFRESH_SECRET === DEFAULT_REFRESH_SECRET || env.JWT_REFRESH_SECRET.includes("local-dev")) {
    violations.push("JWT_REFRESH_SECRET must be rotated from the local default");
  }
  if (env.COOKIE_SECRET === DEFAULT_COOKIE_SECRET || env.COOKIE_SECRET.includes("local-dev")) {
    violations.push("COOKIE_SECRET must be rotated from the local default");
  }
  if (env.MEDIA_SIGNING_SECRET === DEFAULT_MEDIA_SECRET || env.MEDIA_SIGNING_SECRET.includes("local-dev")) {
    violations.push("MEDIA_SIGNING_SECRET must be rotated from the local default");
  }
  if (env.MFA_ENCRYPTION_KEY === DEFAULT_MFA_KEY) {
    violations.push("MFA_ENCRYPTION_KEY must be rotated from the local default");
  }
  if (env.PAYSTACK_WEBHOOK_SECRET.includes("placeholder")) {
    violations.push("PAYSTACK_WEBHOOK_SECRET must be configured with your live Paystack secret");
  }

  if (violations.length > 0) {
    throw new Error(
      `Production configuration validation failed:\n- ${violations.join("\n- ")}`,
    );
  }
}
