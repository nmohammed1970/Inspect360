# Billing test execution report

Generated: 2026-12-28T12:48:46.373Z

**Automated:** 13 passed, 0 failed, 0 blocked
**Manual / E2E untested:** 4 (see TEST_PLAN.md)

| ID | Phase | Suite | Result | ms |
|----|-------|-------|--------|----|
| FIN-UNIT | A/C/E | Financial math (photos, SMS, 10×, floor, proration, readonly, freeze) | **passed** | 6061 |
| CAT-UNIT | A | Catalog validation core | **passed** | 6877 |
| CAT-BOUND | A | Catalog validation boundaries + seed | **passed** | 5294 |
| WH-IDEM | B | Webhook idempotency / duplicate / recovery | **passed** | 5190 |
| WF-GUARD | C/E/F | Workflow guards (capture, evidence, authz, freeze) | **passed** | 5622 |
| ENT | C | Entitlement + zero-credit capture | **passed** | 6428 |
| MU-PRICE | tiered | Tiered pricing and calendar rules | **passed** | 5917 |
| MU-CREDIT | tiered | Credit grants, expiry and usage order | **passed** | 14362 |
| MU-RACE | tiered | Concurrent grants and usage | **passed** | 10023 |
| MU-SUBS | tiered | Subscriptions on the Stripe sandbox | **passed** | 469348 |
| MU-PACKS | tiered | Packs, refunds and contracts on the Stripe sandbox | **passed** | 148234 |
| MU-HTTP | tiered | Routes, roles and signed webhooks | **passed** | 46780 |
| MU-E2E | tiered | Browser journeys | **passed** | 488590 |

## Untested (manual — do not skip)
- [ ] Zero-credit offline capture on a device
- [ ] SMS delivery through the live provider
- [ ] Inspection-company checkout and trial credits
- [ ] Stripe webhook delivery to the deployed server
