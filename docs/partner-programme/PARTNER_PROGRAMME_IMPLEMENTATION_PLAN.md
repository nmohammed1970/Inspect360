# Partner Programme — Phased Implementation Plan

| Phase | Objective |
|-------|-----------|
| Docs | Six markdown deliverables under `docs/partner-programme/` |
| 0 | Schema, feature flag, policy seed, admin shell |
| 1–2 | Partner CRUD/invite/statuses + bank OTP step-up |
| 3–4 | Attribution + own 20% discount |
| 5 | Commission engine + refund/dispute + payee resolver |
| 6–8 | Partner portal + admin reconciliation/payouts + statements |
| 9–10 | Hardening, Tests A/B, staging flag |

## File map (create)

- `shared/partnerProgrammeSchema.ts`
- `server/migrations/addPartnerProgrammeContaboAll.sql`
- `server/partnerProgramme/*.ts` (routes, services)
- `client/src/pages/admin/partner-programme/*`
- `client/src/pages/PartnerProgramme*.tsx` (portal)
- `server/partnerProgramme/partnerProgramme.test.ts`

## Modification map

- `server/routes.ts` — register partner routes
- `server/auth.ts` — attribution on register
- `server/billing/subscriptionLifecycle.ts` — partner discount
- `server/billing/stripeWebhookService.ts` — commission + refunds/disputes
- `server/billing/planLimits.ts` — discount on change-plan
- `client/src/components/admin-sidebar.tsx` — nav
- `client/src/App.tsx` — routes
- Settings page — Partner Programme entry

## Contabo

Apply as `creativecloud`:

1. `removePurchaseTrialContaboAll.sql` (if not done)
2. `addPartnerProgrammeContaboAll.sql` (+ GRANTs to `inspect360`)
