# Billing changelog

> Tiered pricing changes parts of this page. See [the release guide](docs/BILLING_TIERED_PRICING.md) first.

## Managed-unit transformation

- Added versioned managed-unit rates, quote APIs, and admin controls.
- Added managed-unit counting, offboarding fields, and capacity vs actual reconciliation.
- Added quarterly/annual included credits, reservations, and £3 extra inspections.
- Added capacity preview/confirm, scheduled downgrades, and cancel/reactivate.
- New signups use a 14-day trial and 5 AI credits.
- Payment failure enters grace, then grace-expired restriction after the configured days.
- IVY stays included; internal cost ledger records usage without conversation text.
- Annual checkout defaults to £36 per unit with no minimum.
- Refund, dispute, and credit-note webhooks are dispatched.
- Legacy customers stay on current contracts until accepted migration.
- Feature flag defaults to off. Production is unchanged until explicit approval.
