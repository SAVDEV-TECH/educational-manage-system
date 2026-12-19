import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_ENV: z.enum(["local", "development", "staging", "production"]).default("local"),
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().default("0.0.0.0"),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),
  DATABASE_URL: z.string().optional(),
  ENABLE_POSTGRES_RLS: z
    .string()
    .transform((v) => v === "true")
    .default("false"),
  JWT_ACCESS_SECRET: z
    .string()
    .min(16)
    .default("local-dev-access-secret-change-in-production-32chars"),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16)
    .default("local-dev-refresh-secret-change-in-production-32chars"),
  COOKIE_SECRET: z
    .string()
    .min(16)
    .default("local-dev-cookie-secret-change-in-production-32chars"),
  MFA_ENCRYPTION_KEY: z
    .string()
    .length(64)
    .default("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(2_592_000),
  R2_ACCOUNT_ID: z.string().default("local-r2"),
  R2_BUCKET_NAME: z.string().default("edu-platform-local"),
  CLOUDFLARE_STREAM_ACCOUNT_ID: z.string().default("local-stream"),
  PAYSTACK_SECRET_KEY: z.string().default("sk_test_local_placeholder"),
  PAYSTACK_WEBHOOK_SECRET: z.string().default("whsec_local_placeholder"),
  PLATFORM_FEE_BPS: z.coerce.number().int().min(0).max(5000).default(500),
  MEDIA_SIGNING_SECRET: z
    .string()
    .min(16)
    .default("local-dev-media-signing-secret-change-in-production"),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  return envSchema.parse(source);
}
