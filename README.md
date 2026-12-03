# Configura

An embedded Shopify app for building product configurators.
This version is **Milestone 1: the foundation**. It installs on a store,
authenticates, records the shop and handles the required webhooks. It has no
configurator features yet.

## Requirements

- Node.js 22.12 or later
- PostgreSQL 16 (local install, or Docker with the included `docker-compose.yml`)
- [Shopify CLI](https://shopify.dev/docs/apps/tools/cli)
- A Shopify developer account and a development store

## First-time setup

1. Install dependencies:

   ```sh
   npm install
   ```

2. Start PostgreSQL. With Docker:

   ```sh
   docker compose up -d
   ```

   Without Docker, create a `configura` user (password `configura`, allowed to
   create databases) and two databases, `configura` and `configura_test`. Or
   put your own connection strings in `.env`.

3. Create your environment file (`copy` instead of `cp` in Windows Command
   Prompt):

   ```sh
   cp .env.example .env
   ```

4. Create the database tables:

   ```sh
   npm run setup
   ```

5. Connect the project to your app in the Shopify Dev Dashboard:

   ```sh
   shopify app config link
   ```

   Then check that `shopify.app.toml` (or the new file the command creates)
   still has all three `[[webhooks.subscriptions]]` blocks, including
   `compliance_topics`, and the `write_products` scope.

6. Run the app and follow the CLI's link to install it on your store:

   ```sh
   shopify app dev
   ```

## Commands

| Command              | What it does                                  |
| -------------------- | --------------------------------------------- |
| `npm test`           | Migrates the test database and runs all tests |
| `npm run lint`       | ESLint                                        |
| `npm run typecheck`  | Route types and TypeScript                    |
| `npm run build`      | Production build                              |
| `npm run check`      | Lint, typecheck, test and build               |
| `npm run db:migrate` | Creates a migration after a schema change     |

The tests empty the test database. They refuse to run against a database whose
name does not end in `_test`.

## Checking Milestone 1 on a development store

1. Install through `shopify app dev`. The Overview page should show your
   store's domain.
2. Run `npx prisma studio`. There should be one `Shop` row and one `Session`
   row with a `refreshToken` and an `expires` time.
3. Uninstall the app from the store while `shopify app dev` is running. The
   terminal should log `Handled APP_UNINSTALLED ... uninstalled`, the `Shop`
   row should have `uninstalledAt`, and the `Session` row should be gone.
4. Reinstall. The same `Shop` row should have `uninstalledAt` empty again.
5. Send a request with a bad signature, replacing `PORT` with the local port
   the CLI prints. On Windows, type `curl.exe` instead of `curl`.

   ```sh
   curl -i -X POST http://localhost:PORT/webhooks/compliance -H "x-shopify-hmac-sha256: bad" -H "x-shopify-topic: shop/redact" -H "x-shopify-shop-domain: test.myshopify.com" -H "x-shopify-api-version: 2026-10" -H "x-shopify-webhook-id: 1" -d "data=1"
   ```

   Expect `401 Unauthorized`.

## Production

Set `DATABASE_URL`, `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`,
`SHOPIFY_APP_URL` and `SCOPES` in the host's environment (`npm run start` does
not read `.env`), then run `npm run setup`, `npm run build` and `npm run start`.
Hosting is chosen in Milestone 8.

## More

- [Architecture notes](docs/architecture.md)
- [Development checklist](docs/development-checklist.md)

Based on Shopify's React Router app template (MIT, see
`LICENSE-shopify-template.md`).
