import { PrismaClient } from "@prisma/client";
import { buildApp } from "./app.js";
import { assertProductionEnv, loadEnv } from "./core/env.js";
import { seedInMemoryDemoData } from "./demo-seed.js";
import { createInMemoryStores } from "./repositories/memory/in-memory-stores.js";
import { createPrismaStores } from "./repositories/prisma/prisma-stores.js";

async function start() {
  const env = loadEnv();
  assertProductionEnv(env);
  const useInMemory =
    process.env.USE_IN_MEMORY_STORE === "true" || !env.DATABASE_URL;

  let prisma: PrismaClient | null = null;
  const stores = useInMemory
    ? createInMemoryStores()
    : createPrismaStores((prisma = new PrismaClient()), env.ENABLE_POSTGRES_RLS);

  if (useInMemory) {
    await seedInMemoryDemoData(stores);
  }

  const app = await buildApp({
    stores,
    env,
    logger: true,
  });

  const closeGracefully = async () => {
    await app.close();
    if (prisma) {
      await prisma.$disconnect();
    }
    process.exit(0);
  };

  process.on("SIGINT", closeGracefully);
  process.on("SIGTERM", closeGracefully);

  await app.listen({ port: env.PORT, host: env.HOST });
  if (useInMemory) {
    app.log.info(
      "Running in local in-memory demo mode (no DATABASE_URL). Demo accounts (Password123!): owner@acme.local, finance@acme.local, teacher@acme.local, student@acme.local, parent@acme.local, superadmin@platform.local",
    );
  }
}

start().catch((err) => {
  console.error("Failed to start API server:", err);
  process.exit(1);
});
