# Inspect360 — Database Audit

**ORM:** Drizzle (`shared/schema.ts`, `server/db.ts`, `server/storage.ts`)  
**Engine:** PostgreSQL  
**EXPLAIN ANALYZE:** **Not run** (no production/staging interactive analysis in this audit — **Limitation**)

---

## 1. Connection pool

| Item | Finding |
|------|---------|
| Config | `new Pool({ connectionString: process.env.DATABASE_URL })` only — `server/db.ts` |
| Risk | Default `max` (~10) may be insufficient under polling + dashboard + PDF concurrency, or too high vs Postgres `max_connections` on Contabo |
| Recommendation | Env-driven `PG_POOL_MAX`, `idleTimeoutMillis`, `connectionTimeoutMillis`; set `statement_timeout` for interactive roles |
| Severity | **MEDIUM** |

---

## 2. Index findings

### DB-001 — Missing `organization_id` indexes on core tables (schema)

| Table | Schema indexes on `organization_id`? | Typical access |
|-------|--------------------------------------|----------------|
| `properties` | **No** index in `shared/schema.ts` | `WHERE organization_id = ?` everywhere |
| `blocks` | **No** | Same |
| `compliance_documents` | **No** | Dashboard + compliance lists |
| `maintenance_requests` | **No** | Dashboard + maintenance inbox |
| `inspections` | **Yes** (`inspections_organization_id_idx`) | But some queries join via `properties.organization_id` instead |

**Evidence:** Measured from `shared/schema.ts` table definitions; `deployment/database_schema.sql` also lacked matching `CREATE INDEX` hits for properties/blocks/compliance_documents/maintenance_requests org columns in search.

**Severity:** **HIGH** (Estimated full scans as data grows)

**Recommendation (additive only):**

```sql
-- Staging first; EXPLAIN ANALYZE before/after; CONCURRENTLY in prod window
CREATE INDEX CONCURRENTLY IF NOT EXISTS properties_organization_id_idx ON properties (organization_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS blocks_organization_id_idx ON blocks (organization_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS compliance_documents_organization_id_idx ON compliance_documents (organization_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS maintenance_requests_organization_id_idx ON maintenance_requests (organization_id);
-- Consider composites used by dashboards, e.g. (organization_id, status), (organization_id, expiry_date)
```

**Do not drop indexes** in this program without proving unused via `pg_stat_user_indexes`.

---

### DB-002 — Query pattern fights existing inspection org index

`getInspectionsByOrganization` joins inspections→properties and filters `properties.organizationId`, plus a second blocks query (`storage.ts` ~1668+).

Even with `inspections.organization_id` indexed, this path may not use it.

**Severity:** **MEDIUM–HIGH**  
**Fix:** Prefer `WHERE inspections.organization_id = $org` (column already exists) + optional joins for labels; single query.

---

## 3. Inefficient query patterns

### DB-003 — Load-all-then-aggregate

`/api/dashboard/stats` loads full collections then filters in Node (`routes.ts` ~19926+).

**Impact:** IO + memory linear in org size; alert lists unbounded unless sliced later in handler.  
**Severity:** **HIGH**  
**Fix:** SQL aggregates + `LIMIT` for alert samples.

### DB-004 — `select()` full rows for list/aggregate inputs

`getPropertiesByOrganization` selects all property columns including floor-plan JSON fields (`floorPlanAnalysisJson`, etc.) when only id/name/block may be needed for dashboard.

**Severity:** **MEDIUM**  
**Fix:** Explicit column lists / projections.

### DB-005 — Pagination inconsistency

`listPropertiesPage` exists (good) while many consumers still call full-list APIs.

**Severity:** **MEDIUM**

---

## 4. Transactions & locks

- Feature modules (billing, rent) show intentional transaction usage in places.  
- Dashboard path is read-only multi-query without snapshot consistency requirements — OK.  
- Multi-instance schedulers (`setInterval` in `index.ts`) without DB advisory locks → duplicate job risk if multiple app processes (**Estimated**).  
**Severity:** **MEDIUM** for horizontal scale.

---

## 5. Storage / data cleanliness (safe proposals only)

| Concern | Notes | Action |
|---------|-------|--------|
| Object files vs DB URLs | Orphans possible after failed uploads | Report-only script: list FS objects not referenced — **no delete** without backup |
| Session table | `connect-pg-simple` + expire index exists | Ensure session prune job/store TTL |
| AI analysis rows | Grow with photos | Retention policy business decision |
| Demo/SAMPLE data | Prior wipe scripts exist in history | Keep out of prod |
| `temp_docx` / assets folders | Repo clutter | Exclude from deploy |

**Cleanup procedure (proposal):**

1. Snapshot DB + object volume.  
2. Run read-only orphan report on staging.  
3. Quarantine candidates (move, don’t delete) for 30 days.  
4. Delete only with signed approval + rollback path.

---

## 6. Tenant / org isolation

All performance SQL must keep `organization_id` (or equivalent tenant scope) in every predicate.  
Never optimize by removing org filters.  
Composite indexes should **lead with** `organization_id`.

---

## 7. Suggested EXPLAIN candidates (staging only)

Run on **inspect360_dev** as `creativecloud` per project rules:

1. Properties by org (with/without proposed index).  
2. Inspections by `inspections.organization_id` vs join-via-property.  
3. Compliance by org + expiry range.  
4. Maintenance by org + status.  
5. Dashboard aggregate rewrite prototypes.

Record plans in this folder when available (`DATABASE_EXPLAIN_NOTES.md` — future).
