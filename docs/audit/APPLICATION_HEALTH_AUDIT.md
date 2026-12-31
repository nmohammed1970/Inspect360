# Inspect360 — Application Health Audit

**Audit date:** 2026-03-02  
**Scope:** Full repository (client, server, shared, mobile, deployment) — **read-only**  
**Constraint:** No source changes, no schema changes, no production queries executed  

## Evidence confidence legend

| Label | Meaning |
|-------|---------|
| **Measured** | Confirmed in source (line counts, code patterns, package versions) |
| **Estimated** | Strong code-pattern risk; runtime impact not profiled in this pass |
| **Limitation** | Could not verify (no prod EXPLAIN, no APM, no bundle analyzer run) |

---

## 1. Architecture overview (verified)

Inspect360 is a **monolithic Node/Express + React SPA** with a shared Drizzle schema and optional Expo mobile client.

| Layer | Technology (from `package.json` / source) |
|-------|-------------------------------------------|
| Runtime | Node `>=26`, TypeScript 5.6, ESM |
| Backend | Express 4.21, Passport local + `express-session` + `connect-pg-simple` |
| ORM | Drizzle ORM 0.39 + `pg` Pool |
| Frontend | React 18.3, Vite 5.4, Wouter 3.3, TanStack Query 5.60, Tailwind 3.4 / Radix |
| DB | PostgreSQL (Contabo Docker per project rules) |
| Files | Local filesystem object store (`server/objectStorage.ts`) with ACL helpers; `@google-cloud/storage` also present |
| PDF | Puppeteer / puppeteer-core + `@sparticuz/chromium`, pool in `server/pdfBrowserPool.ts`, heavy logic in `server/pdfService.ts` (~2.1k lines) |
| AI | OpenAI SDK 6.x (Vision / Responses API) embedded mainly in `server/routes.ts` |
| STT | Whisper providers under `server/stt/` + ffmpeg |
| Email | Resend (`server/resend.ts`) |
| Billing | Stripe 20.x under `server/billing/` |
| Realtime | `ws` + messaging fanout |
| Integrations | Reapit worker, Fixflo tables/config, HMO module |
| Deploy | Caddy reverse proxy implied (`trust proxy` in `server/index.ts`), Docker Chromium flags |

### Critical structural facts (Measured)

| Artifact | Size / scale |
|----------|----------------|
| `server/routes.ts` | **~35,683 lines**, **~549** `app.get/post/...` registrations |
| `server/storage.ts` | **~6,211 lines** data-access façade |
| `shared/schema.ts` | **~3,944 lines** |
| `client/src/pages/InspectionCapture.tsx` | **~3,421 lines** |
| `client/src/pages/Maintenance.tsx` | **~3,168 lines** |
| `client/src/App.tsx` | **~1,106 lines**, **eager imports of all pages** (no `React.lazy`) |
| Background work | Multiple `setInterval` schedulers in `server/index.ts` (entitlements, rent, billing, HMO, Reapit) — **not a dedicated job queue** |

Communication model: browser/mobile → HTTP/JSON (cookie session) → Express handlers → Drizzle/`storage` → PostgreSQL; files via `/objects` + ACL; PDFs generated in-process via Chromium; AI called synchronously from request handlers.

---

## 2. Overall health verdict

**The application is feature-rich and operationally capable, but performance and maintainability are constrained by architectural concentration and cache-hostile client defaults.**

Primary “why it feels slow” drivers (highest confidence):

1. **Client defeats caching** — `staleTime: 0` plus `Date.now()` cache-busters on every React Query GET (`client/src/lib/queryClient.ts`).
2. **Dashboard loads entire org datasets into Node memory** then filters in JS (`/api/dashboard/stats` in `server/routes.ts` ~19897+).
3. **Aggressive polling** — Inspection Report polls inspection + entries **every 1s in background** (`InspectionReport.tsx` ~333–350).
4. **No route-level code splitting** — all major pages imported eagerly in `App.tsx`.
5. **Missing `organization_id` indexes** on core tables (`properties`, `blocks`, `compliance_documents`, `maintenance_requests`) in `shared/schema.ts` / deployment schema sample.
6. **God-file backend** — nearly all HTTP surface lives in one 35k-line module.

None of the above required production metrics to identify; they are structural. Runtime latency numbers are **Estimated** until instrumented.

---

## 3. Major performance problems

See `PERFORMANCE_AUDIT.md` for full IDs. Summary:

| Area | Severity | Top issue |
|------|----------|-----------|
| Frontend network | **HIGH** | Global cache-bust + staleTime 0 |
| Frontend bundle | **HIGH** | Eager page imports |
| Frontend polling | **HIGH** | 1s report polling |
| Backend dashboard | **HIGH** | Full-table org fetch + in-memory aggregates |
| Database indexes | **HIGH** | Core org filters without indexes in schema |
| PDF / AI | **MEDIUM–HIGH** | Sync Chromium + Vision on request path |
| Images | **MEDIUM** | Limited thumbnail pipeline; galleries without virtualization |
| Connection pool | **MEDIUM** | Default `pg.Pool` with no tuned `max`/timeouts |

---

## 4. Code quality & technical debt

- **Monolithic routes + storage** impede review, testing, and safe performance work.
- **Duplicate PDF dashboard endpoints** (GET and POST variants both exist in `routes.ts`).
- **Marketplace** page is a stub redirect but still wired into routing/nav types.
- **Dual spreadsheet libraries** (`exceljs` used; `xlsx` has **no import references** → probably unused dependency).
- Large UI pages mix data fetching, business rules, and presentation.
- Domain modules that *are* extracted (rent, communications, messaging, billing, HMO) coexist with the monolith — inconsistent modularity.

---

## 5. Dead code findings (summary)

See `DEAD_CODE_AUDIT.md`.

Highlights:

- `xlsx` package: **Probably unused**.
- Marketplace purchase UX: **stub / redirected** — route still active.
- Billing `*.test.ts` files referenced by `runAllBillingTests.mjs` and `TEST_EXECUTION_REPORT.*`: **missing from tree** (Confirmed absent).
- Large folders (`Communication hub and tenancy`, `rent managment`, `temp_docx`, `attached_assets`): **Needs verification** — treat as docs/assets, not app runtime, until proven otherwise.

---

## 6. Duplicate code findings (summary)

See `ARCHITECTURE_AUDIT.md`.

- Status/tone helpers are partly centralized (`shared/statusPriorityStyles.ts`) but many pages still inline badge logic.
- Multiple PDF generators (`pdfService`, inspection/HMO/portfolio/property-history/maintenance document PDFs).
- Parallel “list everything for org” storage methods vs newer paginated APIs (e.g. `listPropertiesPage` exists while dashboard still uses full lists).

---

## 7. Database concerns

See `DATABASE_AUDIT.md`.

- Schema lacks org indexes on several hottest tables.
- Dashboard and similar endpoints pull **SELECT \*** style full rows for aggregation.
- Pool untuned.
- **Limitation:** No `EXPLAIN ANALYZE` against Contabo prod/dev in this audit.

---

## 8. Security concerns

See `SECURITY_AUDIT.md`.

Positive: session cookies `httpOnly` + `secure` in production; webhook raw-body handling; ACL module for objects; log redaction helpers.

Risks: sparse global rate limiting (messaging-local); rich-text `dangerouslySetInnerHTML`; large JSON body limits (35MB) for audio; org isolation must be continuously audited inside the 35k-line routes file; IDOR regressions are hard to review at this size.

---

## 9. Reliability concerns

- In-process Chromium PDF + AI + ffmpeg on the API process — resource contention under load.
- Multiple overlapping hourly/daily `setInterval` jobs on the same Node process — no distributed lock mentioned for multi-instance deploys (**Estimated** risk if scaled horizontally).
- PDF browser pool is single shared browser — good for warm start, risk if Chromium hangs.
- Client polling can amplify load during incidents.

---

## 10. Testing gaps

- **No Vitest/Jest/Playwright harness** in root `package.json` scripts beyond ad-hoc `tsx` billing runners.
- Referenced billing/unit test files are **not present** in the workspace (Confirmed).
- Critical workflows (capture, gallery, PDF, org authz, tenant portal) lack automated regression suites in-repo.
- Manual plans exist under `docs/` but are not executable CI gates.

---

## 11. Observability

Present: basic request logging with redaction (`server/index.ts`), `console.log` timing in places, `/api/health`.

Missing for performance work: structured slow-query logs, p95 API metrics, frontend RUM, PDF duration histograms, AI token/latency metrics, DB pool wait metrics.

**Limitation:** No APM vendor installed; do not add paid monitoring without approval.

---

## 12. Recommended north star (non-breaking)

1. Restore client caching + stop URL cache-busting.  
2. Replace dashboard full-load aggregations with SQL aggregates / materialized summaries.  
3. Add missing org indexes (additive migrations only, after EXPLAIN on staging).  
4. Lazy-load routes.  
5. Cap / condition polling.  
6. Incrementally carve `routes.ts` into domain routers **without** behavior changes.  
7. Rebuild a minimal automated smoke + authz + billing test set.

Await approval before any implementation (`IMPROVEMENT_ROADMAP.md`).
