import { pathToFileURL } from "node:url";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";

export const QUEUE_NAMES = {
  ENTITLEMENT_EXPIRY: "entitlement-expiry",
  NOTIFICATIONS: "notifications",
  REPORTS: "reports",
} as const;

export interface EntitlementSweepJobData {
  tenantId?: string;
  asOf?: string;
}

export async function runRemoteExpirySweep(data: EntitlementSweepJobData = {}) {
  const apiBase = (process.env.INTERNAL_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");
  const token = process.env.WORKER_PLATFORM_TOKEN;
  if (!token) {
    return { skipped: true, reason: "WORKER_PLATFORM_TOKEN not configured" };
  }

  const res = await fetch(`${apiBase}/platform/entitlements/sweep-expired`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(data.asOf ? { asOf: data.asOf } : {}),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Expiry sweep failed (${res.status}): ${text}`);
  }

  return res.json();
}

export async function startWorker() {
  const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });

  const expiryQueue = new Queue<EntitlementSweepJobData>(QUEUE_NAMES.ENTITLEMENT_EXPIRY, {
    connection,
  });

  await expiryQueue.add(
    "scheduled-entitlement-sweep",
    {},
    {
      jobId: "scheduled-entitlement-sweep",
      repeat: { every: 15 * 60 * 1000 },
      removeOnComplete: 50,
      removeOnFail: 100,
    },
  );

  const expiryWorker = new Worker<EntitlementSweepJobData>(
    QUEUE_NAMES.ENTITLEMENT_EXPIRY,
    async (job) => {
      const result = await runRemoteExpirySweep(job.data);
      console.log(`[worker] entitlement sweep job ${job.name} (${job.id}) completed:`, result);
      return result;
    },
    { connection },
  );

  expiryWorker.on("failed", (job, err) => {
    console.error(`[worker] job ${job?.id} failed:`, err);
  });

  const shutdown = async () => {
    await expiryWorker.close();
    await expiryQueue.close();
    await connection.quit();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  console.log("[worker] BullMQ worker initialized for queues:", Object.values(QUEUE_NAMES));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startWorker().catch((err) => {
    console.error("[worker] failed to start:", err);
    process.exit(1);
  });
}
