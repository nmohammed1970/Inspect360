# Proration and quote examples

> Tiered pricing changes parts of this page. See [the release guide](docs/BILLING_TIERED_PRICING.md) first.

All amounts are integer pence, exclusive of VAT.

## Monthly quotes

| Units | Net |
| --- | --- |
| 1 | 7900 |
| 10 | 7900 |
| 25 | 7900 |
| 26 | 7900 |
| 27 | 8100 |
| 100 | 30000 |
| 1000 | 300000 |

The £79 minimum does not grant 26 units or 26 credits. Quarterly grant equals subscribed capacity.

## Annual quotes

Default annual price is £36 per unit with no minimum:

| Units | Net |
| --- | --- |
| 1 | 3600 |
| 10 | 36000 |
| 27 | 97200 |

Annual entitlement is `4 × subscribed capacity`, granted after successful annual payment.

## Capacity upgrade

If 10 units monthly (£79) upgrades to 30 units (£90) halfway through the period, the local preview uses remaining UTC fraction × price difference. Stripe invoice preview is preferred when a subscription exists. Extra included credits use remaining grant-window fraction, rounded down once.

Failed upgrade payment keeps the old capacity and grants no extra credits.

## Extra inspections

3 extra inspections = 900 pence ex VAT. Credits are granted only after checkout settlement.
