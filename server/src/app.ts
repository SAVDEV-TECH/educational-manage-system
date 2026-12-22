import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";
import { verifyAccessToken } from "./core/crypto.js";
import { loadEnv, type AppEnv } from "./core/env.js";
import { errorHandler, ok } from "./core/envelope.js";
import { buildTenantMiddleware } from "./core/tenant-context.js";
import { createEmailService, type EmailService } from "./integrations/email.js";
import type { GoogleIdTokenVerifier } from "./integrations/google-auth.js";
import { registerAnalyticsRoutes } from "./modules/analytics/analytics.routes.js";
import { registerAssessmentRoutes } from "./modules/assessments/assessments.routes.js";
import { registerAuditRoutes } from "./modules/audit/audit.routes.js";
import { registerAuthRoutes } from "./modules/auth/auth.routes.js";
import { registerCourseRoutes } from "./modules/courses/courses.routes.js";
import { registerEntitlementRoutes } from "./modules/entitlements/entitlements.routes.js";
import { registerLearningRoutes } from "./modules/learning/learning.routes.js";
import { registerNotificationRoutes } from "./modules/notifications/notifications.routes.js";
import { registerPackageRoutes } from "./modules/packages/packages.routes.js";
import { registerPaymentRoutes } from "./modules/payments/payments.routes.js";
import { registerTenantRoutes } from "./modules/tenants/tenants.routes.js";
import { registerUserRoutes } from "./modules/users/users.routes.js";
import type { PlatformStores } from "./repositories/contracts.js";

export interface BuildAppOptions {
  stores: PlatformStores;
  env?: AppEnv;
  logger?: boolean;
  emailService?: EmailService;
  googleVerifier?: GoogleIdTokenVerifier;
}

export async function buildApp(options: BuildAppOptions) {
  const env = options.env ?? loadEnv();
  const emailService = options.emailService ?? createEmailService(env);
  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: env.TRUST_PROXY,
  });

  app.setErrorHandler(errorHandler);

  // Baseline security headers & request correlation ID
  app.addHook("onSend", async (request, reply, payload) => {
    reply.header("X-Request-Id", request.id);
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
    reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (env.NODE_ENV === "production") {
      reply.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    return payload;
  });

  const allowedOrigins = new Set(
    env.CORS_ORIGIN.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
  for (const vercelHost of [
    process.env.VERCEL_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_BRANCH_URL,
  ]) {
    if (vercelHost) {
      allowedOrigins.add(`https://${vercelHost.replace(/^https?:\/\//, "")}`);
    }
  }

  await app.register(cors, {
    origin: Array.from(allowedOrigins),
    credentials: true,
  });

  await app.register(cookie, {
    secret: env.COOKIE_SECRET,
  });

  await app.register(rateLimit, {
    max: 120,
    timeWindow: "1 minute",
  });

  // Authenticate requests via Bearer token or HTTP-only cookie
  app.addHook("onRequest", async (request) => {
    const authHeader = request.headers.authorization;
    let token: string | undefined;

    if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
      token = authHeader.slice(7).trim();
    } else if (request.cookies?.edu_access) {
      token = request.cookies.edu_access;
    }

    if (!token) return;

    const payload = verifyAccessToken(token, env.JWT_ACCESS_SECRET);
    if (!payload) return;

    const user = await options.stores.users.findById(payload.sub);
    if (!user || user.status !== "ACTIVE") return;

    request.auth = {
      userId: user.id,
      sessionId: payload.sid,
      email: user.email,
      fullName: user.fullName,
      isMinor: user.isMinor,
      mfaEnabled: user.mfaEnabled,
      mfaVerified: payload.mfaVerified,
      platformRoles: user.platformRoles,
    };
  });

  const resolveTenant = buildTenantMiddleware(options.stores);

  app.get("/health", async (_request, reply) => {
    return reply.send(ok({ status: "ok", env: env.APP_ENV }));
  });

  app.get("/health/live", async (_request, reply) => {
    return reply.send(ok({ status: "alive", env: env.APP_ENV }));
  });

  app.get("/health/ready", async (_request, reply) => {
    const dbHealthy = options.stores.checkHealth ? await options.stores.checkHealth() : true;
    if (!dbHealthy) {
      return reply.status(503).send({
        success: false,
        error: { code: "SERVICE_UNAVAILABLE", message: "Database readiness check failed" },
      });
    }
    return reply.send(ok({ status: "ready", db: "ok", env: env.APP_ENV }));
  });

  await app.register(
    async (v1) => {
      registerAuthRoutes(v1, options.stores, env, emailService, options.googleVerifier);
      registerTenantRoutes(v1, options.stores, resolveTenant as never);
      registerUserRoutes(v1, options.stores, resolveTenant as never, env, emailService);
      registerCourseRoutes(v1, options.stores, resolveTenant as never, env);
      registerPackageRoutes(v1, options.stores, resolveTenant as never);
      registerPaymentRoutes(v1, options.stores, resolveTenant as never, env);
      registerEntitlementRoutes(v1, options.stores, resolveTenant as never);
      registerLearningRoutes(v1, options.stores, resolveTenant as never, env, emailService);
      registerAssessmentRoutes(v1, options.stores, resolveTenant as never, env, emailService);
      registerAnalyticsRoutes(v1, options.stores, resolveTenant as never);
      registerNotificationRoutes(v1, options.stores, resolveTenant as never);
      registerAuditRoutes(v1, options.stores, resolveTenant as never);
    },
    { prefix: "/api/v1" },
  );

  return app;
}
