# Inspect360 — Improvement Roadmap

**Status:** Awaiting approval — **no implementation until signed off**  
**Principle:** Incremental, non-breaking, measured, regression-tested  

Related reports: `APPLICATION_HEALTH_AUDIT.md`, `PERFORMANCE_AUDIT.md`, `DEAD_CODE_AUDIT.md`, `ARCHITECTURE_AUDIT.md`, `SECURITY_AUDIT.md`, `DATABASE_AUDIT.md`

---

## Phase 1 — Critical performance & reliability

### P1-1 Restore React Query caching (PERF-FE-001)

| | |
|--|--|
| **Priority** | P0 |
| **Complexity** | Low–Medium |
| **Risk** | Medium (stale UI if invalidation missed) |
| **Deps** | None |
| **Files** | `client/src/lib/queryClient.ts`; audit high-churn mutations |
| **Acceptance** | Default GETs no longer append `_t`/`t=` timestamps; documented staleTime policy; key screens still refresh after create/update/delete |
| **Regression** | Manual: properties list after create; inspection upload; billing portal; tenant home |

### P1-2 Fix Inspection Report polling (PERF-FE-003)

| | |
|--|--|
| **Priority** | P0 |
| **Complexity** | Low |
| **Risk** | Low–Medium |
| **Deps** | None |
| **Files** | `client/src/pages/InspectionReport.tsx` |
| **Acceptance** | No 1s background polling when idle; progress still updates during active jobs |
| **Regression** | AI analysis progress; photo appearance after capture |

### P1-3 Dashboard stats SQL aggregates (PERF-BE-001 / DB-003)

| | |
|--|--|
| **Priority** | P0 |
| **Complexity** | High |
| **Risk** | Medium (count drift) |
| **Deps** | Staging EXPLAIN; ideally DB-001 indexes |
| **Files** | `server/routes.ts` (or new `dashboardStatsService.ts`), `storage.ts` |
| **Acceptance** | Response JSON shape unchanged for Dashboard UI; p95 duration improved on staging large fixture org |
| **Regression** | Dashboard widgets for owner/clerk/compliance/maintenance_admin; module-gated sections |

### P1-4 Additive org indexes (DB-001)

| | |
|--|--|
| **Priority** | P0 |
| **Complexity** | Low |
| **Risk** | Low (CONCURRENTLY) / Medium if wrong index blocks writes briefly |
| **Deps** | Staging EXPLAIN before/after |
| **Files** | New migration SQL + `shared/schema.ts` index defs |
| **Acceptance** | Indexes present; plans show index scans for org filters |
| **Regression** | CRUD properties/blocks/compliance/maintenance |

### P1-5 Authz smoke tests restored (SEC-008)

| | |
|--|--|
| **Priority** | P0 |
| **Complexity** | Medium |
| **Risk** | Low |
| **Deps** | None |
| **Files** | Restore billing/shared tests or new minimal cross-org suite |
| **Acceptance** | Cross-org access returns 403 for sampled resources; runnable via npm script |
| **Regression** | CI/local script green |

---

## Phase 2 — High-impact optimizations

### P2-1 Route-level code splitting (PERF-FE-002)

| | |
|--|--|
| **Priority** | P1 |
| **Complexity** | Medium |
| **Risk** | Low–Medium (Suspense/flash) |
| **Files** | `client/src/App.tsx` |
| **Acceptance** | Initial JS chunk size reduced (measure build); all shells navigate |
| **Regression** | Staff/tenant/admin/public routes smoke |

### P2-2 Pool + statement timeout tuning (PERF-BE-003)

| | |
|--|--|
| **Priority** | P1 |
| **Complexity** | Low |
| **Risk** | Medium if mis-tuned |
| **Files** | `server/db.ts`, env samples/docs |
| **Acceptance** | Documented env vars; no connection errors under staging load smoke |

### P2-3 AI request hygiene (PERF-BE-005)

| | |
|--|--|
| **Priority** | P1 |
| **Complexity** | Medium |
| **Risk** | Medium (quality) |
| **Files** | `imageForAi.ts`, InspectAI routes |
| **Acceptance** | Images always downscaled; duplicate analyses avoided/cached; timeouts consistent |

### P2-4 PDF concurrency + image downscale (PERF-BE-004)

| | |
|--|--|
| **Priority** | P1 |
| **Complexity** | Medium |
| **Risk** | Medium |
| **Files** | `pdfBrowserPool.ts`, `pdfService.ts`, `inspectionPdfPhotos.ts` |
| **Acceptance** | Concurrent PDF limit; report images ≤ agreed max dimension; no engine swap |

### P2-5 Rate limits for login / AI / PDF (SEC-001)

| | |
|--|--|
| **Priority** | P1 |
| **Complexity** | Medium |
| **Risk** | Low–Medium (false positives) |
| **Acceptance** | Abuse paths limited; legit users unaffected at normal rates |

---

## Phase 3 — Dead-code & duplicate cleanup

### P3-1 Remove/verify unused `xlsx` dependency

| | |
|--|--|
| **Priority** | P2 |
| **Complexity** | Low |
| **Risk** | Low |
| **Acceptance** | depcheck clean; excel export still works |

### P3-2 Consolidate dashboard PDF routes (PERF-BE-006)

| | |
|--|--|
| **Priority** | P2 |
| **Complexity** | Medium |
| **Risk** | Medium |
| **Acceptance** | Single endpoint; clients updated; old path deprecated with monitor |

### P3-3 Marketplace stub / naming cleanup

| | |
|--|--|
| **Priority** | P3 |
| **Complexity** | Low |
| **Risk** | Low |
| **Acceptance** | No dead purchase UX; redirects intentional |

### P3-4 Repo artifact hygiene

| | |
|--|--|
| **Priority** | P3 |
| **Complexity** | Low |
| **Risk** | Low |
| **Acceptance** | Deploy images exclude `temp_docx`, planning folders; docs remain in `docs/` |

---

## Phase 4 — Architecture & maintainability

### P4-1 Split `routes.ts` into domain routers

| | |
|--|--|
| **Priority** | P1 (long-running) |
| **Complexity** | High |
| **Risk** | Medium — mitigate with mechanical moves, same paths |
| **Acceptance** | Byte-stable URL map; file sizes manageable; no behavior change |
| **Regression** | Broad API smoke + authz suite |

### P4-2 DashboardStatsService + shared projections

| | |
|--|--|
| **Priority** | P1 |
| **Complexity** | Medium |
| **Risk** | Low after P1-3 |
| **Acceptance** | UI + PDF consume one service |

### P4-3 Scheduler leader locks (if multi-instance)

| | |
|--|--|
| **Priority** | P2 |
| **Complexity** | Medium |
| **Risk** | Medium |
| **Acceptance** | Jobs run once per interval across instances |

### P4-4 Extract giant frontend pages gradually

| | |
|--|--|
| **Priority** | P2 |
| **Complexity** | High |
| **Risk** | Medium |
| **Start with** | `InspectionCapture`, `Maintenance` |
| **Acceptance** | Behavior parity; smaller files; no drive-by redesign |

---

## Phase 5 — Additional performance & UI refinements

### P5-1 Gallery/list virtualization (PERF-FE-006)

### P5-2 Upload-time thumbnails (PERF-IMG-001) with ACL-safe URLs (SEC-005)

### P5-3 Rich-text sanitization + CSP (SEC-002)

### P5-4 Unified idle polling / visibility pause (PERF-FE-004)

### P5-5 Lightweight metrics (request duration histograms, PDF/AI timers) — no paid SaaS without approval

### P5-6 Frontend Lighthouse + bundle report baselines checked into `docs/audit/baselines/`

---

## Suggested first implementation sprint (after approval)

1. P1-1 Query client caching  
2. P1-2 Report polling  
3. P1-5 Authz tests  
4. P1-4 Indexes on staging → prod  
5. P1-3 Dashboard aggregates  

Stop after each item; measure; only then continue.

---

## Explicit non-goals (until separate approval)

- Replacing Puppeteer/PDF engine  
- Introducing Redis/BullMQ solely for fashion  
- Rewriting frontend framework  
- Dropping DB columns/tables  
- Production data/file deletion  
- Paid APM subscriptions  

---

## Sign-off

| Role | Name | Date | Decision |
|------|------|------|----------|
| Product / owner | | | Approve / Amend / Defer |
| Engineering | | | |

**Next step after approval:** implement Phase 1 items one at a time with regression checks.
