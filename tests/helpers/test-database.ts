const DEFAULT_URL =
  "postgresql://configura:configura@localhost:5432/configura_test";

/** The tests empty this database, so refuse anything not named *_test. */
export function testDatabaseUrl(): string {
  try {
    process.loadEnvFile(".env");
  } catch {
    // No .env file: use the environment or the default.
  }
  const url = process.env.TEST_DATABASE_URL || DEFAULT_URL;
  const name = new URL(url).pathname.slice(1);
  if (!name.endsWith("_test")) {
    throw new Error(`TEST_DATABASE_URL must name a *_test database: ${name}`);
  }
  return url;
}
