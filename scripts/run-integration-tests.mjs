import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL must point to a disposable PostgreSQL test database. Copy .env.example to .env and verify the target before running.");
  process.exit(2);
}

const vitest = fileURLToPath(new URL("../node_modules/vitest/vitest.mjs", import.meta.url));
const result = spawnSync(process.execPath, [vitest, "run", "tests/integration", "--reporter=verbose"], {
  stdio: "inherit",
  env: { ...process.env, RUN_DB_INTEGRATION: "1" },
});
process.exit(result.status ?? 1);
