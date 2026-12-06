# Partner Programme — Requirements Gap Analysis

| Requirement | Spec | Existing | Gap | Priority |
|-------------|------|----------|-----|----------|
| Partner entity + statuses | §2, §6 | None | New tables/APIs/UI | P0 |
| Invite/approve/suspend | §2 | Admin invite patterns | Invite tokens + emails | P0 |
| Own 20% licence discount | §1 | No Stripe discounts | Paid checkout + change-plan coupon | P0 |
| Public `?ref=` attribution | §2 | None | Click store + lock at register | P0 |
| Channel deal precedence | §1A | None | `channel_deals` + payee resolver | P0 |
| Commission on collected revenue | §5 | `handleInvoicePaid` | Ledger + SKU eligibility | P0 |
| No commission on free trials | §1 | Signup org trial only | Accrue only on paid collection | P0 |
| Refund/dispute reversals | §5 | Missing webhooks | Add events + append-only reversals | P0 |
| Annual monthly accrual | §1 | N/A | Allocation service + policy | P0 |
| Partner portal tabs | §4 | Settings patterns | New Settings section | P0 |
| Eco Admin Partner Programme | §7 | Admin sidebar | New nav + pages | P0 |
| Maker-checker payouts | §8 | Flat admin | Admin grants + batch workflow | P0 |
| Statements PDF/CSV | §4, §8 | Puppeteer/CSV elsewhere | Generators | P0 |
| Sponsor (no MLM) | §3 | None | `sponsor_partner_id` only | P0 |
| Marketing / QR / forecasts | §4 P1 | Partial | Defer rich P1 | P1 |
| Automated bank payout | §10 P1 | None | Defer | P1 |
| MFA bank changes | §4 | None | Email OTP step-up | P0 |
| Feature flag | §10 | None | Env + platform config | P0 |

## Conflicts with existing behaviour

1. Eco Admin has no finance RBAC — must add grants before maker-checker.
2. Multi-currency catalog vs GBP-only pilot payouts — store source currency; block non-GBP payouts.
3. Dual billing stacks — commission only on Stripe billingV2 cash, never legacy admin invoices.
4. Purchase trial removed — do not design commission around Stripe `trialing`.
