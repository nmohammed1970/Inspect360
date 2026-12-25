# Billing database impact

> Tiered pricing changes parts of this page. See [the release guide](docs/BILLING_TIERED_PRICING.md) first.

All changes are additive. No financial history tables are dropped or truncated.

## Existing tables extended

### `billing_subscriptions`

Add:

- `pricing_model` (`legacy` | `managed_unit`), default `legacy`
- `subscribed_capacity`
- `pending_capacity`
- `pending_capacity_amount_minor`
- `credit_grant_anchor`
- `subscription_year_start`
- `grace_until`
- `customer_segment`

Existing rows stay `legacy` with null capacity.

### `billing_price_versions`

Add optional managed-unit snapshot fields via `billing_platform_config` and version items so published catalog versions remain readable. Managed-unit rates are stored as versioned config keys and copied onto a published version item.

### `properties`

Add:

- `billing_management_level` (`whole_home` | `room` | `bed`)
- `billing_let_mode` (`joint` | `individual`)
- `billing_inspection_only`
- `billing_offboarded_at`
- `billing_offline_retained`

### `blocks`

Add `billing_offboarded_at`.

### `billing_webhook_events`

Add `attempt_count`, `last_error`, `organization_id`.

### `credit_batches.metadata_json`

Store `origin` (`included` | `purchased` | `legacy`), `grantKey`, `subscriptionYear`, `quarterIndex`. No column drop.

## New tables

### `billing_managed_units`

Stable org-scoped unit rows with parent, source property/room, management level, status, exclusion reason, actor, timestamps.

Unique: `(organization_id, source_type, source_id)`.

### `billing_credit_reservations`

One active reservation per organisation + report scope. Status: `reserved` | `committed` | `released` | `expired`.

### `billing_quotes`

Capacity and top-up quotes: before/after capacity, amounts, tax, proration, credits, provider preview id, status.

### `ivy_cost_ledger`

Internal IVY cost rows. No raw conversation text.

### `billing_reconciliation_runs`

Daily mismatch flags for finance review.

## Indexes

- managed units by organisation + status
- reservations by organisation + scope
- quotes by organisation + status
- IVY cost by organisation + created_at

## Grants

After creating tables as `creativecloud`:

```sql
GRANT SELECT, INSERT, UPDATE, DELETE ON billing_managed_units TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON billing_credit_reservations TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON billing_quotes TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON ivy_cost_ledger TO inspect360;
GRANT SELECT, INSERT, UPDATE, DELETE ON billing_reconciliation_runs TO inspect360;
```

## Rollback / compensation

- Feature flag off returns checkout to legacy catalog
- New tables can remain unused
- Do not delete credit batches, invoices, or subscriptions
- Capacity changes that fail payment leave the previous paid capacity in place
