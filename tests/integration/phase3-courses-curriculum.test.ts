import { beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../server/src/app.js";
import { hashPassword } from "../../server/src/core/crypto.js";
import { loadEnv } from "../../server/src/core/env.js";
import { createInMemoryStores } from "../../server/src/repositories/memory/in-memory-stores.js";

describe("Phase 3 Course & Curriculum Management", () => {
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

  async function createTenant(ownerToken: string, name: string, slug: string) {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/tenants",
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name, slug },
    });
    expect(res.statusCode).toBe(201);
    return res.json().data as { id: string; slug: string };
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

  it("authors courses, modules, lessons, supports filtering, reordering, and moving lessons", async () => {
    const owner = await registerUser("owner-c1@edu.ng", "Course Owner");
    const tenant = await createTenant(owner.data.accessToken, "Enugu STEM", "enugu-stem");
    const headers = { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenant.id };

    // Unsafe thumbnail URL is rejected
    const badThumb = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers,
      payload: {
        title: "Bad Thumb Course",
        slug: "bad-thumb",
        thumbnailUrl: "javascript:alert(1)",
      },
    });
    expect(badThumb.statusCode).toBe(400);

    const courseRes = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers,
      payload: {
        title: "WAEC Physics Intensive",
        slug: "waec-physics",
        category: "WAEC",
        level: "INTERMEDIATE",
        estimatedDurationMinutes: 600,
        thumbnailUrl: "https://cdn.enugu.ng/physics.png",
      },
    });
    expect(courseRes.statusCode).toBe(201);
    const courseId = courseRes.json().data.id as string;

    // Filter courses
    const filtered = await app.inject({
      method: "GET",
      url: "/api/v1/courses?status=DRAFT&category=waec&search=physics",
      headers,
    });
    expect(filtered.statusCode).toBe(200);
    expect(filtered.json().data).toHaveLength(1);
    expect(filtered.json().data[0].id).toBe(courseId);

    // Create 2 modules
    const m1 = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/modules`,
      headers,
      payload: { title: "Module 1: Kinematics" },
    });
    const m2 = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/modules`,
      headers,
      payload: { title: "Module 2: Dynamics" },
    });
    expect(m1.statusCode).toBe(201);
    expect(m2.statusCode).toBe(201);
    const mod1Id = m1.json().data.id as string;
    const mod2Id = m2.json().data.id as string;

    // Add 2 lessons to Module 1
    const l1 = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/modules/${mod1Id}/lessons`,
      headers,
      payload: {
        title: "Displacement & Velocity",
        contentType: "VIDEO",
        durationMinutes: 18,
        isFreePreview: true,
        videoProvider: "CLOUDFLARE_STREAM",
        streamVideoUid: "cf-stream-uid-001",
      },
    });
    const l2 = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/modules/${mod1Id}/lessons`,
      headers,
      payload: {
        title: "Equations of Motion",
        contentType: "ARTICLE",
        bodyMarkdown: "# SUVAT Equations\n$v = u + at$",
        durationMinutes: 12,
      },
    });
    expect(l1.statusCode).toBe(201);
    expect(l2.statusCode).toBe(201);
    const lesson1Id = l1.json().data.id as string;
    const lesson2Id = l2.json().data.id as string;

    // Reorder modules: [mod2Id, mod1Id]
    const badReorder = await app.inject({
      method: "PUT",
      url: `/api/v1/courses/${courseId}/modules/reorder`,
      headers,
      payload: { moduleIds: [mod2Id] }, // incomplete list rejected
    });
    expect(badReorder.statusCode).toBe(400);

    const reorderMods = await app.inject({
      method: "PUT",
      url: `/api/v1/courses/${courseId}/modules/reorder`,
      headers,
      payload: { moduleIds: [mod2Id, mod1Id] },
    });
    expect(reorderMods.statusCode).toBe(200);

    // Reorder lessons inside Module 1: [lesson2Id, lesson1Id]
    const reorderLessons = await app.inject({
      method: "PUT",
      url: `/api/v1/courses/${courseId}/modules/${mod1Id}/lessons/reorder`,
      headers,
      payload: { lessonIds: [lesson2Id, lesson1Id] },
    });
    expect(reorderLessons.statusCode).toBe(200);

    // Verify full curriculum tree
    const currRes = await app.inject({
      method: "GET",
      url: `/api/v1/courses/${courseId}/curriculum`,
      headers,
    });
    expect(currRes.statusCode).toBe(200);
    const curr = currRes.json().data;
    expect(curr.course.moduleCount).toBe(2);
    expect(curr.course.lessonCount).toBe(2);
    expect(curr.modules.map((m: { id: string }) => m.id)).toEqual([mod2Id, mod1Id]);
    expect(curr.modules[1].lessons.map((l: { id: string }) => l.id)).toEqual([lesson2Id, lesson1Id]);

    // Move lesson2 to Module 2
    const moveRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/courses/${courseId}/lessons/${lesson2Id}`,
      headers,
      payload: { moduleId: mod2Id, title: "SUVAT Equations (Moved)" },
    });
    expect(moveRes.statusCode).toBe(200);
    expect(moveRes.json().data.moduleId).toBe(mod2Id);

    // Delete Module 2 cascades its moved lesson
    const delMod = await app.inject({
      method: "DELETE",
      url: `/api/v1/courses/${courseId}/modules/${mod2Id}`,
      headers,
    });
    expect(delMod.statusCode).toBe(200);

    const currAfterDelete = await app.inject({
      method: "GET",
      url: `/api/v1/courses/${courseId}/curriculum`,
      headers,
    });
    expect(currAfterDelete.json().data.course.moduleCount).toBe(1);
    expect(currAfterDelete.json().data.course.lessonCount).toBe(1);
  });

  it("enforces publishing prerequisites and lifecycle transitions", async () => {
    const owner = await registerUser("owner-pub@edu.ng", "Publish Owner");
    const tenant = await createTenant(owner.data.accessToken, "Abuja Prep", "abuja-prep-p3");
    const headers = { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenant.id };

    const cRes = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers,
      payload: { title: "JAMB Chemistry", slug: "jamb-chem" },
    });
    const courseId = cRes.json().data.id as string;

    // Cannot publish empty course
    const emptyPub = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/status`,
      headers,
      payload: { status: "PUBLISHED" },
    });
    expect(emptyPub.statusCode).toBe(400);

    // Add 1 module + 1 lesson
    const mod = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/modules`,
      headers,
      payload: { title: "Atomic Structure" },
    });
    const modId = mod.json().data.id as string;
    await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/modules/${modId}/lessons`,
      headers,
      payload: { title: "Protons, Neutrons & Electrons", contentType: "ARTICLE" },
    });

    // SCHEDULED requires future timestamp
    const badSchedule = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/status`,
      headers,
      payload: { status: "SCHEDULED", scheduledPublishAt: "2020-01-01T00:00:00.000Z" },
    });
    expect(badSchedule.statusCode).toBe(400);

    const futureIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const scheduled = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/status`,
      headers,
      payload: { status: "SCHEDULED", scheduledPublishAt: futureIso },
    });
    expect(scheduled.statusCode).toBe(200);
    expect(scheduled.json().data.status).toBe("SCHEDULED");

    // SCHEDULED -> PUBLISHED
    const published = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/status`,
      headers,
      payload: { status: "PUBLISHED" },
    });
    expect(published.statusCode).toBe(200);
    expect(published.json().data.status).toBe("PUBLISHED");
    expect(published.json().data.publishedAt).toBeTruthy();
    expect(published.json().data.scheduledPublishAt).toBeNull();

    // PUBLISHED -> WITHDRAWN -> reject direct PUBLISHED -> allow DRAFT
    const withdrawn = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/status`,
      headers,
      payload: { status: "WITHDRAWN", reason: "Syllabus revision" },
    });
    expect(withdrawn.statusCode).toBe(200);

    const invalidJump = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/status`,
      headers,
      payload: { status: "PUBLISHED" },
    });
    expect(invalidJump.statusCode).toBe(400);

    const backToDraft = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/status`,
      headers,
      payload: { status: "DRAFT" },
    });
    expect(backToDraft.statusCode).toBe(200);
  });

  it("enforces per-course Teacher/TA RBAC isolation and staff unassignment", async () => {
    const owner = await registerUser("owner-rbac@edu.ng", "RBAC Owner");
    const teacher = await registerUser("teacher-rbac@edu.ng", "Assigned Teacher");
    const ta = await registerUser("ta-rbac@edu.ng", "Assigned TA");

    const tenant = await createTenant(owner.data.accessToken, "Port Harcourt Tutors", "ph-tutors");
    const ownerHeaders = { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenant.id };
    const teacherHeaders = { authorization: `Bearer ${teacher.data.accessToken}`, "x-tenant-id": tenant.id };
    const taHeaders = { authorization: `Bearer ${ta.data.accessToken}`, "x-tenant-id": tenant.id };

    await inviteAndAccept(owner.data.accessToken, tenant.id, "teacher-rbac@edu.ng", teacher.data.accessToken, ["TEACHER"]);
    await inviteAndAccept(owner.data.accessToken, tenant.id, "ta-rbac@edu.ng", ta.data.accessToken, ["TEACHING_ASSISTANT"]);

    const c1 = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers: ownerHeaders,
      payload: { title: "Assigned Course", slug: "assigned-course" },
    });
    const c2 = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers: ownerHeaders,
      payload: { title: "Unassigned Course", slug: "unassigned-course" },
    });
    const course1Id = c1.json().data.id as string;
    const course2Id = c2.json().data.id as string;

    await app.inject({
      method: "POST",
      url: `/api/v1/courses/${course1Id}/assignments`,
      headers: ownerHeaders,
      payload: { userId: teacher.data.user.id, assignmentRole: "TEACHER" },
    });
    await app.inject({
      method: "POST",
      url: `/api/v1/courses/${course1Id}/assignments`,
      headers: ownerHeaders,
      payload: { userId: ta.data.user.id, assignmentRole: "TEACHING_ASSISTANT" },
    });

    // Teacher can author Course 1
    const teacherAddMod = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${course1Id}/modules`,
      headers: teacherHeaders,
      payload: { title: "Teacher Module" },
    });
    expect(teacherAddMod.statusCode).toBe(201);

    // Teacher CANNOT publish Course 1 (needs COURSES_PUBLISH)
    const teacherPublish = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${course1Id}/status`,
      headers: teacherHeaders,
      payload: { status: "PUBLISHED" },
    });
    expect(teacherPublish.statusCode).toBe(403);

    // Teacher CANNOT edit unassigned Course 2
    const teacherEditC2 = await app.inject({
      method: "PATCH",
      url: `/api/v1/courses/${course2Id}`,
      headers: teacherHeaders,
      payload: { title: "Hijacked" },
    });
    expect(teacherEditC2.statusCode).toBe(403);

    // TA can read assigned Course 1 curriculum, CANNOT edit Course 1, CANNOT read Course 2
    const taReadC1 = await app.inject({
      method: "GET",
      url: `/api/v1/courses/${course1Id}/curriculum`,
      headers: taHeaders,
    });
    expect(taReadC1.statusCode).toBe(200);
    expect(taReadC1.json().data.assignments).toHaveLength(2);

    const taAddMod = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${course1Id}/modules`,
      headers: taHeaders,
      payload: { title: "Unauthorized TA Module" },
    });
    expect(taAddMod.statusCode).toBe(403);

    const taReadC2 = await app.inject({
      method: "GET",
      url: `/api/v1/courses/${course2Id}/curriculum`,
      headers: taHeaders,
    });
    expect(taReadC2.statusCode).toBe(403);

    // Owner unassigns Teacher -> Teacher immediately loses read & write access to Course 1
    const unassign = await app.inject({
      method: "DELETE",
      url: `/api/v1/courses/${course1Id}/assignments/${teacher.data.user.id}`,
      headers: ownerHeaders,
    });
    expect(unassign.statusCode).toBe(200);

    const teacherAfterUnassign = await app.inject({
      method: "GET",
      url: `/api/v1/courses/${course1Id}/curriculum`,
      headers: teacherHeaders,
    });
    expect(teacherAfterUnassign.statusCode).toBe(403);
  });

  it("enforces tenant-scoped R2/Stream media namespaces, cross-tenant isolation, and soft-freeze", async () => {
    await stores.users.createUser({
      email: "super-p3@edu.local",
      passwordHash: hashPassword("StrongPassword123!"),
      fullName: "Super Admin P3",
      isMinor: false,
      platformRoles: ["SUPER_ADMIN"],
    });
    const superLogin = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "super-p3@edu.local", password: "StrongPassword123!" },
    });
    const superToken = superLogin.json().data.accessToken as string;

    const ownerA = await registerUser("ownera-p3@edu.ng", "Owner A");
    const ownerB = await registerUser("ownerb-p3@edu.ng", "Owner B");
    const tenantA = await createTenant(ownerA.data.accessToken, "Tenant A Academy", "tenant-a-p3");
    const tenantB = await createTenant(ownerB.data.accessToken, "Tenant B Academy", "tenant-b-p3");

    const headersA = { authorization: `Bearer ${ownerA.data.accessToken}`, "x-tenant-id": tenantA.id };
    const headersB = { authorization: `Bearer ${ownerB.data.accessToken}`, "x-tenant-id": tenantB.id };

    const cA = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers: headersA,
      payload: { title: "WAEC Biology", slug: "waec-bio" },
    });
    const courseAId = cA.json().data.id as string;

    const mA = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseAId}/modules`,
      headers: headersA,
      payload: { title: "Cell Biology" },
    });
    const modAId = mA.json().data.id as string;

    const lA = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseAId}/modules/${modAId}/lessons`,
      headers: headersA,
      payload: { title: "Mitosis", contentType: "RESOURCE" },
    });
    const lessonAId = lA.json().data.id as string;

    // Upload intent generates tenant + course isolated key
    const intentRes = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseAId}/media/upload-intent`,
      headers: headersA,
      payload: {
        kind: "ATTACHMENT",
        fileName: "mitosis-notes.pdf",
        mimeType: "application/pdf",
        sizeBytes: 240_000,
      },
    });
    expect(intentRes.statusCode).toBe(201);
    const intent = intentRes.json().data as { storageKey: string; provider: string };
    expect(intent.provider).toBe("CLOUDFLARE_R2");
    expect(intent.storageKey.startsWith(`tenants/${tenantA.id}/courses/${courseAId}/`)).toBe(true);

    // Cross-tenant storageKey spoofing is rejected
    const spoofedAtt = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseAId}/lessons/${lessonAId}/attachments`,
      headers: headersA,
      payload: {
        title: "Spoofed",
        fileName: "hack.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1024,
        storageKey: `tenants/${tenantB.id}/courses/${courseAId}/hack.pdf`,
      },
    });
    expect(spoofedAtt.statusCode).toBe(400);

    // Valid attachment attaches cleanly and appears in curriculum
    const validAtt = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseAId}/lessons/${lessonAId}/attachments`,
      headers: headersA,
      payload: {
        title: "Mitosis Notes PDF",
        fileName: "mitosis-notes.pdf",
        mimeType: "application/pdf",
        sizeBytes: 240_000,
        storageKey: intent.storageKey,
      },
    });
    expect(validAtt.statusCode).toBe(201);
    const attId = validAtt.json().data.id as string;

    // Tenant B cannot access Tenant A's course even using Tenant B header or Tenant A header
    const crossByB = await app.inject({
      method: "GET",
      url: `/api/v1/courses/${courseAId}/curriculum`,
      headers: headersB,
    });
    expect(crossByB.statusCode).toBe(404);

    const crossHeaderA = await app.inject({
      method: "GET",
      url: `/api/v1/courses/${courseAId}/curriculum`,
      headers: { authorization: `Bearer ${ownerB.data.accessToken}`, "x-tenant-id": tenantA.id },
    });
    expect(crossHeaderA.statusCode).toBe(403);
    expect(crossHeaderA.json().error.code).toBe("TENANT_ACCESS_DENIED");

    // Delete attachment
    const delAtt = await app.inject({
      method: "DELETE",
      url: `/api/v1/courses/${courseAId}/lessons/${lessonAId}/attachments/${attId}`,
      headers: headersA,
    });
    expect(delAtt.statusCode).toBe(200);

    // Soft-freeze Tenant A -> curriculum read succeeds, authoring writes fail with TENANT_SOFT_FROZEN
    await app.inject({
      method: "POST",
      url: `/api/v1/tenants/${tenantA.id}/status`,
      headers: { authorization: `Bearer ${superToken}` },
      payload: { status: "SOFT_FROZEN", reason: "Billing grace period" },
    });

    const readFrozen = await app.inject({
      method: "GET",
      url: `/api/v1/courses/${courseAId}/curriculum`,
      headers: headersA,
    });
    expect(readFrozen.statusCode).toBe(200);

    const writeFrozen = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseAId}/modules`,
      headers: headersA,
      payload: { title: "Blocked Module" },
    });
    expect(writeFrozen.statusCode).toBe(403);
    expect(writeFrozen.json().error.code).toBe("TENANT_SOFT_FROZEN");
  });
});
