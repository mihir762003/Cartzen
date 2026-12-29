const DEFAULT_URL = "file:./test.sqlite";

/** The tests empty this database, so refuse any file not explicitly for tests. */
export function testDatabaseUrl(): string {
  try {
    process.loadEnvFile(".env");
  } catch {
    // No .env file: use the environment or the default.
  }
  const url = process.env.TEST_DATABASE_URL || DEFAULT_URL;
  if (!url.startsWith("file:")) {
    throw new Error(`TEST_DATABASE_URL must be a SQLite file URL: ${url}`);
  }
  const filename = url.slice("file:".length).split(/[\\/]/).pop() ?? "";
  if (!/(^|[._-])test([._-]|$)/i.test(filename)) {
    throw new Error(
      `TEST_DATABASE_URL must name a test database file: ${filename}`,
    );
  }
  return url;
}
