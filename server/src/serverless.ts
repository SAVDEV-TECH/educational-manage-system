import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";
import { loadEnv } from "./core/env.js";
import { seedInMemoryDemoData } from "./demo-seed.js";
import { createInMemoryStores } from "./repositories/memory/in-memory-stores.js";

interface ServerlessState {
  appPromise: Promise<FastifyInstance> | null;
}

const globalForEduServer = globalThis as typeof globalThis & {
  __eduServerlessState?: ServerlessState;
};

const state: ServerlessState =
  globalForEduServer.__eduServerlessState ??
  (globalForEduServer.__eduServerlessState = { appPromise: null });

async function createServerlessApp(): Promise<FastifyInstance> {
  const env = loadEnv();
  const useInMemory =
    process.env.USE_IN_MEMORY_STORE === "true" || !env.DATABASE_URL;

  let stores;
  if (useInMemory) {
    stores = createInMemoryStores();
    await seedInMemoryDemoData(stores);
  } else {
    const [{ PrismaClient }, { createPrismaStores }] = await Promise.all([
      import("@prisma/client"),
      import("./repositories/prisma/prisma-stores.js"),
    ]);
    const prisma = new PrismaClient();
    stores = createPrismaStores(prisma, env.ENABLE_POSTGRES_RLS);
  }

  const app = await buildApp({
    stores,
    env,
    logger: env.NODE_ENV !== "production",
  });

  await app.ready();
  return app;
}

/**
 * Returns a cached, ready Fastify instance suitable for serverless request injection
 * (e.g. Next.js App Router Route Handlers on Vercel).
 */
export function getServerlessApp(): Promise<FastifyInstance> {
  if (!state.appPromise) {
    state.appPromise = createServerlessApp().catch((err) => {
      state.appPromise = null;
      throw err;
    });
  }
  return state.appPromise;
}

export { buildApp } from "./app.js";
export { loadEnv } from "./core/env.js";
