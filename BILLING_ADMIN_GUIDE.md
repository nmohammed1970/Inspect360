# Managed-unit admin guide

> Tiered pricing changes parts of this page. See [the release guide](docs/BILLING_TIERED_PRICING.md) first.

Open Admin → Billing Catalog.

Managed-unit rates are integer pence stored as:

- monthly unit price, default £3
- monthly minimum, default £79
- annual unit price, default £36
- annual minimum, default £0
- extra inspection, default £3
- annual checkout enabled
- feature flag and pilot organisation IDs

Publishing rates never rewrites frozen subscription amounts.

Use Migration dry-run to compare current fees with proposed managed-unit fees. Accept a migration only after the customer agrees and a renewal date is set.

Reconciliation flags capacity overages and missing frozen amounts. It does not overwrite invoices or credit rows.

IVY remains included for operator managed-unit subscriptions. Internal IVY cost rows store tokens and estimated cost, not tenant conversation text.
