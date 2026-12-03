# ADR — Block Management V2 Stage 4 Native Finance (gated)

**Status:** Accepted as **deferred / gated**  
**Date:** 2026-03-02

## Context

Spec Stage 4 optionally adds native demands, apportionment execution, bank feeds, and client-money controls. Stage 3 delivers read-only service-charge import/oversight only, and must never write Rent Manager ledgers.

## Decision

Do **not** implement native finance capabilities in the default V2 delivery.

Stage 4 requires a separate product decision with:
1. Specialist finance/legal sign-off  
2. Named accounting platform ownership  
3. Explicit entitlement / feature flag (beyond `bm_finance_import`)  
4. Dedicated ADR for client-money handling  

Until then, UI and APIs for demands, bank reconciliation, and payment initiation remain out of scope. `bm_finance_import` covers staging/commit of external balances only.

## Consequences

- Portfolio budget variance stays `Unavailable` until committed SC imports exist.
- Rent Manager remains the sole rent ledger.
- No accidental coupling of service charge to rent tables.
