# Inspect360 billing system audit

Date: 2026-12-22

This audit describes the live billing system before the managed-unit transformation. No customer subscriptions were changed during the audit.

## Payment provider

Stripe is the live provider.

- SDK: `stripe` ^20.0.0, API version `2025-10-29.clover` in `server/stripeClient.ts`
- Env: `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`, optional `STRIPE_AUTOMATIC_TAX`
- Checkout and portal: `server/billing/subscriptionLifecycle.ts`
- Canonical webhook: `POST /api/billing/webhook` with raw-body signature verification
- Legacy alias: `POST /api/webhooks/stripe`
- Idempotency: `billing_webhook_events.stripe_event_id` unique; processed events are skipped
- VAT: Stripe Tax, prices exclusive. If tax is unset, checkout falls back without automatic tax when Stripe Tax is not configured

Refund, dispute, and credit-note handlers exist in `server/billing/stripeWebhookService.ts`, but the live webhook switch in `server/routes.ts` does not dispatch those event types.

## Current subscription model

The customer path is Nov 2026 self-serve catalog billing (`billingV2`).

Operator plans (`property_management`):

| Code | Monthly | Yearly | Limits |
|---|---:|---:|---|
| `pm_essentials` | £59 | £590 | 25 properties, 2 users, 6 inspections/month |
| `pm_professional` | £119 | £1,190 | 50 properties, 5 users, 12 inspections/month |
| `pm_business` | £199 | £1,990 | 100 properties, 10 users, 25 inspections/month |
| `pm_enterprise` | enquire | enquire | custom |

Inspection-company plans (`ai_inspections`): `ai_payg`, `ai_inspector`, `ai_team`, `ai_high_volume`.

Add-ons: HMO £29/month, property pack +10 for £25/month, extra user £10/month.

Yearly catalog prices are 10× monthly. Plan limits count **properties**, not managed units.

Legacy eco-admin tables (`plans`, `instance_subscriptions`, `unit_pricing_catalog`, `organization_unit_pricing`) still exist. Unit pricing sheets are manual display values, not a charging engine. Defaults are 0. There is no £3/unit or £79 minimum engine.

## Trials

- Signup trial: `organizations.trialEnforced`, default 7 days (`DEFAULT_TRIAL_DAYS` in `shared/entitlements.ts`, overridable by `default_trial_days`)
- New organisations currently receive 5 signup inspection credits
- Stripe purchase trials were removed; checkout does not set `trial_period_days`

## Inspection credits

- Remaining balance: `credit_batches.remainingQuantity`
- Audit: `credit_ledger`
- Consumption today: `MAX(1, CEIL(photoCount / 500))` when an inspection is completed
- FIFO: earliest expiry, then oldest grant, with row locks
- Plan grants: monthly plan credits expire after 3 months; yearly expire at period end; comments say no rollover
- Top-ups: packs of 25/50/100, 12-month expiry
- Auto top-up exists, off by default, monthly cap

## SMS

SMS credits are a separate `creditKind`. Segment math is in `shared/billingFinancialMath.ts`. Rates must stay unchanged.

## IVY

IVY is enabled by organisation flag. There is no customer-facing IVY task or token charge.

## Property hierarchy

```
organizations
  └── blocks (optional)
        └── properties
              ├── property_rooms
              └── hmo_room_profiles
```

There is no units or beds table. Properties have no archive/offboard column; deletion is a hard delete. Vacancy is derived from tenant assignments. Organisations have no `customerType`; segment is inferred from billing plan tab/code.

## Frontend surfaces

- `/billing` — `client/src/pages/Billing.tsx`
- `/pricing` — `client/src/pages/Pricing.tsx`
- `/admin/billing-pricing` — catalog admin
- Signup — `client/src/pages/Auth.tsx`
- `/credits` and `/marketplace` redirect to `/billing`

`/billing` and `/pricing` display catalog API amounts. Hardcoded volume-tier rates remain in `client/src/config/billingTiers.ts` but are unused by those pages. HMO add-on has a £29 fallback in `Billing.tsx`.

Billing nav is owner-only. The billing page itself has no role check. Tenants have no billing routes.

## Permissions and isolation

Organisation isolation uses `organization_id`. Billing APIs use the authenticated user's organisation. Admin catalog routes require admin session.

## Schedulers

- Payment-failure read-only after configured days (default 7): hourly
- Monthly credit reset: off unless `ENABLE_MONTHLY_RESET_SCHEDULER=true`
- `scheduledPlanCode` is written on downgrade but no applier was found

## Migrations

Drizzle journal currently contains only `0000_inspect360_baseline`. Contabo deploy runs `scripts/migrate.mjs` against that journal. Hand-written SQL in `server/migrations/` is not auto-applied.

## Existing tests

`npm run test:billing:all` runs financial math, catalog validation, webhook idempotency, workflow guards, and entitlement tests. Live Stripe and Contabo scenarios were previously listed as manual.

## Missing inputs

- `Inspect360_Website_Pricing_Update.md` is not in the repository
- There is no separate public marketing pricing site in this repo; `/pricing` and `/billing` are the pricing surfaces
