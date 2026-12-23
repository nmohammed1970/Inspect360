# Billing implementation gap analysis

## New requirements vs current system

| Requirement | Current | Gap |
|---|---|---|
| £3 per managed unit / month, £79 minimum | Plan prices £59/£119/£199 | New pricing engine required |
| £36 per managed unit / year, admin-editable, no annual minimum by product decision | Yearly = 10× monthly plan price | New annual quote path |
| Count managed units, not properties | Property-count plan limits | New unit counter and reconciliation |
| 4 AI inspections per unit per year | Plan monthly/yearly inspection allowances; photo-based consumption | New grant and 1-credit-per-AI-report rules for the new model |
| Quarterly grants after paid invoice | Monthly plan credit grants | New grant calendar |
| Included vs purchased credit buckets | Batches with grant source | Need origin, reservation, anniversary expiry |
| Capacity upgrades with Stripe invoice preview | Plan change with `always_invoice` | Capacity quote + pending capacity |
| Downgrade at renewal | `scheduledPlanCode` written, not applied | Scheduler/applier required |
| 14-day trial + 5 AI credits | 7-day trial + 5 signup credits already | Change default trial length for new signups only |
| IVY included, internal cost ledger | IVY enabled, no cost ledger | Add internal ledger |
| Existing customers keep contracts | Live subscriptions on catalog plans | Dual model + dry-run migration |
| Inspection companies stay on volume pricing | `ai_*` plans | Keep separate; do not apply managed-unit pricing |
| Public/private quotes from one backend | Catalog API exists; some UI fallbacks | Managed-unit quotes must be backend-only |
| Journaled migrations | Journal has baseline only | Add `0001` migration |

## Reuse

- Stripe customer/subscription mapping, checkout, portal, signed webhooks
- `billing_price_versions`, catalog publish flow, audit log
- `credit_batches` / `credit_ledger`
- SMS credit kind and rates
- Payment-failure read-only scheduler
- Integer pence helpers in `shared/billingFinancialMath.ts`
- Organisation isolation and owner billing nav

## Modify

- `billing_subscriptions`: pricing model, capacity, pending change, grant anchors
- Credit grant/consume paths: branch on `pricing_model`
- Inspection completion: reserve/commit one credit for managed-unit AI reports
- Trial default: 14 days for new organisations
- Billing and pricing pages: managed-unit overview, capacity, quotes
- Admin catalog: managed-unit rates and feature flag
- Webhook switch: refunds, disputes, credit notes
- Property records: offboard / inspection-only / management level

## Create

- Managed-unit pricing module and quote APIs
- `billing_managed_units`
- Credit reservations
- Billing quotes/changes
- IVY cost ledger
- Capacity reconciliation UI
- Migration inventory and dry-run
- Daily reconciliation job
- Required billing documents and tests

## Risks

- Dual credit rules must not mix: legacy orgs keep photo-based consumption
- Publishing a new price version must not rewrite existing subscription amounts
- Annual £36/unit with no minimum is cheaper than one month at the £79 monthly minimum for small portfolios; this is an approved product decision and must remain admin-editable
- Contabo will not apply schema unless the migration is journaled
- `Inspect360_Website_Pricing_Update.md` is missing; public copy in this repo will follow backend quotes only

## Decisions already approved

- New signups: 14-day trial and 5 AI inspection credits
- Annual operator checkout: £36 per unit per year, no £948 minimum, admin can change rates
- Existing customers are not auto-migrated
