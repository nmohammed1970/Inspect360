# Inspect360 — Architecture Audit

## 1. Current architecture (as implemented)

```text
┌─────────────────────┐     cookie session      ┌──────────────────────────┐
│ React SPA (Vite)    │ ──────────────────────► │ Express (server/index)   │
│ Wouter routes       │ ◄──── JSON / files ──── │ auth + CORS + body       │
│ TanStack Query      │                         │ registerRoutes(routes.ts)│
└─────────────────────┘                         └────────────┬─────────────┘
                                                             │
              ┌──────────────┬─────────────────┬─────────────┼──────────────┐
              ▼              ▼                 ▼             ▼              ▼
        storage.ts      domain modules    pdfBrowserPool   OpenAI/STT    schedulers
        (Drizzle)       rent/comms/msg    pdfService       whisper       setInterval
              │         billing/hmo/reapit
              ▼
         PostgreSQL (pg Pool)
              │
         Local object storage (+ ACL)
```

**Strengths**

- Clear multi-shell UX (staff / tenant / admin) in `App.tsx`.
- Growing domain packages (`server/rent`, `communications`, `messaging`, `billing`, `hmo`, `reapit`).
- Shared types/schema in `shared/`.
- Session store in Postgres; production cookie flags set.

**Weaknesses**

- **Extreme concentration** of HTTP surface in `server/routes.ts` (~35k lines).
- **Fat storage façade** (~6k lines) mixing concerns.
- Frontend **no code splitting**; giant page components.
- Background work embedded in web process without leader election.
- Inconsistent modularity: new features sometimes extracted, core inspection/dashboard still monolith.

---

## 2. Coupling and cohesion

| Area | Issue | Impact |
|------|-------|--------|
| `routes.ts` ↔ `storage.ts` ↔ `schema.ts` | Tight coupling; hard to test handlers in isolation | High change risk |
| UI pages | Data fetching + UI + workflow in one file | Slow UI iteration |
| Module gates | `useCompanyModules` + org flags + plan locks | Correct but scattered; easy to miss a gate |
| PDF | Multiple generators share Chromium pool but duplicate HTML assembly patterns | Drift / perf variance |

---

## 3. Circular / dependency risks

- Frontend: App imports nearly all pages → large module graph (not circular, but **dense**).
- Backend: `routes.ts` dynamically imports many services; watch for cycles via `storage` ↔ feature modules (**Needs verification** with madge/dependency-cruiser — not run this pass).
- **Limitation:** Automated cycle detection not executed.

---

## 4. Duplicate implementations

| Concern | Locations | Recommendation |
|---------|-----------|----------------|
| Dashboard stats vs dashboard PDF data gathering | `routes.ts` stats + dual PDF routes | Single stats service used by UI + PDF |
| Org “get all X” helpers vs paginated list APIs | `storage.ts` | Standardize: lists paginated; aggregates SQL |
| Spreadsheet libs | `exceljs` vs unused `xlsx` | Remove unused after verification |
| Status badges | Shared tones vs local helpers | Prefer `StatusBadge` + shared tones |
| Marketplace naming | Purchase removed; modules remain | Rename APIs over time (`/api/modules`) |
| Inspection report polling vs websocket messaging | Report uses HTTP poll; messaging has WS | Prefer events for job progress |

---

## 5. Abstraction quality

- **Good:** billing catalog services, messaging rate limit, PDF browser pool, object ACL helpers, company module helpers.
- **Excessive:** N/A — problem is under-modularization of core routes, not over-abstraction.
- **SOLID guidance:** Split routes by domain (InspectionsRouter, ComplianceRouter, …) **without** changing URLs; inject `storage` interfaces gradually.

---

## 6. Recommended architectural improvements (non-breaking sequence)

1. **Extract routers** from `routes.ts` by mounting existing handlers at same paths.  
2. **Introduce `DashboardStatsService`** with SQL aggregates; keep response shape stable.  
3. **Normalize data access:** paginated lists + aggregate queries; deprecate full-list for hot paths.  
4. **Frontend route lazy loading** + query defaults policy document.  
5. **Job runner strategy:** if multi-instance Contabo deploy appears, add advisory locks around schedulers before scaling out.  
6. **Observability façade:** shared timer helper for PDF/AI/stats.

Do **not** rewrite frameworks (Express/React/Drizzle) — ROI is low vs modularization + query fixes.

---

## 7. API shape notes (inventory starter)

Full 549-endpoint inventory is large; categorize for follow-up:

| Category | Examples | Perf note |
|----------|----------|-----------|
| Auth/session | `/api/login`, `/api/auth/user` | OK |
| Org resources | properties, blocks, inspections | Prefer pagination |
| Dashboard | `/api/dashboard/stats` | Critical path |
| AI | InspectAI / comparison vision | Sync/long |
| PDF | inspection/dashboard/portfolio reports | Heavy |
| Objects | upload + `/objects` | ACL critical |
| Billing | Stripe webhook + catalog | Idempotency |
| Tenant | `/api/tenant/*` | Keep lean |
| Messaging | WS + REST | Rate limited |
| Integrations | Reapit/Fixflo | Background |

A machine-generated OpenAPI/route dump should be Phase 2 tooling — not done in this audit (**Limitation**).
