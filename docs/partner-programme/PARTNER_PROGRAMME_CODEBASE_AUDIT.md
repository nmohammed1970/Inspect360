# Partner Programme — Codebase Audit

Evidence-based audit of Inspect360 for Partner Programme integration. Spec: `New things/Inspect360_Partner_Programme_Developer_Spec_v1.1.md`.

## Stack

| Layer | Technology | Paths |
|-------|------------|-------|
| Frontend | React 18, Vite, wouter, TanStack Query, shadcn/Radix | `client/src/` |
| Backend | Express 4, Passport local, express-session + connect-pg-simple | `server/` |
| ORM / DB | Drizzle + PostgreSQL | `shared/schema.ts`, `server/db.ts` |
| Billing | Stripe billingV2 | `server/billing/`, `shared/billingCatalogSchema.ts` |
| Admin | Eco Admin (`admin_users`), flat roles | `client/src/components/admin-sidebar.tsx` |
| Email / PDF | Resend, Puppeteer | `server/resend.ts`, `server/pdfBrowserPool.ts` |
| Jobs | In-process `setInterval` (no Bull) | `server/index.ts` |

## Organisation & auth

- One user ↔ one `organizationId` (`shared/schema.ts`).
- Registration creates org + **signup trial** (`organizations.trial_*`) via `getDefaultTrialDays()` in `server/auth.ts`.
- **Purchase/subscribe Stripe trial has been removed** (`subscriptionLifecycle.ts` no longer sets `trial_period_days`).
- Org roles: `owner | clerk | compliance | tenant | contractor | maintenance_admin`.
- Eco Admin: `req.session.adminUser`; no maker-checker today.

## Billing lifecycle (reuse)

1. `POST /api/billing/v2/checkout` → `createCheckoutSession` (paid, no plan trial).
2. `checkout.session.completed` / `checkout/confirm` → `applyCheckoutCompletedFromStripe`.
3. `invoice.paid` → `handleInvoicePaid` (credits; **commission hook point**).
4. Plan change: `planLimits.changePlan`.
5. Idempotency: `billing_webhook_events.stripeEventId` + credit grant keys.
6. **Missing for Partner Programme:** `charge.refunded`, `charge.dispute.*`, `credit_note.created`.

## What does not exist

- No partner / referral / commission / payout tables or APIs.
- No Stripe coupons on V2 checkout (required for partner own 20% discount).
- No feature-flag infrastructure (introduce `PARTNER_PROGRAMME_ENABLED`).
- No MFA (bank changes: email OTP step-up).
- Contacts `type: "partner"` is CRM only — do not overload.

## Hook points for Partner Programme

| Need | File / function |
|------|-----------------|
| Attribution lock | `server/auth.ts` `POST /api/register` after org create |
| Own discount | `createCheckoutSession`, `planLimits.changePlan` |
| Commission accrual | `handleInvoicePaid` after verified `amount_paid > 0` |
| Reversals | New handlers on refund/dispute webhooks |
| Admin UI | `admin-sidebar.tsx` + `/admin/partner-programme/*` |
| Partner portal | Settings → Partner Programme |

## Contabo / migrations note

Ensure `server/migrations/removePurchaseTrialContaboAll.sql` is applied where purchase trial config may still exist. Partner Programme Contabo SQL is additive (`addPartnerProgrammeContaboAll.sql`).
