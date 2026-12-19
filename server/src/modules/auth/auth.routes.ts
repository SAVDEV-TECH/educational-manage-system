import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import {
  ERROR_CODES,
  loginSchema,
  refreshSchema,
  registerSchema,
  verifyMfaSchema,
  type AuthenticatedUserView,
} from "@edu/types";
import {
  decryptSecret,
  encryptSecret,
  generateOpaqueToken,
  generateTotpSecret,
  hashPassword,
  sha256,
  signAccessToken,
  verifyPassword,
  verifyTotpCode,
} from "../../core/crypto.js";
import type { AppEnv } from "../../core/env.js";
import { ok } from "../../core/envelope.js";
import { AppError, UnauthorizedError, ValidationError } from "../../core/errors.js";
import { requireAuth } from "../../core/rbac.js";
import type { PlatformStores, UserRecord } from "../../repositories/contracts.js";

function computeIsUnder13(dateOfBirth?: string, isMinorUnder13Flag?: boolean): boolean {
  if (isMinorUnder13Flag) return true;
  if (!dateOfBirth) return false;
  const dob = new Date(`${dateOfBirth}T00:00:00Z`);
  if (Number.isNaN(dob.getTime())) return false;
  const now = new Date();
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const monthDiff = now.getUTCMonth() - dob.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < dob.getUTCDate())) {
    age -= 1;
  }
  return age < 13;
}

async function buildUserView(stores: PlatformStores, user: UserRecord): Promise<AuthenticatedUserView> {
  const memberships = await stores.tenants.listMembershipsForUser(user.id);
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    isMinor: user.isMinor,
    mfaEnabled: user.mfaEnabled,
    platformRoles: user.platformRoles,
    memberships: memberships.map(({ tenant, membership }) => ({
      tenantId: tenant.id,
      tenantSlug: tenant.slug,
      tenantName: tenant.name,
      tenantStatus: tenant.status,
      roles: membership.roles,
    })),
  };
}

export function registerAuthRoutes(app: FastifyInstance, stores: PlatformStores, env: AppEnv) {
  const isProd = env.NODE_ENV === "production";

  function setAuthCookies(
    reply: { setCookie: (name: string, val: string, opts: Record<string, unknown>) => unknown },
    accessToken: string,
    refreshToken: string,
  ) {
    reply.setCookie("edu_access", accessToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd,
      path: "/",
      maxAge: env.ACCESS_TOKEN_TTL_SECONDS,
    });
    reply.setCookie("edu_refresh", refreshToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd,
      path: "/api/v1/auth",
      maxAge: env.REFRESH_TOKEN_TTL_SECONDS,
    });
  }

  async function issueSessionTokens(
    user: UserRecord,
    mfaVerified: boolean,
    userAgent: string | null,
    ipAddress: string | null,
    familyId: string = randomUUID(),
  ) {
    const refreshToken = generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_SECONDS * 1000);
    const session = await stores.users.createSession({
      userId: user.id,
      refreshTokenHash: sha256(refreshToken),
      familyId,
      userAgent,
      ipAddress,
      expiresAt,
    });
    const accessToken = signAccessToken(
      { sub: user.id, sid: session.id, mfaVerified },
      env.JWT_ACCESS_SECRET,
      env.ACCESS_TOKEN_TTL_SECONDS,
    );
    return { accessToken, refreshToken, session };
  }

  app.post("/auth/register", async (request, reply) => {
    const input = registerSchema.parse(request.body);
    const under13 = computeIsUnder13(input.dateOfBirth, input.isMinorUnder13);

    if (under13 && !input.guardianConsentToken) {
      throw new AppError(
        400,
        ERROR_CODES.GUARDIAN_CONSENT_REQUIRED,
        "Learners under 13 require parent/guardian consent before account creation",
      );
    }

    const user = await stores.users.createUser({
      email: input.email,
      passwordHash: hashPassword(input.password),
      fullName: input.fullName,
      phone: input.phone,
      isMinor: under13,
      dateOfBirth: input.dateOfBirth,
    });

    if (under13 && input.guardianConsentToken) {
      await stores.consents.record({
        subjectUserId: user.id,
        consentType: "MINOR_REGISTRATION",
        granted: true,
        evidenceRef: sha256(input.guardianConsentToken),
        ipAddress: request.ip,
      });
    }

    const { accessToken, refreshToken } = await issueSessionTokens(
      user,
      false,
      request.headers["user-agent"] ?? null,
      request.ip,
    );
    setAuthCookies(reply, accessToken, refreshToken);

    await stores.audit.append({
      actorUserId: user.id,
      action: "auth.user_registered",
      resourceType: "user",
      resourceId: user.id,
      metadata: { isMinor: under13 },
      ipAddress: request.ip,
    });

    return reply.status(201).send(
      ok({
        user: await buildUserView(stores, user),
        accessToken,
        refreshToken,
        expiresInSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
      }),
    );
  });

  app.post("/auth/login", async (request, reply) => {
    const input = loginSchema.parse(request.body);
    const user = await stores.users.findByEmail(input.email);
    if (!user || !verifyPassword(input.password, user.passwordHash)) {
      throw new UnauthorizedError("Invalid email or password");
    }
    if (user.status !== "ACTIVE") {
      throw new UnauthorizedError("Account is not active");
    }

    let mfaVerified = false;
    if (user.mfaEnabled) {
      if (!input.totpCode) {
        throw new AppError(403, ERROR_CODES.MFA_REQUIRED, "6-digit TOTP MFA code required");
      }
      if (!user.mfaSecretEncrypted) {
        throw new UnauthorizedError("MFA configuration invalid");
      }
      const secret = decryptSecret(user.mfaSecretEncrypted, env.MFA_ENCRYPTION_KEY);
      if (!verifyTotpCode(secret, input.totpCode)) {
        throw new UnauthorizedError("Invalid MFA code");
      }
      mfaVerified = true;
    }

    const { accessToken, refreshToken } = await issueSessionTokens(
      user,
      mfaVerified,
      request.headers["user-agent"] ?? null,
      request.ip,
    );
    setAuthCookies(reply, accessToken, refreshToken);

    await stores.audit.append({
      actorUserId: user.id,
      action: "auth.login_succeeded",
      resourceType: "user",
      resourceId: user.id,
      metadata: { mfaVerified },
      ipAddress: request.ip,
    });

    return reply.send(
      ok({
        user: await buildUserView(stores, user),
        accessToken,
        refreshToken,
        expiresInSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
      }),
    );
  });

  app.post("/auth/refresh", async (request, reply) => {
    const body = refreshSchema.parse(request.body ?? {});
    const token = body.refreshToken ?? request.cookies?.edu_refresh;
    if (!token) {
      throw new UnauthorizedError("Refresh token required");
    }

    const existing = await stores.users.findSessionByRefreshHash(sha256(token));
    if (!existing) {
      throw new UnauthorizedError("Invalid refresh token");
    }

    // Reuse detection: revoke entire token family if a rotated token is replayed
    if (existing.revokedAt) {
      await stores.users.revokeSessionFamily(existing.familyId);
      await stores.audit.append({
        actorUserId: existing.userId,
        action: "auth.refresh_reuse_detected",
        resourceType: "session",
        resourceId: existing.id,
        metadata: { familyId: existing.familyId },
        ipAddress: request.ip,
      });
      throw new UnauthorizedError("Refresh token reuse detected; session family revoked");
    }

    if (existing.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedError("Refresh token expired");
    }

    const user = await stores.users.findById(existing.userId);
    if (!user || user.status !== "ACTIVE") {
      throw new UnauthorizedError("User not active");
    }

    await stores.users.revokeSession(existing.id);
    const { accessToken, refreshToken } = await issueSessionTokens(
      user,
      user.mfaEnabled,
      request.headers["user-agent"] ?? null,
      request.ip,
      existing.familyId,
    );
    setAuthCookies(reply, accessToken, refreshToken);

    return reply.send(
      ok({
        user: await buildUserView(stores, user),
        accessToken,
        refreshToken,
        expiresInSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
      }),
    );
  });

  app.post("/auth/logout", async (request, reply) => {
    const body = refreshSchema.parse(request.body ?? {});
    const token = body.refreshToken ?? request.cookies?.edu_refresh;
    if (token) {
      const existing = await stores.users.findSessionByRefreshHash(sha256(token));
      if (existing) {
        await stores.users.revokeSession(existing.id);
      }
    }
    reply.clearCookie("edu_access", { path: "/" });
    reply.clearCookie("edu_refresh", { path: "/api/v1/auth" });
    return reply.send(ok({ loggedOut: true }));
  });

  app.get("/auth/me", async (request, reply) => {
    const auth = requireAuth(request);
    const user = await stores.users.findById(auth.userId);
    if (!user) {
      throw new UnauthorizedError("User not found");
    }
    return reply.send(ok({ user: await buildUserView(stores, user) }));
  });

  app.post("/auth/mfa/setup", async (request, reply) => {
    const auth = requireAuth(request);
    const secret = generateTotpSecret();
    const encrypted = encryptSecret(secret, env.MFA_ENCRYPTION_KEY);
    // Store pending secret with mfaEnabled=false until verified
    await stores.users.updateMfa(auth.userId, false, encrypted);

    const issuer = encodeURIComponent("EducationalPlatform");
    const account = encodeURIComponent(auth.email);
    const otpauthUri = `otpauth://totp/${issuer}:${account}?secret=${secret}&issuer=${issuer}`;

    return reply.send(ok({ secret, otpauthUri }));
  });

  app.post("/auth/mfa/verify", async (request, reply) => {
    const auth = requireAuth(request);
    const input = verifyMfaSchema.parse(request.body);
    const user = await stores.users.findById(auth.userId);
    if (!user?.mfaSecretEncrypted) {
      throw new ValidationError("Run /auth/mfa/setup before verifying MFA");
    }

    const secret = decryptSecret(user.mfaSecretEncrypted, env.MFA_ENCRYPTION_KEY);
    if (!verifyTotpCode(secret, input.code)) {
      throw new UnauthorizedError("Invalid TOTP verification code");
    }

    await stores.users.updateMfa(auth.userId, true, user.mfaSecretEncrypted);

    const accessToken = signAccessToken(
      { sub: user.id, sid: auth.sessionId, mfaVerified: true },
      env.JWT_ACCESS_SECRET,
      env.ACCESS_TOKEN_TTL_SECONDS,
    );
    reply.setCookie("edu_access", accessToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd,
      path: "/",
      maxAge: env.ACCESS_TOKEN_TTL_SECONDS,
    });

    await stores.audit.append({
      actorUserId: auth.userId,
      action: "auth.mfa_enabled",
      resourceType: "user",
      resourceId: auth.userId,
      ipAddress: request.ip,
    });

    return reply.send(ok({ mfaEnabled: true, accessToken }));
  });
}
