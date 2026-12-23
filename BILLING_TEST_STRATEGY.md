# Billing test strategy

Automated suites:

- `tests/managedUnitPricing.test.ts` — quote examples, invalid quantities, counting, trial default
- `tests/managedUnitBilling.security.test.ts` — owner RBAC, webhook dispatch, no hardcoded Stripe secrets
- `tests/managedUnitBilling.db.test.ts` — local Postgres schema only

Run with `npm run test:billing:all`. Database tests refuse non-local hosts.

Manual checks still needed on Stripe test mode: checkout, invoice preview, refund, and dispute webhooks.
