# Managed-unit billing architecture

> Tiered pricing changes parts of this page. See [the release guide](docs/BILLING_TIERED_PRICING.md) first.

Operator billing can run in two models:

- `legacy`: Essentials / Professional / Business catalog plans and photo-based credits
- `managed_unit`: subscribed capacity × admin rates, with IVY included

`shared/managedUnitPricing.ts` is the only quote calculator. React pages display backend quotes.

New operator checkout uses managed-unit pricing only when `managed_unit_billing_enabled` is true or the organisation is on `managed_unit_pilot_org_ids`. Existing subscriptions stay `legacy` until a dry-run is accepted and the scheduled renewal date arrives.

Credits stay in `credit_batches` / `credit_ledger`. Managed-unit AI reports reserve and commit one credit per distinct completed AI analysis. Legacy organisations keep `MAX(1, CEIL(photos / 500))`.

Stripe remains the payment provider. Checkout uses test-mode keys in development. Invoice previews are used for capacity changes. Webhooks stay signed and idempotent.
