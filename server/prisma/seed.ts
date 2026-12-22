import { scryptSync, randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import {
  ALL_ROLES,
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSIONS,
  PLATFORM_ROLES,
} from "@edu/types";

const prisma = new PrismaClient();

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

async function main() {
  // 1. Seed canonical permissions
  for (const code of Object.values(PERMISSIONS)) {
    await prisma.permission.upsert({
      where: { code },
      update: {},
      create: { code, description: code },
    });
  }

  // 2. Seed canonical roles + role_permissions
  const platformSet = new Set<string>(PLATFORM_ROLES);
  for (const roleCode of ALL_ROLES) {
    const scope = platformSet.has(roleCode) ? "PLATFORM" : "TENANT";
    const role = await prisma.role.upsert({
      where: { code: roleCode },
      update: { scope },
      create: {
        code: roleCode,
        scope,
        name: roleCode.replaceAll("_", " "),
      },
    });

    const perms = DEFAULT_ROLE_PERMISSIONS[roleCode];
    for (const permCode of perms) {
      const perm = await prisma.permission.findUniqueOrThrow({ where: { code: permCode } });
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
        update: {},
        create: { roleId: role.id, permissionId: perm.id },
      });
    }
  }

  // 3. Seed indicative SaaS plans (Section 18, stored in NGN kobo)
  const plans = [
    { code: "starter", name: "Starter", monthlyPriceKobo: 1_000_000 },
    { code: "growth", name: "Growth", monthlyPriceKobo: 2_500_000 },
    { code: "professional", name: "Professional", monthlyPriceKobo: 5_000_000 },
    { code: "enterprise", name: "Enterprise", monthlyPriceKobo: 0 },
  ];

  for (const plan of plans) {
    await prisma.subscriptionPlan.upsert({
      where: { code: plan.code },
      update: { name: plan.name, monthlyPriceKobo: plan.monthlyPriceKobo },
      create: {
        code: plan.code,
        name: plan.name,
        monthlyPriceKobo: plan.monthlyPriceKobo,
        currency: "NGN",
      },
    });
  }

  // 4. Seed two isolated demo tenants + users for local/demo verification
  const demoUsers = [
    { email: "superadmin@platform.local", fullName: "Platform Super Admin", platformRole: "SUPER_ADMIN" },
    { email: "owner@acme.local", fullName: "Adaeze Okafor" },
    { email: "finance@acme.local", fullName: "Chinedu Balogun" },
    { email: "teacher@acme.local", fullName: "Tunde Adeyemi" },
    { email: "student@acme.local", fullName: "Zainab Musa" },
    { email: "parent@acme.local", fullName: "Ibrahim Musa" },
    { email: "owner@brightfuture.local", fullName: "Ngozi Eze" },
  ] as const;

  const userMap = new Map<string, string>();
  for (const u of demoUsers) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: {
        email: u.email,
        passwordHash: hashPassword("Password123!"),
        profile: { create: { fullName: u.fullName } },
      },
    });
    userMap.set(u.email, user.id);

    if ("platformRole" in u && u.platformRole) {
      const role = await prisma.role.findUniqueOrThrow({ where: { code: u.platformRole } });
      await prisma.platformRoleAssignment.upsert({
        where: { userId_roleId: { userId: user.id, roleId: role.id } },
        update: {},
        create: { userId: user.id, roleId: role.id },
      });
    }
  }

  const starterPlan = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { code: "starter" } });
  const now = new Date();
  const nextMonth = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  const acme = await prisma.tenant.upsert({
    where: { slug: "acme-academy" },
    update: {},
    create: {
      name: "Acme Tutorial Academy",
      slug: "acme-academy",
      settings: { create: { supportEmail: "support@acme.local" } },
      subscriptions: {
        create: {
          planId: starterPlan.id,
          status: "ACTIVE",
          currentPeriodStart: now,
          currentPeriodEnd: nextMonth,
        },
      },
    },
  });

  const brightFuture = await prisma.tenant.upsert({
    where: { slug: "brightfuture-tutors" },
    update: {},
    create: {
      name: "BrightFuture Tutors",
      slug: "brightfuture-tutors",
      settings: { create: { supportEmail: "support@brightfuture.local" } },
      subscriptions: {
        create: {
          planId: starterPlan.id,
          status: "ACTIVE",
          currentPeriodStart: now,
          currentPeriodEnd: nextMonth,
        },
      },
    },
  });

  async function attachTenantRole(tenantId: string, email: string, roleCode: string) {
    const userId = userMap.get(email)!;
    const membership = await prisma.tenantMembership.upsert({
      where: { tenantId_userId: { tenantId, userId } },
      update: {},
      create: { tenantId, userId, status: "ACTIVE" },
    });
    const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
    await prisma.userRoleAssignment.upsert({
      where: { membershipId_roleId: { membershipId: membership.id, roleId: role.id } },
      update: {},
      create: { tenantId, membershipId: membership.id, roleId: role.id },
    });
  }

  await attachTenantRole(acme.id, "owner@acme.local", "INSTITUTION_OWNER");
  await attachTenantRole(acme.id, "finance@acme.local", "FINANCE_OFFICER");
  await attachTenantRole(acme.id, "teacher@acme.local", "TEACHER");
  await attachTenantRole(acme.id, "student@acme.local", "STUDENT");
  await attachTenantRole(acme.id, "parent@acme.local", "PARENT_GUARDIAN");
  await attachTenantRole(brightFuture.id, "owner@brightfuture.local", "INSTITUTION_OWNER");

  console.log("Seeded canonical roles, plans, and demo tenants successfully.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
