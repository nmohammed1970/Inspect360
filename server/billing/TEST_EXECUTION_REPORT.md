# Billing test execution report

Generated: 2026-12-22T16:25:51.081Z

**Automated:** 9 passed, 0 failed, 0 blocked
**Manual / E2E untested:** 10 (see TEST_PLAN.md)

| ID | Phase | Suite | Result | ms |
|----|-------|-------|--------|----|
| FIN-UNIT | A/C/E | Financial math (photos, SMS, 10×, floor, proration, readonly, freeze) | **passed** | 11267 |
| CAT-UNIT | A | Catalog validation core | **passed** | 4320 |
| CAT-BOUND | A | Catalog validation boundaries + seed | **passed** | 4508 |
| WH-IDEM | B | Webhook idempotency / duplicate / recovery | **passed** | 3942 |
| WF-GUARD | C/E/F | Workflow guards (capture, evidence, authz, freeze) | **passed** | 5284 |
| ENT | C | Entitlement + zero-credit capture | **passed** | 11223 |
| MU-PRICE | 2/3/6/8 | Managed-unit pricing, counting, trial default | **passed** | 10506 |
| MU-SEC | 9/10/13 | Managed-unit RBAC, webhook, and tamper guards | **passed** | 5084 |
| MU-DB | 12/13 | Managed-unit local schema | **passed** | 5699 |

## Untested (manual — do not skip)
- [ ] M1 Amounts vs Stripe confirmed transaction
- [ ] M2 Credit ledger vs payment/usage events
- [ ] M3 Duplicate Stripe webhook resend
- [ ] M4 Delayed/out-of-order webhook
- [ ] M5 Zero-credit offline capture E2E
- [ ] M6 Cross-tenant isolation live
- [ ] M7 Price freeze after publish live
- [ ] E2E full Checkout → trial credits journey
- [ ] E2E payment failure → read_only after 7 days
- [ ] E2E concurrent consume race
