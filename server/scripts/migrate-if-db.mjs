import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(__dirname, "..");

const databaseUrl =
  process.env.DATABASE_URL_UNPOOLED ||
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.DATABASE_URL ||
  "";

if (!databaseUrl || process.env.USE_IN_MEMORY_STORE === "true") {
  console.log("[db:deploy] DATABASE_URL not set or in-memory mode enabled; skipping migrations & seed.");
  process.exit(0);
}

const env = {
  ...process.env,
  DATABASE_URL: databaseUrl,
};

function runPnpmScript(scriptName) {
  console.log(`[db:deploy] Running pnpm ${scriptName}...`);
  const res = spawnSync("pnpm", ["run", scriptName], {
    cwd: serverDir,
    env,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

runPnpmScript("db:migrate");
runPnpmScript("db:seed");
console.log("[db:deploy] Migrations and canonical seed completed successfully.");
