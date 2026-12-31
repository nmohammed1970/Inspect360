# Migration dry-run output

> Tiered pricing changes parts of this page. See [the release guide](docs/BILLING_TIERED_PRICING.md) first.

Admin dry-run returns one row per `billing_subscriptions` record:

- organisation id
- current plan code and pricing model
- cycle
- current frozen amount
- counted managed units
- proposed managed-unit amount
- inspection-company flag

Inspection-company rows keep the current amount. Operator rows use `max(minimum, units × unit price)` for the current cycle. No subscription is changed by the dry-run.
