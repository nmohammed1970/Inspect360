# Tiered managed-unit pricing: release guide

This replaces the flat £3 rules in the older `BILLING_*.md` files wherever they differ.
Inspection-company (`ai_*`) prices are unchanged.

## Prices (GBP, before VAT)

| Units | Price per unit each month |
| --- | --- |
| 1 to 100 | £3.00 |
| 101 to 300 | £2.50 |
| 301 to 500 | £2.00 |
| 501 or more | Enterprise contract only |

Each band applies only to the units inside it. The minimum is £79 a month. A year costs 12 months (minimum £948).

| Units | Monthly invoice | Annual invoice | AI credits a year | SMS credits a month |
| --- | --- | --- | --- | --- |
| 1 | £79.00 | £948.00 | 4 | 2 |
| 27 | £81.00 | £972.00 | 108 | 54 |
| 100 | £300.00 | £3,600.00 | 400 | 200 |
| 200 | £550.00 | £6,600.00 | 800 | 400 |
| 500 | £1,200.00 | £14,400.00 | 2,000 | 1,000 |

- Included AI credits arrive up front on annual plans, and in months 1, 4, 7 and 10 on monthly plans. They expire at the subscription anniversary.
- Included SMS credits arrive each paid month, on annual plans too, and expire at the end of that month.
- Bought inspection credits last 12 months. The credits that expire first are used first.

## Existing customers

- Customers on the flat £3 price keep it, through renewals, until they next confirm a capacity or cycle change.
- Customers on the old £59, £119 and £199 plans are still converted automatically by the hourly job.
- `pm_enterprise` customers and old-plan customers above 500 units are not converted. They appear under Admin > Billing operations for a person to handle.

## Release steps

1. Back up the database.
2. Run `npm run db:migrate` before starting the new code, which needs the new columns. `0003_tiered_pricing.sql` only adds tables, columns and starting data.
3. Subscribe the Stripe webhook endpoint (`/api/billing/webhook`) to every event below.
4. Deploy. Tiered prices (`tiered-2026-12`) apply to new quotes as soon as the migration has run. Paying customers keep `flat-2026` until they next confirm a change.
5. In Admin > Team, check who holds the pricing and sales permissions. All administrators who exist at migration receive both; later ones start without.
6. In Admin > Billing pricing, check that `tiered-2026-12` is active.
7. In Admin > Billing operations, run a reconciliation and clear any exceptions.

Stripe events:

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `checkout.session.expired`
- `invoice.paid`
- `invoice.payment_failed`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `customer.subscription.pending_update_applied`
- `customer.subscription.pending_update_expired`
- `charge.refunded`
- `charge.dispute.created`
- `charge.dispute.closed`
- `credit_note.created`

`charge.refunded` and the dispute events also start partner commission reversals, which never ran before.

## Settings

- `sms_international_credits_per_segment`: until this is set, customers with an SMS allowance cannot send to non-UK numbers.
- Cost assumptions for the margin report are edited in Admin > Billing operations.

## Rollback

- **Prices only:** activate `flat-2026` again in Admin > Billing pricing. Subscriptions already confirmed keep their agreed price.
- **Code:** redeploy the previous release and leave the new tables and columns in place. If anyone has already bought at tiered prices, the previous release would recalculate capacity changes at the flat price, so review tiered and contract customers first.
- Never drop the billing tables. They hold financial history.

## Tests

`npm run test:billing:all`. See `BILLING_TEST_STRATEGY.md`.
