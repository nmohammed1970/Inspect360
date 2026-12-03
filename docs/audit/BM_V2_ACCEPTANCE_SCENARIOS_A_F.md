# Block Management V2 — Acceptance scenarios A–F (+ G note)

Pilot checklist mapped to master-spec acceptance scenarios. Mark each row when verified on a live org with BM enabled.

**Negative-path focus (role scoping):** clerks assigned as `blocks.manager_user_id` must only see/list those blocks on BM APIs; owners/compliance/maintenance_admin remain org-wide. Cross-block GETs should return **403** with `code: BM_BLOCK_SCOPE` (or empty lists when no assignment).

---

## Scenario A — Building hierarchy

| Check | Pass condition | Done |
|-------|----------------|------|
| A1 | Create common-area location under a block; asset binds to that `locationId` only | ☐ |
| A2 | Location move preview + move refuses cycles / cross-block parents | ☐ |
| A3 | Portfolio summary unit/block KPIs do not double-count the same property | ☐ |
| A4 | **Negative:** clerk not assigned to block B cannot list B locations (`BM_BLOCK_SCOPE`) | ☐ |

## Scenario B — Safety defect

| Check | Pass condition | Done |
|-------|----------------|------|
| B1 | Compliance obligation / finding is not “verified” until evidence review approve | ☐ |
| B2 | Compliance → job creates canonical maintenance request; unverified close blocked | ☐ |
| B3 | Reject verification reopens / keeps job actionable with notes required | ☐ |
| B4 | Safety pack export indexes approved evidence only | ☐ |
| B5 | BM Compliance → Open Compliance / job uses `ContextualLink` trail | ☐ |

## Scenario C — Consultation (S20)

| Check | Pass condition | Done |
|-------|----------------|------|
| C1 | Award blocked without legal + finance approval | ☐ |
| C2 | Consultation deliver creates Hub case + recipient snapshot / delivery evidence | ☐ |
| C3 | Exception/dispensation requires recorded legal basis before award path | ☐ |
| C4 | Expired deadline is flagged; not auto-approved | ☐ |
| C5 | Sub-flag `bm_s20` off → project APIs return `BM_SUBFLAG_OFF` | ☐ |

## Scenario D — Finance import (Stage 3 only)

| Check | Pass condition | Done |
|-------|----------------|------|
| D1 | Import budgets/balances → commit unlocks variance KPIs | ☐ |
| D2 | Replay / same source version does not duplicate committed totals | ☐ |
| D3 | Quarantine / out-of-balance / locked period blocks unsafe commit or requires authorised correction | ☐ |
| D4 | **Never** writes Rent Manager / rent ledger tables | ☐ |
| D5 | Finance without view permission is masked; Stage 4 demands not issued | ☐ |
| D6 | **Negative:** assigned clerk cannot read another block’s finance summary without scope | ☐ |

## Scenario E — Portal access

| Check | Pass condition | Done |
|-------|----------------|------|
| E1 | Portal packs (`bm_portals`) only expose audience-permitted sections | ☐ |
| E2 | Former owner: ownership transfer ends prior roles + revokes portal at effective date | ☐ |
| E3 | Resident/unit portal cannot see another unit’s private documents | ☐ |
| E4 | Contractor sees assigned job context only (canonical Maintenance rules) | ☐ |

## Scenario F — Reporting immutability

| Check | Pass condition | Done |
|-------|----------------|------|
| F1 | Publish freezes snapshot + template version; PDF / evidence index available | ☐ |
| F2 | Later job/compliance changes do not mutate published pack snapshot | ☐ |
| F3 | Correction creates new version and supersedes prior | ☐ |
| F4 | Hub case created on pack publish (non-fatal if Hub fails) | ☐ |
| F5 | Scheduled draft generation never auto-publishes | ☐ |

## Scenario G — Emergency (Hub escalation config)

Not a BM-owned workflow. Confirm existing Communications Hub escalation / urgent routing is configured for the pilot org; BM incident “emergency job” and Hub cases surface on director views via Hub — no separate BM escalation engine.

| Check | Pass condition | Done |
|-------|----------------|------|
| G1 | Urgent Hub case uses org escalation config; delivery/failure visible | ☐ |
| G2 | Insurance incident → emergency job lands in Maintenance | ☐ |

---

## Hub notify wiring (cross-cutting)

| Event | Implementation | Status |
|-------|----------------|--------|
| Pack publish | `publishClientPack` → `createCase` | Wired |
| Mobilisation evidence request | `requestMobilisationEvidence` → `createCase` | Wired |
| S20 consultation notices | `deliverConsultationNotice` → Hub building notice | Wired |
| Claim / broker notify | `notifyBrokerForClaim` → `createCase` | Wired |
| Insurance renewal reminders | `remindPolicyRenewal` → `createCase` | Wired |
| Document evidence request | documents Hub request path → `createCase` | Wired |
| Legal decision communicate | `communicateLegalCaseDecision` → `createCase` | Wired |

---

## Regression — BM flag off

With company module **`block_management` disabled** (and without relying on BM routes):

| Surface | Expectation | Done |
|---------|-------------|------|
| Legacy `/blocks` list/detail/create | Unchanged behaviour | ☐ |
| Maintenance jobs / work orders | Unchanged | ☐ |
| Compliance register | Unchanged | ☐ |
| Rent Manager | Unchanged; BM finance never touched rent tables | ☐ |
| Tenant portal | Unchanged | ☐ |
| BM routes `/api/block-management/*` | Blocked by `requireCompanyModule("block_management")` | ☐ |
| Sidebar / BM hub pages | Hidden or gated by `CompanyModuleRoute` | ☐ |

---

## Role scoping quick negatives

| Case | Expectation | Done |
|------|-------------|------|
| Clerk, `manager_user_id` = Block A only | Portfolio + BM lists show A only | ☐ |
| Clerk GET `/api/block-management/blocks/{B}/locations` | 403 `BM_BLOCK_SCOPE` | ☐ |
| Clerk GET pack/detail for Block B | 403 `BM_BLOCK_SCOPE` | ☐ |
| Owner / compliance | All org blocks on list/summary APIs | ☐ |
| Unassigned blocks | Not visible to clerks (strict assigned-only) | ☐ |
