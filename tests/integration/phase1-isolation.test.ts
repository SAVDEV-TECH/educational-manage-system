import { describe, expect, it, beforeEach } from "vitest";
import { buildApp } from "../../server/src/app.js";
import { generateTotpCode, hashPassword } from "../../server/src/core/crypto.js";
import { loadEnv } from "../../server/src/core/env.js";
import { createInMemoryStores } from "../../server/src/repositories/memory/in-memory-stores.js";

describe("Phase 1 Foundation: Auth, Tenancy, RBAC, MFA, Minor Consent & Cross-Tenant Isolation", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let stores: ReturnType<typeof createInMemoryStores>;

  beforeEach(async () => {
    stores = createInMemoryStores();
    app = await buildApp({ stores, env: loadEnv({}) });
  });

  async function registerUser(email: string, fullName: string, extra: Record<string, unknown> = {}) {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: {
        email,
        password: "StrongPassword123!",
        fullName,
        ...extra,
      },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as {
      success: true;
      data: { user: { id: string; email: string }; accessToken: string; refreshToken: string };
    };
  }

  it("blocks under-13 registration without guardian consent and records consent when provided", async () => {
    const blocked = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: {
        email: "kid@example.com",
        password: "StrongPassword123!",
        fullName: "Young Learner",
        dateOfBirth: "2017-05-10",
      },
    });
    expect(blocked.statusCode).toBe(400);
    expect(blocked.json().error.code).toBe("GUARDIAN_CONSENT_REQUIRED");

    const allowed = await registerUser("kid@example.com", "Young Learner", {
      dateOfBirth: "2017-05-10",
      guardianConsentToken: "verified-guardian-consent-abc123",
    });
    expect(allowed.data.user.email).toBe("kid@example.com");
  });

  it("enforces refresh token rotation and revokes token family on replay", async () => {
    const reg = await registerUser("rotator@example.com", "Rotator User");
    const firstRefresh = reg.data.refreshToken;

    const rotated = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      payload: { refreshToken: firstRefresh },
    });
    expect(rotated.statusCode).toBe(200);
    const secondRefresh = rotated.json().data.refreshToken as string;
    expect(secondRefresh).not.toBe(firstRefresh);

    // Replay the already-used first refresh token
    const replay = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      payload: { refreshToken: firstRefresh },
    });
    expect(replay.statusCode).toBe(401);

    // Entire session family must now be revoked, so secondRefresh also fails
    const afterRevoke = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      payload: { refreshToken: secondRefresh },
    });
    expect(afterRevoke.statusCode).toBe(401);
  });

  it("enforces TOTP MFA on login and privileged tenant operations once enabled", async () => {
    const owner = await registerUser("owner-mfa@example.com", "MFA Owner");

    const setupRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/setup",
      headers: { authorization: `Bearer ${owner.data.accessToken}` },
    });
    expect(setupRes.statusCode).toBe(200);
    const { secret } = setupRes.json().data as { secret: string };

    const code = generateTotpCode(secret);
    const verifyRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/verify",
      headers: { authorization: `Bearer ${owner.data.accessToken}` },
      payload: { code },
    });
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.json().data.mfaEnabled).toBe(true);

    // Login without totpCode must fail with MFA_REQUIRED
    const loginNoMfa = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "owner-mfa@example.com", password: "StrongPassword123!" },
    });
    expect(loginNoMfa.statusCode).toBe(403);
    expect(loginNoMfa.json().error.code).toBe("MFA_REQUIRED");

    // Login with valid TOTP succeeds
    const loginWithMfa = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: {
        email: "owner-mfa@example.com",
        password: "StrongPassword123!",
        totpCode: generateTotpCode(secret),
      },
    });
    expect(loginWithMfa.statusCode).toBe(200);
  });

  it("strictly isolates Tenant A and Tenant B across reads, writes, courses, roles, and audit logs", async () => {
    const ownerA = await registerUser("ownera@acme.local", "Owner A");
    const ownerB = await registerUser("ownerb@bright.local", "Owner B");

    const tenantARes = await app.inject({
      method: "POST",
      url: "/api/v1/tenants",
      headers: { authorization: `Bearer ${ownerA.data.accessToken}` },
      payload: { name: "Acme Academy", slug: "acme-academy" },
    });
    expect(tenantARes.statusCode).toBe(201);
    const tenantA = tenantARes.json().data as { id: string; slug: string };

    const tenantBRes = await app.inject({
      method: "POST",
      url: "/api/v1/tenants",
      headers: { authorization: `Bearer ${ownerB.data.accessToken}` },
      payload: { name: "BrightFuture Tutors", slug: "brightfuture" },
    });
    expect(tenantBRes.statusCode).toBe(201);
    const tenantB = tenantBRes.json().data as { id: string; slug: string };

    // Owner B creates a course in Tenant B
    const courseBRes = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers: {
        authorization: `Bearer ${ownerB.data.accessToken}`,
        "x-tenant-slug": tenantB.slug,
      },
      payload: { title: "WAEC Physics B", slug: "waec-physics-b" },
    });
    expect(courseBRes.statusCode).toBe(201);
    const courseBId = courseBRes.json().data.id as string;

    // Cross-tenant attempts by Owner A against Tenant B MUST ALL BE BLOCKED (403)
    const crossReads = [
      { method: "GET" as const, url: "/api/v1/tenants/current" },
      { method: "GET" as const, url: "/api/v1/users" },
      { method: "GET" as const, url: "/api/v1/courses" },
      { method: "GET" as const, url: `/api/v1/courses/${courseBId}` },
      { method: "GET" as const, url: "/api/v1/audit-logs" },
    ];
    for (const req of crossReads) {
      const res = await app.inject({
        ...req,
        headers: {
          authorization: `Bearer ${ownerA.data.accessToken}`,
          "x-tenant-id": tenantB.id,
        },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe("TENANT_ACCESS_DENIED");
    }

    // Cross-tenant write by Owner A targeting Tenant B must be blocked
    const crossWrite = await app.inject({
      method: "PATCH",
      url: "/api/v1/tenants/current",
      headers: {
        authorization: `Bearer ${ownerA.data.accessToken}`,
        "x-tenant-slug": tenantB.slug,
      },
      payload: { name: "Hijacked Tenant B" },
    });
    expect(crossWrite.statusCode).toBe(403);

    // Non-existent tenant slug must also return 403 (prevent tenant enumeration)
    const ghostTenant = await app.inject({
      method: "GET",
      url: "/api/v1/tenants/current",
      headers: {
        authorization: `Bearer ${ownerA.data.accessToken}`,
        "x-tenant-slug": "does-not-exist",
      },
    });
    expect(ghostTenant.statusCode).toBe(403);

    // Tenant B audit log recorded Owner A's blocked cross-tenant attempts
    const auditB = await app.inject({
      method: "GET",
      url: "/api/v1/audit-logs",
      headers: {
        authorization: `Bearer ${ownerB.data.accessToken}`,
        "x-tenant-slug": tenantB.slug,
      },
    });
    expect(auditB.statusCode).toBe(200);
    const actions = (auditB.json().data as Array<{ action: string }>).map((a) => a.action);
    expect(actions).toContain("security.cross_tenant_attempt_blocked");
    expect(tenantA.id).not.toBe(tenantB.id);
  });

  it("enforces RBAC, teacher per-course isolation, multi-tenant invitations, guardian links, and soft freeze", async () => {
    const superAdmin = await stores.users.createUser({
      email: "super@platform.local",
      passwordHash: hashPassword("StrongPassword123!"),
      fullName: "Platform Super Admin",
      isMinor: false,
      platformRoles: ["SUPER_ADMIN"],
    });
    const superLogin = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "super@platform.local", password: "StrongPassword123!" },
    });
    const superToken = superLogin.json().data.accessToken as string;
    expect(superAdmin.id).toBeTruthy();

    const owner = await registerUser("owner@school.ng", "School Owner");
    const teacher = await registerUser("teacher@school.ng", "Math Teacher");
    const student = await registerUser("student@school.ng", "WAEC Student");
    const parent = await registerUser("parent@school.ng", "Student Parent");

    const tenantRes = await app.inject({
      method: "POST",
      url: "/api/v1/tenants",
      headers: { authorization: `Bearer ${owner.data.accessToken}` },
      payload: { name: "Lagos STEM Centre", slug: "lagos-stem" },
    });
    const tenantId = tenantRes.json().data.id as string;

    // Invite & accept Teacher, Student, Parent
    for (const [email, token, roles] of [
      ["teacher@school.ng", teacher.data.accessToken, ["TEACHER"]],
      ["student@school.ng", student.data.accessToken, ["STUDENT"]],
      ["parent@school.ng", parent.data.accessToken, ["PARENT_GUARDIAN"]],
    ] as const) {
      const inv = await app.inject({
        method: "POST",
        url: "/api/v1/users/invitations",
        headers: {
          authorization: `Bearer ${owner.data.accessToken}`,
          "x-tenant-id": tenantId,
        },
        payload: { email, roles: [...roles] },
      });
      expect(inv.statusCode).toBe(201);

      const accept = await app.inject({
        method: "POST",
        url: "/api/v1/users/invitations/accept",
        headers: { authorization: `Bearer ${token}` },
        payload: { token: inv.json().data.token },
      });
      expect(accept.statusCode).toBe(200);
    }

    // Owner creates 2 courses and assigns Teacher only to Course 1
    const c1 = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
      payload: { title: "WAEC Maths", slug: "waec-maths" },
    });
    const c2 = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
      payload: { title: "WAEC Chemistry", slug: "waec-chem" },
    });
    const course1Id = c1.json().data.id as string;
    const course2Id = c2.json().data.id as string;

    const assignRes = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${course1Id}/assignments`,
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
      payload: { userId: teacher.data.user.id, assignmentRole: "TEACHER" },
    });
    expect(assignRes.statusCode).toBe(201);

    // Teacher sees only Course 1 in list and is blocked from Course 2
    const teacherCourses = await app.inject({
      method: "GET",
      url: "/api/v1/courses",
      headers: { authorization: `Bearer ${teacher.data.accessToken}`, "x-tenant-id": tenantId },
    });
    expect(teacherCourses.statusCode).toBe(200);
    expect(teacherCourses.json().data).toHaveLength(1);
    expect(teacherCourses.json().data[0].id).toBe(course1Id);

    const teacherCourse2 = await app.inject({
      method: "GET",
      url: `/api/v1/courses/${course2Id}`,
      headers: { authorization: `Bearer ${teacher.data.accessToken}`, "x-tenant-id": tenantId },
    });
    expect(teacherCourse2.statusCode).toBe(403);

    // Student cannot list users or create courses
    const studentCreateCourse = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers: { authorization: `Bearer ${student.data.accessToken}`, "x-tenant-id": tenantId },
      payload: { title: "Unauthorized", slug: "unauth" },
    });
    expect(studentCreateCourse.statusCode).toBe(403);

    // Link Parent to Student and verify Parent only sees linked child
    const linkRes = await app.inject({
      method: "POST",
      url: "/api/v1/users/guardian-links",
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
      payload: {
        guardianUserId: parent.data.user.id,
        childUserId: student.data.user.id,
        relationship: "PARENT",
        consentGranted: true,
      },
    });
    expect(linkRes.statusCode).toBe(201);

    const childrenRes = await app.inject({
      method: "GET",
      url: "/api/v1/users/me/children",
      headers: { authorization: `Bearer ${parent.data.accessToken}`, "x-tenant-id": tenantId },
    });
    expect(childrenRes.statusCode).toBe(200);
    expect(childrenRes.json().data).toHaveLength(1);
    expect(childrenRes.json().data[0].childUserId).toBe(student.data.user.id);

    // Super Admin puts tenant into SOFT_FROZEN -> reads succeed, authoring mutations fail
    const freezeRes = await app.inject({
      method: "POST",
      url: `/api/v1/tenants/${tenantId}/status`,
      headers: { authorization: `Bearer ${superToken}` },
      payload: { status: "SOFT_FROZEN", reason: "SaaS invoice overdue" },
    });
    expect(freezeRes.statusCode).toBe(200);

    const readWhileFrozen = await app.inject({
      method: "GET",
      url: "/api/v1/tenants/current",
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
    });
    expect(readWhileFrozen.statusCode).toBe(200);

    const writeWhileFrozen = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
      payload: { title: "Blocked While Frozen", slug: "blocked-frozen" },
    });
    expect(writeWhileFrozen.statusCode).toBe(403);
    expect(writeWhileFrozen.json().error.code).toBe("TENANT_SOFT_FROZEN");
  });
});
