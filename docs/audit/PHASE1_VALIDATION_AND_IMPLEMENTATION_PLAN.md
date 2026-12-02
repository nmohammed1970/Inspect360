# Phase 1 — Validation & Implementation Plan (Awaiting Approval)

**Date:** 2026-03-02  
**Branch for work (when approved):** `develop` (currently checked out)  
**Status:** Validation complete — **no implementation started**

This document re-validates the five Phase 1 findings against the live codebase and proposes a safe, one-task-at-a-time execution plan.

---

## Validation summary

| # | Finding | Verdict | Confidence |
|---|---------|---------|------------|
| 1 | React Query cache bypass | **Verified problem** | High |
| 2 | Inspection Report 1s polling | **Verified problem (worse than audit)** | High |
| 3 | Dashboard stats full-table load | **Verified problem** | High |
| 4 | Missing PostgreSQL org indexes | **Schema-verified; prod inventory still required** | Medium–High |
| 5 | Missing critical tests | **Verified** (scripts point at absent files) | High |

Baselines in this pass are **structural** (code paths, request multiplicity). Live Contabo `EXPLAIN ANALYZE` / API timings were **not** run here (limitation). Staging measurements are gated before DB/stats changes.

---

## Finding 1 — React Query caching / timestamp bypass

### Actual implementation

File: `client/src/lib/queryClient.ts`

1. Default `queryFn` (`getQueryFn`) builds URL as `queryKey.join("/")`, then appends `?t=${Date.now()}` or `&_t=${Date.now()}` (lines 88–91).
2. Fetch uses `cache: "no-store"` and anti-cache headers (lines 93–99).
3. Defaults: `staleTime: 0`, `refetchOnMount: true`, `refetchOnWindowFocus: false` (lines 111–119).
4. `apiRequest` (mutations/manual calls) also forces `cache: "no-store"` (lines 56–76) — separate from React Query GETs.

### Root cause

Intentional “never cache” policy defeats:

- Browser HTTP cache  
- Any intermediary cache  
- React Query’s ability to reuse **fresh** in-memory data usefully across remounts when combined with `staleTime: 0` + `refetchOnMount: true`

Note: React Query still keys cache by `queryKey` (not the busted URL), so the timestamp mainly forces a **network** round-trip on every refetch, not a separate RQ cache entry.

### Affected surface

- **All** `useQuery` calls that rely on the default `queryFn` (majority of staff/tenant/admin reads).
- Pages with **custom** `queryFn` (e.g. Dashboard stats/inbox) skip the timestamp buster but still inherit `staleTime: 0` unless overridden.
- Mutations: widespread `invalidateQueries` (1000+ call sites across client) — these remain the freshness mechanism after writes.

### Dependencies / risks

| Risk | Detail | Mitigation |
|------|--------|------------|
| Stale lists after navigation | Raising `staleTime` without invalidation gaps | Keep mutation invalidations; start with modest staleTime (30s); keep `refetchOnMount: true` only when stale |
| Auth/user freshness | `/api/auth/user` must not lag after login/logout | Explicit invalidate on auth mutations (already in `useAuth`); optionally `staleTime: 0` for auth query only |
| Entitlement lock | Relies on error codes in fetch path | Unchanged if `throwIfResNotOk` preserved |
| Query keys with querystrings | Some keys embed `?` (e.g. maintenance by inspectionId) | Removing `_t` does not break those keys |

### Verified vs assumption

| Claim | Status |
|-------|--------|
| Timestamp appended on default GETs | **Verified** |
| Causes measurable latency for users | **Estimated** (no RUM baseline yet) |
| Safe to remove buster if invalidations kept | **Verified** pattern-wise |

### Proposed change (Task A — when approved)

**Files:** `client/src/lib/queryClient.ts` only (no page rewrites).

**Changes:**

1. Remove `Date.now()` URL cache-buster from `getQueryFn`.  
2. Keep `credentials: "include"`.  
3. Soften defaults carefully:
   - `staleTime: 30_000` (30s)  
   - Keep `refetchOnWindowFocus: false`  
   - Keep `refetchOnMount: true` (refetch only if stale — RQ default behaviour with staleTime)  
4. Do **not** change `apiRequest` in this task (mutations stay no-store).  
5. Optional follow-up (same task if small): document that auth query can override `staleTime: 0` in `useAuth` if needed after smoke test.

**Why:** Cuts redundant network GETs on remount/navigation without changing API contracts.

**Regressions to watch:** Create property → navigate to list; capture photo → report; billing credit refresh; tenant request create.

**Tests:** Manual smoke matrix below; no automated UI suite exists.

**Rollback:** Revert single-file commit.

**Expected benefit:** Large reduction in duplicate GETs (estimate 30–70% on navigation-heavy sessions). Measure: DevTools Network count for a fixed click path before/after.

---

## Finding 2 — Inspection Report one-second polling

### Actual implementation

File: `client/src/pages/InspectionReport.tsx`

**Three concurrent refresh mechanisms (verified):**

| Mechanism | Location | Behaviour |
|-----------|----------|-----------|
| `useQuery` `refetchInterval: 1000` + `refetchIntervalInBackground: true` | ~328–337 (inspection) | Poll forever, including background |
| Same for entries | ~341–350 | Second 1 Hz stream |
| `setInterval` every 1000ms calling `invalidateQueries` + `refetch*` | ~395–401 | **Third** stream; duplicates RQ polling |
| `visibilitychange` refetch | ~407–420 | Extra on tab focus (reasonable) |

Also: `staleTime: 0`, `gcTime: 0`, `refetchOnMount: "always"`.

### Root cause

“Real-time” intent for photos/AI notes implemented as unconditional 1 Hz polling **plus** a redundant interval. No job/progress gate found driving the interval (status mutations invalidate explicitly ~487–489).

### Affected endpoints (per open report tab)

- `GET /api/inspections/:id` (via key `["/api/inspections", id]` → default fn → `/api/inspections/:id?t=…`)  
- `GET /api/inspections/:id/entries`  

Rough load: **≥2–4 requests/second/tab** while report is mounted (RQ interval + setInterval overlap).

### Dependencies / risks

| Risk | Mitigation |
|------|------------|
| Missed photo/AI note updates while viewing report | Keep visibility refetch; poll only while document visible; use longer interval (5–10s) or pause when idle |
| Comparison auto-create progress | Uses local state/`setComparisonProgress`, not this poll |
| Status/maintenance mutations | Already invalidate on success |

### Verified vs assumption

| Claim | Status |
|-------|--------|
| 1s RQ polling exists | **Verified** |
| Redundant setInterval exists | **Verified** (audit understated severity) |
| Needed for correctness 24/7 | **Assumption rejected** — no progress flag gates it |

### Proposed change (Task B)

**Files:** `client/src/pages/InspectionReport.tsx` only.

**Changes:**

1. Remove the `setInterval` block (~395–401); keep one-time mount refetch if desired.  
2. Replace continuous 1s polling with:
   - `refetchInterval: false` by default, **or**  
   - `refetchInterval: (query) => document.visibilityState === 'visible' ? 10_000 : false`  
3. Keep `visibilitychange` handler.  
4. Raise `staleTime`/`gcTime` to sane values (e.g. 5–10s / default) so RQ can coalesce.  
5. Do not change report UI rendering or PDF generation.

**Why:** Removes accidental multi-poller and background hammering.

**Regressions:** Open report while capture continues in another tab; AI notes appearing; status dropdown; PDF generate.

**Rollback:** Revert file.

**Expected benefit:** From ~120+ req/min/tab → ≤6 req/min/tab (if 10s visible poll) or near-zero when idle + visibility-only.

---

## Finding 3 — Dashboard statistics queries

### Actual implementation

| Layer | Detail |
|-------|--------|
| API | `GET /api/dashboard/stats` — `server/routes.ts` ~19897–20290 |
| Auth/org | `isAuthenticated`; requires `user.organizationId`; all loads scoped by `orgId` |
| Modules | Compliance / rentals / tenancies / maintenance gated |
| Filters | `blockId`, `propertyId` query params; filter applied **in memory** after full org fetch |
| Data load | `Promise.all` of full org properties, blocks, inspections, compliance, maintenance, tenant assignments |
| Aggregations | Pure JS filters + 12-week trend loops |
| Rent | Separate `listOverdueRentPeriodsForOrganization(orgId, …)` when rentals on |
| Response | Fixed JSON: `totals`, `alerts` (+ lists capped at 10), `upcoming`, `kpis`, `risk`, `trends` |

Client: `Dashboard.tsx` ~299–311 — custom `queryFn` (no timestamp buster), `refetchInterval: 60000`. Also loads `/api/properties`, `/api/blocks`, maintenance inbox, credits.

Role UI: widgets/panels gated client-side (`visibleWidgets`, `isMaintenanceAdmin`, `PANEL_PERMISSIONS` nearby in routes). Stats payload itself is org-wide for authenticated org members (not role-filtered in the SQL/JS aggregate).

### Root cause

Hot path uses “load entire collections then aggregate” helpers (`getPropertiesByOrganization`, `getInspectionsByOrganization`, etc.) instead of SQL aggregates / narrow projections. Inspection helper runs **two** joins (property + block) filtering via `properties.organizationId` / `blocks.organizationId`, not `inspections.organization_id` index.

### Org isolation

**Verified preserved** on this endpoint: all storage calls take `orgId` from the session user. Optimization must keep that invariant.

### Verified vs assumption

| Claim | Status |
|-------|--------|
| Full org lists loaded | **Verified** |
| Response lists capped at 10 for alerts | **Verified** |
| Slow for large orgs | **Estimated** (scales with N; no staging timing yet) |
| Safe to change response shape | **Must not** — contract freeze |

### Proposed change (Task C) — two substeps, still one approved task with internal gate

**Goal:** Same JSON contract; less IO/CPU; org filters unchanged.

#### C1 (preferred first slice — lower risk)

**Files:**

- New: `server/dashboard/statsService.ts` (or keep inline initially)  
- `server/routes.ts` — replace body of `/api/dashboard/stats` to call service  
- Possibly thin helpers in `server/storage.ts` for **projected** reads used only by dashboard

**Approach:** Keep existing JS aggregation formulas byte-compatible, but feed them **narrow row sets**:

- Properties: `id, blockId` (and only fields used)  
- Inspections: fields used in filters/trends only; filter `inspections.organizationId = orgId` (use existing index)  
- Compliance / maintenance / assignments: org-scoped + needed columns only  
- Apply `blockId`/`propertyId` filters in SQL where possible  

**Do not** invent new KPI definitions in C1.

#### C2 (optional follow-up after C1 measurements)

Push counts/trends into SQL `COUNT(*) FILTER` / date_trunc. Only after golden comparison of C1 vs current on staging fixtures.

**Regressions:** All dashboard roles/widgets; module off → zeros; block/property filters; rent alerts; occupancy.

**Tests:** Fixture org with known overdue/expiring counts; compare old vs new JSON (deep equal ignoring key order).

**Rollback:** Revert service + route wiring.

**Expected benefit:** C1 — large payload/CPU cut; C2 — further latency cut. Measure `Date.now()` timing logs around handler on staging.

**Baseline step (before coding C1):** Add temporary duration + row-count logs on staging (or local) for one request — no behaviour change. Can be first commit inside Task C.

---

## Finding 4 — Missing PostgreSQL indexes

### Actual implementation (schema)

| Table | `organization_id` index in `shared/schema.ts` |
|-------|-----------------------------------------------|
| `inspections` | **Yes** — `inspections_organization_id_idx` |
| `properties` | **No** |
| `blocks` | **No** |
| `compliance_documents` | **No** |
| `maintenance_requests` | **No** |

`deployment/database_schema.sql` search also found no matching property/block/compliance_documents/maintenance_requests org indexes.

Paginated helpers already filter by `organizationId` (e.g. `listPropertiesPage`, `listComplianceDocumentsPage`, `getMaintenanceByOrganization`).

### Critical caveat

Indexes may have been added **manually** on Contabo and not reflected in schema. **Must inventory staging/prod before CREATE.**

### Proposed change (Task D)

**Order:**

1. On **staging** (`inspect360_dev` as `creativecloud`):  
   `\d properties` / `\di+` or `pg_indexes` for the four tables.  
2. If missing, additive migration only:

```sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS properties_organization_id_idx
  ON properties (organization_id);
-- same pattern for blocks, compliance_documents, maintenance_requests
```

3. Mirror definitions in `shared/schema.ts` table callbacks.  
4. `EXPLAIN (ANALYZE, BUFFERS)` for:
   - `SELECT id FROM properties WHERE organization_id = $1`  
   - compliance/maintenance org filters  
   - inspections by `organization_id` (already indexed) vs join-via-property  

**Files:** new `server/migrations/addCoreOrganizationIndexes.sql` (+ optional `.ts` runner consistent with existing migrations), `shared/schema.ts`.

**Org isolation:** Indexes do not change predicates; still require `organization_id` in WHERE.

**Risks:** Write amplification (low); `CONCURRENTLY` needs no transaction wrapping.

**Rollback:** `DROP INDEX CONCURRENTLY IF EXISTS …` (only if proven harmful).

**Expected benefit:** Faster org-scoped lists/dashboard inputs as row counts grow. Benefit may be small on tiny orgs (**measure**).

---

## Finding 5 — Missing / outdated critical tests

### Actual state

| Artifact | Status |
|----------|--------|
| `package.json` `test:billing` / `test:billing:all` | **Present** |
| `server/billing/runAllBillingTests.mjs` | **Present**; spawns 6 `tsx` suites |
| All six `*.test.ts` targets | **Absent on disk** (`Test-Path` false) |
| `TEST_EXECUTION_REPORT.*` | Stale; claims past passes |
| Broader vitest/jest/playwright | Not in root scripts |

### Root cause

Tests removed or never committed; runner/docs left behind → false confidence.

### Proposed change (Task E)

**Do not** invent a full suite in Phase 1. Minimal restore:

1. Recover from git history if possible (`git log --all -- '**/catalogValidation.test.ts'` etc.).  
2. If unrecoverable, implement a **thin** Phase 1 gate:
   - Financial math pure unit file (no DB) if logic still in `shared/`  
   - One cross-org authz smoke (HTTP against local/staging with two org fixtures) — only if harness already exists; otherwise document manual authz checklist for Tasks A–D  
3. Fix `package.json` scripts so they fail clearly if files missing (or point to restored paths).

**Regressions:** N/A for product; CI honesty improves.

**Rollback:** N/A.

---

## Cross-cutting: invalidation & freshness map

Mutations already call `invalidateQueries` across capture, maintenance, billing, settings, etc. Phase 1 caching relies on that.

**Do not** globally set long `staleTime` (minutes) in Task A.

Pages that opt into aggressive freshness today (report, some `staleTime: 0`) can keep overrides after Task A.

---

## Recommended execution order (one approval at a time)

| Order | Task | Why this order |
|-------|------|----------------|
| **1** | **B — Inspection Report polling** | Isolated file; huge load win; low product risk |
| **2** | **A — QueryClient caching** | Global but small diff; after B so report doesn’t still hammer |
| **3** | **E — Test script honesty / restore what git allows** | Safety net before backend/stats |
| **4** | **D — Index inventory + additive indexes on staging** | Helps C; no API change |
| **5** | **C — Dashboard stats (C1 projections, then optional C2)** | Highest behavioural risk; needs baselines + D |

---

## Per-task report template (after each implementation)

1. What changed  
2. Files modified  
3. Problem fixed  
4. Before/after measurements  
5. Tests run + results  
6. Remaining concerns  

Then **stop** for approval.

---

## Explicit non-goals for Phase 1

- Route code-splitting / `routes.ts` split  
- PDF engine change  
- Redis/job queue  
- Response contract changes  
- Production data deletes  
- Combining multiple tasks in one PR without approval  

---

## Approval checklist

Please reply with which tasks you approve to start, e.g.:

- Approve Task B only (recommended first)  
- Approve B then A  
- Approve full Phase 1 order as above  
- Amendments: …

Implementation will not start until you approve at least the first task.
