# Billing test execution report

Generated: 2026-12-25T10:34:36.038Z

**Automated:** 12 passed, 1 failed, 0 blocked
**Manual / E2E untested:** 4 (see TEST_PLAN.md)

| ID | Phase | Suite | Result | ms |
|----|-------|-------|--------|----|
| FIN-UNIT | A/C/E | Financial math (photos, SMS, 10×, floor, proration, readonly, freeze) | **passed** | 4133 |
| CAT-UNIT | A | Catalog validation core | **passed** | 4101 |
| CAT-BOUND | A | Catalog validation boundaries + seed | **passed** | 4073 |
| WH-IDEM | B | Webhook idempotency / duplicate / recovery | **passed** | 3932 |
| WF-GUARD | C/E/F | Workflow guards (capture, evidence, authz, freeze) | **passed** | 4011 |
| ENT | C | Entitlement + zero-credit capture | **passed** | 4034 |
| MU-PRICE | tiered | Tiered pricing and calendar rules | **passed** | 3784 |
| MU-CREDIT | tiered | Credit grants, expiry and usage order | **passed** | 12516 |
| MU-RACE | tiered | Concurrent grants and usage | **passed** | 7382 |
| MU-SUBS | tiered | Subscriptions on the Stripe sandbox | **passed** | 462787 |
| MU-PACKS | tiered | Packs, refunds and contracts on the Stripe sandbox | **passed** | 116188 |
| MU-HTTP | tiered | Routes, roles and signed webhooks | **passed** | 27718 |
| MU-E2E | tiered | Browser journeys | **failed** | 823872 |

## Untested (manual — do not skip)
- [ ] Zero-credit offline capture on a device
- [ ] SMS delivery through the live provider
- [ ] Inspection-company checkout and trial credits
- [ ] Stripe webhook delivery to the deployed server
