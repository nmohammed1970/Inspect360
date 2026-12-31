# Billing test strategy

Automated suites:

- `tests/billing/pricing.unit.test.ts`: quote examples, invalid quantities, calendar rules
- `tests/billing/entitlements.db.test.ts`, `concurrency.db.test.ts`: credit grants, expiry, usage order, races
- `tests/billing/subscriptions.stripe.test.ts`, `creditsAndContracts.stripe.test.ts`: Stripe sandbox
- `tests/billing/api.http.test.ts`: routes, roles, signed webhooks
- `tests/billing/e2e.browser.test.ts`: browser journeys, including paying on Stripe's page

Run with `npm run test:billing:all`. The suites use a separate local database and Stripe test keys only.
The `tests/` folder is gitignored, so these files exist only on the machine where they were written.

Still manual: live SMS delivery, offline capture on a device, webhook delivery to the deployed server.
