# Development checklist

## Milestone 1: foundation

- [ ] App created in the Dev Dashboard, plus a development store
- [x] Project based on the React Router template, in TypeScript
- [x] Prisma on PostgreSQL: Session, Shop, ShopMember
- [x] Expiring offline access tokens enabled
- [x] Uninstall, scope and three compliance webhooks
- [x] Shop-scoped data layer with isolation tests
- [x] Tests, linting, type checks
- [ ] GitHub Actions: workflow written; first run still to be seen
- [x] README and this checklist
- [ ] Verified on a development store (README, "Checking Milestone 1")

## Milestone 2: configurator management

- [x] Prisma models for `Configurator`, `OptionGroup`, `OptionChoice`, `ConfiguratorProduct`, `Subscription`, `ComponentDefinition`, `ConfigurationVersion`, `AnalyticsEvent`, `ConfigurationSubmission`
- [x] Shop-scoped CRUD in `shopScope` with cross-shop isolation tests
- [x] Full 10-section navigation (`Overview`, `Configurators`, `Components`, `Templates`, `Products`, `Rules & Conditions`, `Orders`, `Analytics`, `Developer Center`, `Settings`)
- [x] Polaris + SaaS design tokens (`#635BFF`, `#F6F7F9`), 9 industry templates, and reusable component library
- [x] Centralized entitlements (`FREE`, `STARTER`, `GROWTH`, `PRO`) with backend-enforced Pro-only Custom CSS
- [x] Product assignment & conflict handling via App Bridge Resource Picker and Products manager
- [x] Route & entitlement integration tests (`vitest`)

## Before each milestone is closed

- [ ] `npm run check` passes
- [ ] New admin loaders and actions authenticate
- [ ] New shop-owned data goes through `shopScope`, with an isolation test
- [ ] New personal data is covered by the privacy webhooks
- [ ] Docs updated

## Open items

- Milestone 3: move to React 19 before building forms with controlled Polaris
  web components.
- `npm audit` reports advisories in Prisma CLI and `@react-router/fs-routes`
  dependencies with no non-breaking fix (checked 2026-11-30). Recheck at each
  milestone and before launch.
- Milestone 6: extend `customers/data_request` and `customers/redact`.
- Milestone 8: choose hosting; add a production container if the host needs one.
