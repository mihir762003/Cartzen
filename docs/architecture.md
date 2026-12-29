# Architecture notes

Decisions that are not obvious from the code. Update this file when one changes.

## Layout

```
app/routes/            HTTP entry points: admin pages and webhooks
app/modules/shops/     install, uninstall, redaction, sessions
app/modules/tenancy/   data access limited to one shop
app/modules/configurators/  shared types, validation, templates, price formatting
app/modules/entitlements/   plan tiers, centralized feature gates, Pro CSS validation
app/modules/products/       Shopify product GraphQL lookup for assignment management
app/modules/webhooks/  signature verification
prisma/                schema and migrations
tests/                 tests against a separate local SQLite database
```

Folders for the engine, storefront runtime and theme extension are added by the
milestones that need them.

## Shop isolation

- Admin routes call `requireShop(request)`. The shop comes only from the
  verified Shopify session.
- Shop-owned data is read and written through `scope`, which fixes the shop ID.
  Add queries for new shop-owned tables to `shop-scope.server.ts`, with an
  isolation test.
- ESLint stops admin routes (`app/routes/app*`) importing the database client.
  This is a guard rail, not a security boundary: modules must still be reviewed.
- New admin route files must call `requireShop` in every loader and action. A
  parent route's check does not protect a child.

## Webhooks

- `app/uninstalled` and the privacy topics use `verifyWebhook`, which checks the
  signature with Shopify's library and nothing else. The framework's
  `authenticate.webhook` first refreshes an expiring token, which fails after an
  uninstall. A test documents this.
- `app/scopes_update` uses `authenticate.webhook`: the app is still installed
  and the handler needs the session.
- The signature covers the body only. When a body names a shop that differs from
  the header, the request is acknowledged and ignored.
- `requireShop` records `lastSeenAt`. An uninstall delivery older than that is
  ignored, and `shop/redact` is skipped for a shop used (or uninstalled again)
  after the uninstall it refers to. Both make the decision in a transaction;
  SQLite serializes writes for these operations.
- Handlers are safe to repeat. Known limit: an old `app/scopes_update` retried
  after a newer one overwrites the stored scope until the next token exchange.
- Admin pages that call only `authenticate.admin` do not update `lastSeenAt`.
  Use `requireShop`.
- No customer data is stored yet. Milestone 6 must extend the customer privacy
  handlers when it adds order submissions.

## Database client

Prisma 6.19 uses its standard client with local SQLite files. Development data
is stored in `prisma/dev.sqlite`; tests use `prisma/test.sqlite`. Both files are
ignored by Git and are created from the SQLite migration history.

## Roles

`ShopMember` exists but nothing assigns or checks roles yet (Milestone 7).
