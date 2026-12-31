# Partner Programme — Test Strategy

## Launch gates (mandatory before public referral links)

### Test A — Channel precedence

1. Approve channel deal for org X (e.g. 30% quarterly).
2. Register/match org X via influencer link.
3. Collect first paid licence invoice £100 net eligible.
4. Expect: channel partner only; influencer £0; correct due date; replay-safe.

### Test B — Clean influencer

1. New org via influencer link, no channel deal.
2. Collect £100 net eligible licence.
3. Expect: influencer £20; due following calendar month; no duplicate on replay.

## Additional staging matrix

| Area | Cases |
|------|-------|
| Signup trial | Org trial still works; no commission until paid |
| Purchase | No Stripe plan trial; paid subscribe grants credits |
| Discount | Partner own 20%; public link gives customer £0 discount |
| Attribution | Lock at register; second click cannot steal |
| Sponsor | A sponsors B; A earns £0 from B’s customers |
| Refunds | Partial/full; no double reverse with credit note |
| Annual | £1,200 → £20×12 monthly accrual |
| Payouts | Maker ≠ checker; export ≠ paid; £25 threshold |
| Security | Partner isolation; unauthorized API 403 |
| Regression | `npm run test:billing`, `purchaseTrialRemoval.test.ts` |

## Automated vs planned

- Unit: payee resolver, commission math, annual allocation, attribution lock — **automated** in `partnerProgramme.test.ts`.
- Integration: webhook replay, checkout discount — **automated** where Stripe can be mocked; else staging checklist.
- E2E Tests A/B — **staging gate** with finance sign-off.
