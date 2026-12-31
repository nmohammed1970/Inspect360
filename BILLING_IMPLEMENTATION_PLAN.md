# Billing implementation plan

Implement in the existing Inspect360 app. Do not create a separate billing service or database.

## Dual model

- `pricing_model = legacy`: current catalog plans, property limits, photo-based credits
- `pricing_model = managed_unit`: £3/unit/month with £79 minimum; annual £36/unit/year with admin-editable minimum (default 0)

New operator checkouts use managed-unit pricing only when `managed_unit_billing_enabled` is true. Existing subscriptions stay legacy until an accepted migration.

## Pricing authority

`server/billing/managedUnitPricing.ts` is the only operator quote calculator.

- Monthly net pence = `max(minimum, units × unitPrice)`
- Annual net pence = `max(annualMinimum, units × annualUnitPrice)`
- Extra inspection = quantity × extraInspectionPrice
- VAT is calculated by Stripe Tax at checkout; quotes show exclusive amounts and a VAT note

Frontend displays quote API results only.

## Managed units

Sync from properties/rooms into `billing_managed_units`. Count active billable units. Parent blocks count as 0. Inspection-only addresses count as 0 operator units.

## Credits

Managed-unit orgs:

- Monthly: grant `subscribedCapacity` after each paid quarter invoice
- Annual: grant `4 × subscribedCapacity` after annual payment
- Consume 1 credit per distinct successful AI report, with reservation
- Legacy orgs keep photo-based consumption

## Capacity changes

Upgrade uses Stripe invoice preview and applies only after payment. Downgrade is scheduled to renewal and blocked if active units exceed requested capacity.

## Trial

New organisations: 14 days and 5 AI credits. Existing trials are not rewritten.

## Migration

Inventory + dry-run quote. Apply only after acceptance. Preserve credits, SMS, invoices.

## Tests

Local automated tests for pricing, counting, credits, proration math, trial length, migration dry-run, and permission guards. Never run destructive tests against Contabo.

## Release

Feature flag + pilot. Production unchanged until explicit approval. Do not commit or deploy unless asked.
