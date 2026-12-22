import { cpSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";

const webDir = path.resolve(import.meta.dirname, "..");
const repoRoot = path.resolve(webDir, "../..");
const destDir = path.join(webDir, ".prisma", "client");

function findPrismaClientDir() {
  const directCandidates = [
    path.join(repoRoot, "server", "node_modules", ".prisma", "client"),
    path.join(repoRoot, "node_modules", ".prisma", "client"),
  ];

  for (const candidate of directCandidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  const pnpmDir = path.join(repoRoot, "node_modules", ".pnpm");
  if (existsSync(pnpmDir)) {
    for (const entry of readdirSync(pnpmDir)) {
      if (entry.startsWith("@prisma+client@")) {
        const candidate = path.join(pnpmDir, entry, "node_modules", ".prisma", "client");
        if (existsSync(candidate)) {
          return candidate;
        }
      }
    }
  }

  return null;
}

const sourceDir = findPrismaClientDir();
if (!sourceDir) {
  console.warn("[copy-prisma-engine] Could not locate .prisma/client directory; skipping copy.");
  process.exit(0);
}

mkdirSync(destDir, { recursive: true });

let copied = 0;
for (const file of readdirSync(sourceDir)) {
  if (
    file === "schema.prisma" ||
    (file.startsWith("libquery_engine-") && file.endsWith(".so.node"))
  ) {
    cpSync(path.join(sourceDir, file), path.join(destDir, file));
    console.log(`[copy-prisma-engine] Copied ${file} -> apps/web/.prisma/client/${file}`);
    copied += 1;
  }
}

if (copied === 0) {
  console.warn(`[copy-prisma-engine] No Linux query engine found in ${sourceDir}.`);
}
