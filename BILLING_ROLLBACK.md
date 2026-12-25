# Managed-unit billing rollback

> Tiered pricing changes parts of this page. See [the release guide](docs/BILLING_TIERED_PRICING.md) first.

The schema change is additive. Do not drop financial tables.

To stop new managed-unit sales:

1. Set `managed_unit_billing_enabled` to `false`.
2. Clear `managed_unit_pilot_org_ids`.
3. Leave existing `legacy` subscriptions unchanged.

If a pilot organisation must return to catalog plans, keep invoices, credit batches, and Stripe history. Change `pricing_model` only after a reviewed support decision. Do not delete `billing_managed_units`, quotes, reservations, or IVY cost rows.

Journaled migration `0001_managed_unit_billing` has no destructive down script. Rollback is operational: disable the flag and keep the new columns unused.
