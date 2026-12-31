# Managed-unit migration plan

> Tiered pricing changes parts of this page. See [the release guide](docs/BILLING_TIERED_PRICING.md) first.

Existing customers are not switched automatically.

1. Run the admin dry-run: current fee vs proposed managed-unit fee, counted units, inspection-company flag.
2. Share the quote with the customer.
3. Record acceptance and a scheduled renewal date.
4. On that date, apply `pricing_model = managed_unit` and subscribed capacity from counted units.
5. Keep leftover legacy included credits until their original expiry.
6. Keep purchased credits, SMS balances, invoices, and inspection-company AI plans unchanged.

Hybrid organisations need an explicit dual entitlement. Inspection companies stay on AI volume pricing.

Contabo apply:

Development:

```bash
docker exec -it postgres psql -U creativecloud -d inspect360_dev
```

Production, only after explicit approval:

```bash
docker exec -it postgres psql -U creativecloud -d inspect360
```

Prefer the journaled file `migrations/0001_managed_unit_billing.sql`. If applying `server/migrations/addManagedUnitBilling.sql` by hand, run it as `creativecloud`, then confirm the `GRANT` statements for `inspect360`.
