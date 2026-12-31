# Partner Programme — Business Decisions

Confirmed commercial rules (no further approval required to treat as code rules): one payee per org; channel precedence; influencer 20%; own discount commission-free; no recruitment commission; Tests A/B launch gates; manual GBP payouts v1.

## Decision register (implementation defaults)

These are **adopted as versioned policy defaults** for build. Finance may change future `partner_policy_versions` without rewriting earned ledger rows.

| # | Decision | Spec proposal | **Adopted default for implementation** | Notes |
|---|----------|---------------|----------------------------------------|-------|
| 1 | Min payout | £25 ex-VAT | **2500 minor GBP** | `min_payout_minor` on policy |
| 2 | Attribution window | 90 days | **90 days** | `attribution_days` |
| 3 | Payout currency | GBP pilot | **GBP only** | Store source currency; block others |
| 4 | Annual commission | Accrue monthly over term | **`monthly_over_term`** | Deterministic + penny correction |
| 5 | Eligible SKUs | Licence + flagged add-ons | See SKU map below | Topups/SMS ineligible |
| 6 | Discount stacking | No stack | **Reject second discount** | |
| 7 | Post-termination | TBD | Stop new accruals; pay earned unpaid | |
| 8 | Refund recovery | Offset future | Negative ledger + hold | No auto bank debit |
| 9 | Channel schedules | Per deal | Store on deal | |
| 10 | Payout verification | Finance verify | Tracking OK while payout-blocked | |

## Eligible SKU map (adopted draft)

| Catalog code | Commission eligible | Notes |
|--------------|---------------------|-------|
| `pm_essentials`, `pm_professional`, `pm_business` | **Yes** | Recurring licence |
| `pm_enterprise` | **Yes** if billed via Stripe sub | Enquire/offline deals need finance evidence |
| `ai_inspector`, `ai_team` | **Yes** | Recurring AI licence |
| `ai_payg` / topup packs | **No** | One-off credits |
| SMS topups | **No** | |
| `addon_hmo`, `addon_props10`, `addon_user` | **No** until flagged | Set `commission_eligible` on catalog later |

Stored on `partner_policy_versions.eligible_plan_codes_json` and optional per-addon flags.
