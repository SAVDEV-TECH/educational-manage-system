import { beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../server/src/app.js";
import { hashPassword } from "../../server/src/core/crypto.js";
import { loadEnv } from "../../server/src/core/env.js";
import { createInMemoryStores } from "../../server/src/repositories/memory/in-memory-stores.js";

describe("Phase 2 Tenant Admin & Platform Operations", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let stores: ReturnType<typeof createInMemoryStores>;

  beforeEach(async () => {
    stores = createInMemoryStores();
    app = await buildApp({ stores, env: loadEnv({}) });
  });

  async function registerUser(email: string, fullName: string) {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email, password: "StrongPassword123!", fullName },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as {
      success: true;
      data: { user: { id: string; email: string }; accessToken: string };
    };
  }

  async function inviteAndAccept(
    ownerToken: string,
    tenantId: string,
    email: string,
    memberToken: string,
    roles: string[],
  ) {
    const inv = await app.inject({
      method: "POST",
      url: "/api/v1/users/invitations",
      headers: { authorization: `Bearer ${ownerToken}`, "x-tenant-id": tenantId },
      payload: { email, roles },
    });
    expect(inv.statusCode).toBe(201);

    const accept = await app.inject({
      method: "POST",
      url: "/api/v1/users/invitations/accept",
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { token: inv.json().data.token },
    });
    expect(accept.statusCode).toBe(200);
  }

  it("updates tenant settings & branding, rejects unsafe logo URLs, and reports overview metrics", async () => {
    const owner = await registerUser("owner@lagos.ng", "Lagos Owner");
    const tenantRes = await app.inject({
      method: "POST",
      url: "/api/v1/tenants",
      headers: { authorization: `Bearer ${owner.data.accessToken}` },
      payload: { name: "Lagos Academy", slug: "lagos-academy" },
    });
    expect(tenantRes.statusCode).toBe(201);
    const tenantId = tenantRes.json().data.id as string;

    const unsafeLogo = await app.inject({
      method: "PATCH",
      url: "/api/v1/tenants/current",
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
      payload: { branding: { logoUrl: "javascript:alert(1)" } },
    });
    expect(unsafeLogo.statusCode).toBe(400);

    const updated = await app.inject({
      method: "PATCH",
      url: "/api/v1/tenants/current",
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
      payload: {
        supportEmail: "help@lagos.ng",
        requireOfflineMakerChecker: true,
        allowMinorSelfSignup: true,
        branding: {
          logoUrl: "https://cdn.lagos.ng/logo.png",
          primaryColor: "#1e293b",
          accentColor: "#0ea5e9",
          tagline: "WAEC & JAMB Excellence",
        },
      },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().data.branding.primaryColor).toBe("#1e293b");
    expect(updated.json().data.branding.tagline).toBe("WAEC & JAMB Excellence");
    expect(updated.json().data.allowMinorSelfSignup).toBe(true);

    const overview = await app.inject({
      method: "GET",
      url: "/api/v1/tenants/current/overview",
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
    });
    expect(overview.statusCode).toBe(200);
    expect(overview.json().data.memberCount).toBe(1);
    expect(overview.json().data.activeMemberCount).toBe(1);
    expect(overview.json().data.recentAuditCount).toBeGreaterThanOrEqual(2);
  });

  it("lists and revokes invitations, and blocks accepting revoked invitations", async () => {
    const owner = await registerUser("owner2@abuja.ng", "Abuja Owner");
    const invitee = await registerUser("teacher2@abuja.ng", "Abuja Teacher");

    const tenantRes = await app.inject({
      method: "POST",
      url: "/api/v1/tenants",
      headers: { authorization: `Bearer ${owner.data.accessToken}` },
      payload: { name: "Abuja Prep", slug: "abuja-prep" },
    });
    const tenantId = tenantRes.json().data.id as string;

    const inv = await app.inject({
      method: "POST",
      url: "/api/v1/users/invitations",
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
      payload: { email: "teacher2@abuja.ng", roles: ["TEACHER"] },
    });
    expect(inv.statusCode).toBe(201);
    const { invitationId, token } = inv.json().data as { invitationId: string; token: string };

    const listBefore = await app.inject({
      method: "GET",
      url: "/api/v1/users/invitations",
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
    });
    expect(listBefore.statusCode).toBe(200);
    expect(listBefore.json().data).toHaveLength(1);
    expect(listBefore.json().data[0].status).toBe("PENDING");

    const revoke = await app.inject({
      method: "DELETE",
      url: `/api/v1/users/invitations/${invitationId}`,
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
    });
    expect(revoke.statusCode).toBe(200);
    expect(revoke.json().data.status).toBe("REVOKED");

    const acceptRevoked = await app.inject({
      method: "POST",
      url: "/api/v1/users/invitations/accept",
      headers: { authorization: `Bearer ${invitee.data.accessToken}` },
      payload: { token },
    });
    expect(acceptRevoked.statusCode).toBe(404);
  });

  it("enforces owner-role governance, protects last owner, and enforces member suspension", async () => {
    const owner = await registerUser("owner3@kano.ng", "Kano Owner");
    const admin = await registerUser("admin3@kano.ng", "Kano Admin");
    const teacher = await registerUser("teacher3@kano.ng", "Kano Teacher");

    const tenantRes = await app.inject({
      method: "POST",
      url: "/api/v1/tenants",
      headers: { authorization: `Bearer ${owner.data.accessToken}` },
      payload: { name: "Kano Scholars", slug: "kano-scholars" },
    });
    const tenantId = tenantRes.json().data.id as string;

    await inviteAndAccept(
      owner.data.accessToken,
      tenantId,
      "admin3@kano.ng",
      admin.data.accessToken,
      ["INSTITUTION_ADMIN"],
    );
    await inviteAndAccept(
      owner.data.accessToken,
      tenantId,
      "teacher3@kano.ng",
      teacher.data.accessToken,
      ["TEACHER"],
    );

    // Non-owner INSTITUTION_ADMIN cannot invite or promote to INSTITUTION_OWNER
    const adminInviteOwner = await app.inject({
      method: "POST",
      url: "/api/v1/users/invitations",
      headers: { authorization: `Bearer ${admin.data.accessToken}`, "x-tenant-id": tenantId },
      payload: { email: "newowner@kano.ng", roles: ["INSTITUTION_OWNER"] },
    });
    expect(adminInviteOwner.statusCode).toBe(403);

    const adminPromoteOwner = await app.inject({
      method: "PATCH",
      url: `/api/v1/users/${teacher.data.user.id}/roles`,
      headers: { authorization: `Bearer ${admin.data.accessToken}`, "x-tenant-id": tenantId },
      payload: { roles: ["INSTITUTION_OWNER"] },
    });
    expect(adminPromoteOwner.statusCode).toBe(403);

    // Last active owner cannot demote or suspend themselves
    const demoteLastOwner = await app.inject({
      method: "PATCH",
      url: `/api/v1/users/${owner.data.user.id}/roles`,
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
      payload: { roles: ["INSTITUTION_ADMIN"] },
    });
    expect(demoteLastOwner.statusCode).toBe(409);

    const suspendLastOwner = await app.inject({
      method: "PATCH",
      url: `/api/v1/users/${owner.data.user.id}/status`,
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
      payload: { status: "SUSPENDED" },
    });
    expect(suspendLastOwner.statusCode).toBe(409);

    // Suspending teacher immediately blocks their tenant access, reactivating restores it
    const suspendTeacher = await app.inject({
      method: "PATCH",
      url: `/api/v1/users/${teacher.data.user.id}/status`,
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
      payload: { status: "SUSPENDED" },
    });
    expect(suspendTeacher.statusCode).toBe(200);

    const blockedTeacher = await app.inject({
      method: "GET",
      url: "/api/v1/tenants/current",
      headers: { authorization: `Bearer ${teacher.data.accessToken}`, "x-tenant-id": tenantId },
    });
    expect(blockedTeacher.statusCode).toBe(403);

    const reactivateTeacher = await app.inject({
      method: "PATCH",
      url: `/api/v1/users/${teacher.data.user.id}/status`,
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
      payload: { status: "ACTIVE" },
    });
    expect(reactivateTeacher.statusCode).toBe(200);

    const restoredTeacher = await app.inject({
      method: "GET",
      url: "/api/v1/tenants/current",
      headers: { authorization: `Bearer ${teacher.data.accessToken}`, "x-tenant-id": tenantId },
    });
    expect(restoredTeacher.statusCode).toBe(200);
  });

  it("lists and revokes guardian links, filters paginated audit logs, and serves platform admin console", async () => {
    await stores.users.createUser({
      email: "super@edu.local",
      passwordHash: hashPassword("StrongPassword123!"),
      fullName: "Super Admin",
      isMinor: false,
      platformRoles: ["SUPER_ADMIN"],
    });
    const superLogin = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "super@edu.local", password: "StrongPassword123!" },
    });
    const superToken = superLogin.json().data.accessToken as string;

    const owner = await registerUser("owner4@ibadan.ng", "Ibadan Owner");
    const parent = await registerUser("parent4@ibadan.ng", "Ibadan Parent");
    const student = await registerUser("student4@ibadan.ng", "Ibadan Student");

    const tenantRes = await app.inject({
      method: "POST",
      url: "/api/v1/tenants",
      headers: { authorization: `Bearer ${owner.data.accessToken}` },
      payload: { name: "Ibadan Science", slug: "ibadan-science" },
    });
    const tenantId = tenantRes.json().data.id as string;

    await inviteAndAccept(
      owner.data.accessToken,
      tenantId,
      "parent4@ibadan.ng",
      parent.data.accessToken,
      ["PARENT_GUARDIAN"],
    );
    await inviteAndAccept(
      owner.data.accessToken,
      tenantId,
      "student4@ibadan.ng",
      student.data.accessToken,
      ["STUDENT"],
    );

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
    const linkId = linkRes.json().data.id as string;

    const listLinks = await app.inject({
      method: "GET",
      url: "/api/v1/users/guardian-links",
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
    });
    expect(listLinks.statusCode).toBe(200);
    expect(listLinks.json().data).toHaveLength(1);
    expect(listLinks.json().data[0].guardianEmail).toBe("parent4@ibadan.ng");

    const revokeLink = await app.inject({
      method: "DELETE",
      url: `/api/v1/users/guardian-links/${linkId}`,
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
    });
    expect(revokeLink.statusCode).toBe(200);

    const myChildren = await app.inject({
      method: "GET",
      url: "/api/v1/users/me/children",
      headers: { authorization: `Bearer ${parent.data.accessToken}`, "x-tenant-id": tenantId },
    });
    expect(myChildren.statusCode).toBe(200);
    expect(myChildren.json().data).toHaveLength(0);

    // Filtered & paginated tenant audit logs
    const filteredAudit = await app.inject({
      method: "GET",
      url: "/api/v1/audit-logs?action=users.guardian&page=1&pageSize=1",
      headers: { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenantId },
    });
    expect(filteredAudit.statusCode).toBe(200);
    expect(filteredAudit.json().data).toHaveLength(1);
    expect(filteredAudit.json().meta.totalItems).toBe(2);
    expect(filteredAudit.json().meta.totalPages).toBe(2);

    // Non-platform user cannot access platform endpoints
    const forbiddenPlatform = await app.inject({
      method: "GET",
      url: "/api/v1/platform/overview",
      headers: { authorization: `Bearer ${owner.data.accessToken}` },
    });
    expect(forbiddenPlatform.statusCode).toBe(403);

    // Platform Super Admin endpoints
    const platformOverview = await app.inject({
      method: "GET",
      url: "/api/v1/platform/overview",
      headers: { authorization: `Bearer ${superToken}` },
    });
    expect(platformOverview.statusCode).toBe(200);
    expect(platformOverview.json().data.totalTenants).toBe(1);

    const platformTenants = await app.inject({
      method: "GET",
      url: "/api/v1/platform/tenants?search=ibadan&page=1&pageSize=10",
      headers: { authorization: `Bearer ${superToken}` },
    });
    expect(platformTenants.statusCode).toBe(200);
    expect(platformTenants.json().data).toHaveLength(1);
    expect(platformTenants.json().data[0].memberCount).toBe(3);

    const platformDetail = await app.inject({
      method: "GET",
      url: `/api/v1/platform/tenants/${tenantId}`,
      headers: { authorization: `Bearer ${superToken}` },
    });
    expect(platformDetail.statusCode).toBe(200);
    expect(platformDetail.json().data.slug).toBe("ibadan-science");
  });
});
