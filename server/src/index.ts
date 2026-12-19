import { PrismaClient } from "@prisma/client";
import { buildApp } from "./app.js";
import { loadEnv } from "./core/env.js";
import { createPrismaStores } from "./repositories/prisma/prisma-stores.js";

async function start() {
  const env = loadEnv();
  const prisma = new PrismaClient();
  const stores = createPrismaStores(prisma, env.ENABLE_POSTGRES_RLS);

  const app = await buildApp({
    stores,
    env,
    logger: true,
  });

  const closeGracefully = async () => {
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on("SIGINT", closeGracefully);
  process.on("SIGTERM", closeGracefully);

  await app.listen({ port: env.PORT, host: env.HOST });
}

start().catch((err) => {
  console.error("Failed to start API server:", err);
  process.exit(1);
});
