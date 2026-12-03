import { execSync } from "node:child_process";

import { testDatabaseUrl } from "./test-database";

export default function setup() {
  const url = testDatabaseUrl();
  // Set SKIP_TEST_MIGRATE=1 if the test database is already migrated.
  if (process.env.SKIP_TEST_MIGRATE) return;
  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url },
  });
}
