import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { loadEnvFile } from "node:process";

// Prisma CLI does not search parent directories for .env. Walk up from the
// current service directory to the monorepo root and load it explicitly.
// Also expose workspace node_modules/.bin so the script works when invoked
// directly with `node scripts/run-prisma.mjs` (for example from Compose).
const binPaths = [];
let current = process.cwd();
while (true) {
  const candidate = join(current, ".env");
  if (existsSync(candidate)) {
    loadEnvFile(candidate);
  }
  const bin = join(current, "node_modules", ".bin");
  if (existsSync(bin)) binPaths.push(bin);
  const parent = dirname(current);
  if (parent === current) break;
  current = parent;
}
if (binPaths.length > 0) {
  process.env.PATH = [...binPaths, process.env.PATH ?? ""].join(delimiter);
}

const [command = "generate", schema = "prisma/schema.prisma", ...rest] = process.argv.slice(2);
const args =
  command === "migrate"
    ? ["migrate", "dev", "--schema", schema, ...rest]
    : command === "deploy"
      ? ["migrate", "deploy", "--schema", schema, ...rest]
      : [command, "--schema", schema, ...rest];

const result = spawnSync("prisma", args, { stdio: "inherit", shell: true });
if (result.error) {
  console.error(result.error);
  process.exit(1);
}
process.exit(result.status ?? 1);
