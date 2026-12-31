# Inspect360 — Performance Audit

**Audit mode:** read-only code analysis  
**Runtime profiling:** not performed  
**Production EXPLAIN:** not performed  

Severity: CRITICAL / HIGH / MEDIUM / LOW  
Evidence type: Measured | Estimated | Limitation

---

## PERF-FE-001 — React Query globally disables effective caching

| Field | Detail |
|-------|--------|
| **Module** | Frontend data layer |
| **Location** | `client/src/lib/queryClient.ts` ~86–125 |
| **Root cause** | Defaults: `staleTime: 0`, `refetchOnMount: true`. Default `queryFn` appends `?t=${Date.now()}` / `&_t=` and sets `cache: "no-store"` + no-cache headers. |
| **Evidence** | Measured — every default GET is unique-URL + uncacheable. |
| **Impact** | Navigating between pages refetches org data repeatedly; CDN/browser HTTP cache useless; amplifies backend load. Strong contributor to “app feels slow.” |
| **Severity** | **HIGH** |
| **Solution** | Remove URL cache-busters; set sensible `staleTime` (e.g. 30–120s) per domain; keep `credentials: "include"`; invalidate explicitly after mutations. |
| **Expected benefit** | Estimated 30–70% fewer GETs on typical staff navigation; faster perceived page switches. |
| **Tests** | Regression: mutation still refreshes lists; entitlement lock still triggers; auth 401 behavior unchanged. |

---

## PERF-FE-002 — No route-level code splitting

| Field | Detail |
|-------|--------|
| **Module** | SPA bootstrap |
| **Location** | `client/src/App.tsx` lines 12–100+ (eager page imports); **no** `React.lazy` / `import()` matches in App |
| **Root cause** | Entire staff/tenant/admin page graph bundled into initial JS parse/eval path. |
| **Evidence** | Measured — grep found zero `lazy(` in App; 80+ page imports. |
| **Impact** | Slow first load / Time-to-interactive on mid devices. |
| **Severity** | **HIGH** |
| **Solution** | Wrap route components in `React.lazy` + `Suspense`; keep shell/auth eager. |
| **Expected benefit** | Estimated large reduction in initial JS (measure with `vite build` rollup output — Limitation until measured). |
| **Tests** | Smoke all shells: staff, tenant, admin, public quote/invoice. |

---

## PERF-FE-003 — Inspection Report 1-second dual polling

| Field | Detail |
|-------|--------|
| **Module** | Inspection report UI |
| **Location** | `client/src/pages/InspectionReport.tsx` ~328–351 |
| **Root cause** | Two queries poll every `1000ms` with `refetchIntervalInBackground: true`, `staleTime: 0`, `gcTime: 0`. |
| **Evidence** | Measured |
| **Impact** | While report open (even backgrounded), ~2 req/s/user continuously; multiplies with open tabs. |
| **Severity** | **HIGH** |
| **Solution** | Poll only while AI/PDF job in progress; backoff (2s→10s); stop in background; prefer websocket/event if available. |
| **Expected benefit** | Orders-of-magnitude fewer requests on report pages. |
| **Tests** | AI progress still updates; offline/reconnect; no stale photo after upload completion. |

---

## PERF-FE-004 — Dashboard + sidebar minute polling stack

| Field | Detail |
|-------|--------|
| **Module** | Staff shell |
| **Location** | `Dashboard.tsx` ~310, ~348; `app-sidebar.tsx` ~93; others at 60s |
| **Root cause** | Multiple independent 60s intervals plus cache-busting GETs. |
| **Evidence** | Measured |
| **Impact** | Constant background traffic even on idle dashboards. |
| **Severity** | **MEDIUM** |
| **Solution** | Single shared “org pulse” query; longer intervals; pause when document hidden. |
| **Expected benefit** | Lower idle API/DB load. |
| **Tests** | Badge counts still update within SLA. |

---

## PERF-FE-005 — Giant page components do too much work

| Field | Detail |
|-------|--------|
| **Module** | Capture / Maintenance / Dashboard / PropertyDetail |
| **Location** | `InspectionCapture.tsx` (~3421 lines), `Maintenance.tsx` (~3168), `Dashboard.tsx` (~1789), `PropertyDetail.tsx` (~1542) |
| **Root cause** | Monolithic pages: many hooks, queries, and render paths in one file. |
| **Evidence** | Measured line counts |
| **Impact** | Harder to optimize renders; higher chance of unnecessary subtree updates (Estimated). |
| **Severity** | **MEDIUM** |
| **Solution** | Extract presentational sections and query hooks; avoid blanket `useMemo` — profile first. |
| **Expected benefit** | Maintainability + targeted render fixes. |
| **Tests** | Existing manual workflows for capture/maintenance. |

---

## PERF-FE-006 — Lists/galleries lack virtualization

| Field | Detail |
|-------|--------|
| **Module** | Galleries, tables, request lists |
| **Location** | No `useVirtual` / virtualizer usage under `client/src` (Measured grep) |
| **Root cause** | Full DOM for large photo/entry lists. |
| **Impact** | Scroll jank on large inspections (Estimated). |
| **Severity** | **MEDIUM** |
| **Solution** | Virtualize gallery grids and long tables (>100 rows). |
| **Expected benefit** | Stable FPS on large captures. |
| **Tests** | Gallery assign/select still works; keyboard a11y. |

---

## PERF-BE-001 — `/api/dashboard/stats` loads entire org collections

| Field | Detail |
|-------|--------|
| **Module** | Dashboard API |
| **Location** | `server/routes.ts` ~19897–20287; especially ~19926–19933 |
| **Root cause** | `Promise.all` of `getPropertiesByOrganization`, `getInspectionsByOrganization`, `getComplianceDocuments`, `getMaintenanceByOrganization`, `getTenantAssignmentsByOrganization`, then **JS filter/aggregate**. |
| **Evidence** | Measured code path; scales with org size (Estimated latency growth). |
| **Impact** | High memory + CPU + DB IO on every dashboard open / 60s poll. |
| **Severity** | **HIGH** |
| **Solution** | SQL `COUNT`/`FILTER` aggregates with org + date predicates; return capped alert lists (`LIMIT`); cache 30–60s per org+filter key. |
| **Expected benefit** | Estimated multi-second → sub-second for large orgs (verify on staging). |
| **Tests** | Alert counts match current UI for fixture orgs; module gates unchanged. |

---

## PERF-BE-002 — Full-list storage helpers used for analytics-style endpoints

| Field | Detail |
|-------|--------|
| **Module** | `DatabaseStorage` |
| **Location** | `server/storage.ts` `getPropertiesByOrganization` ~1340 (`select()` all columns); `getInspectionsByOrganization` ~1668 (dual property+block queries + joins) |
| **Root cause** | Reusable “get all” APIs invited into hot paths; pagination exists (`listPropertiesPage` ~1348) but not used by dashboard. |
| **Evidence** | Measured |
| **Impact** | Unnecessary column payload + duplicate inspection query shapes. |
| **Severity** | **HIGH** |
| **Solution** | Prefer aggregate queries; keep full-list helpers for exports only. |
| **Expected benefit** | Smaller payloads, less GC pressure. |
| **Tests** | Export/report paths still complete. |

---

## PERF-BE-003 — Untuned PostgreSQL pool

| Field | Detail |
|-------|--------|
| **Module** | DB connectivity |
| **Location** | `server/db.ts` — `new Pool({ connectionString })` only |
| **Root cause** | No `max`, `idleTimeoutMillis`, `connectionTimeoutMillis`, statement timeout. |
| **Evidence** | Measured |
| **Impact** | Under burst (polling + dashboard), pool wait / saturation possible (Estimated). |
| **Severity** | **MEDIUM** |
| **Solution** | Configure pool from env; add statement timeout for interactive requests; monitor waiting clients. |
| **Expected benefit** | More predictable latency under concurrency. |
| **Tests** | Load smoke on staging; no connection leaks on PDF/AI. |

---

## PERF-BE-004 — PDF generation on request thread with Chromium

| Field | Detail |
|-------|--------|
| **Module** | PDF |
| **Location** | `server/pdfBrowserPool.ts`, `server/pdfService.ts` (~2099 lines), multiple `routes.ts` PDF endpoints |
| **Root cause** | HTML→PDF via Puppeteer in API process; shared browser pool (good) but still CPU/RAM heavy; large images may be embedded (see inspection PDF photo helpers). |
| **Evidence** | Measured architecture; duration **Limitation** without timings |
| **Impact** | Concurrent PDF requests contend with interactive APIs. |
| **Severity** | **MEDIUM–HIGH** |
| **Solution** | Keep Puppeteer short-term; ensure image downscale before embed; queue/limit concurrency; optional async “generate then download” for large reports. **Do not replace engine without migration plan.** |
| **Expected benefit** | Fewer API timeouts; stabler memory. |
| **Tests** | Golden PDF smoke (page count, key sections); logo/brand theme. |

---

## PERF-BE-005 — AI Vision calls synchronous in HTTP handlers

| Field | Detail |
|-------|--------|
| **Module** | InspectAI / comparisons |
| **Location** | `server/routes.ts` (many `getOpenAI().responses.create` call sites; 60s timeout ~10473+) |
| **Root cause** | Request waits on OpenAI; large image payloads possible despite `imageForAi.ts` resize helpers. |
| **Evidence** | Measured presence; token usage **Limitation** |
| **Impact** | Long requests, worker blockage, user-facing spinners. |
| **Severity** | **HIGH** (when AI features used) |
| **Solution** | Enforce downscale; cache analysis by image hash; job status for multi-photo; avoid duplicate sequential Vision calls where one pass suffices. |
| **Expected benefit** | Lower token cost + fewer timeouts. |
| **Tests** | Analysis quality fixtures; idempotent re-run. |

---

## PERF-BE-006 — Duplicate dashboard PDF routes

| Field | Detail |
|-------|--------|
| **Module** | Reports |
| **Location** | `routes.ts` GET `/api/reports/dashboard/pdf` ~14237 and POST ~36400 |
| **Root cause** | Two implementations likely fetching similar heavy stats. |
| **Evidence** | Measured dual registrations |
| **Impact** | Maintenance hazard; possible double logic drift; wasted work if both used. |
| **Severity** | **MEDIUM** |
| **Solution** | Confirm clients; consolidate to one path. |
| **Expected benefit** | Less duplication; one optimization point. |
| **Tests** | Both old clients if any; prefer feature flag period. |

---

## PERF-IMG-001 — Thumbnail pipeline limited

| Field | Detail |
|-------|--------|
| **Module** | Images |
| **Location** | `sharp` used for banners/AI (`routes.ts`, `imageForAi.ts`, HMO pipeline); no general on-upload thumbnail service found |
| **Root cause** | Galleries often consume original object URLs via `PreviewableImage`. |
| **Evidence** | Measured pattern + prior plan `docs/image-loading-ux-implementation-plan.md` |
| **Impact** | High bandwidth on gallery scroll (Estimated). |
| **Severity** | **MEDIUM** |
| **Solution** | Generate web-sized derivatives on upload; serve thumbs in grids; full res in lightbox only. |
| **Expected benefit** | Faster galleries on mobile/desktop. |
| **Tests** | Upload→thumb→lightbox; HEIC paths. |

---

## PERF-DB-001 — Missing organization indexes on core tables

See `DATABASE_AUDIT.md` (DB-001). Severity **HIGH**.

---

## Observability KPIs (to establish baselines)

| KPI | How to measure (no new paid SaaS required) |
|-----|--------------------------------------------|
| API p50/p95 | Extend existing request logger with duration buckets |
| `/api/dashboard/stats` duration | Dedicated timer log + org size metadata |
| DB pool waits | `pg` pool event counters |
| PDF duration | Timer around `withPdfPage` |
| AI duration/tokens | Log per InspectAI call |
| Frontend TTI / JS size | `vite build` artifact sizes; optional Lighthouse locally |
| Polling rate | Count GETs/min from access logs for report routes |

**Limitation:** This audit did not capture live baselines from Contabo.
