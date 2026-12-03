import { afterEach } from "vitest";

import { handleFetch, resetFetch } from "./network";
import { testDatabaseUrl } from "./test-database";

process.env.DATABASE_URL = testDatabaseUrl();
process.env.SHOPIFY_API_KEY = "test-api-key";
process.env.SHOPIFY_API_SECRET = "test-api-secret";
process.env.SHOPIFY_APP_URL = "https://app.example.test";
process.env.SCOPES = "write_products";

// Installed before any test imports the Shopify libraries. No test reaches
// the network: a request without a registered fake fails.
globalThis.fetch = handleFetch;

afterEach(resetFetch);
