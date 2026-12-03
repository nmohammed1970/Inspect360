# Inspect360 — Dead Code & Unused Implementation Audit

**Rule applied:** Nothing marked for deletion without evidence. Dynamic imports, routes, jobs, and config-driven features were considered.

Confidence:

1. **Confirmed unused** — no references found after broad search  
2. **Probably unused** — stubbed, superseded, or dependency with zero imports  
3. **Needs verification** — ambiguous / may be used indirectly  
4. **Actively used** — referenced by routes, UI, or jobs  

---

## Dependencies

| Item | Confidence | Evidence | Recommendation |
|------|------------|----------|----------------|
| `xlsx` (package.json) | **Probably unused** | No `from 'xlsx'` / `require('xlsx')` matches in TS/JS outside lockfile; exports use `exceljs` in `server/routes.ts` | Verify with depcheck; remove only after approval |
| `exceljs` | **Actively used** | Imported in `server/routes.ts` | Keep |
| `@google-cloud/storage` | **Needs verification** | Local FS is primary in `objectStorage.ts`; GCS types/paths may remain for Replit legacy | Trace all imports before removal |
| `@replit/vite-plugin-*` (dev) | **Needs verification** | Present in package.json; may still run in some envs | Confirm Vite config usage |
| `puppeteer` + `puppeteer-core` + `@sparticuz/chromium` | **Actively used** | `pdfBrowserPool.ts` branches on env | Keep (duplication is intentional for hosts) |

---

## Frontend stubs / legacy shells

| Item | Confidence | Evidence | Recommendation |
|------|------------|----------|----------------|
| `client/src/pages/Marketplace.tsx` | **Probably unused UX** | File comment: “Marketplace purchases removed — redirect to read-only Modules page.” Still imported/routed in `App.tsx` `/marketplace` | Keep redirect until nav links removed; then retire route |
| `/api/marketplace/*` client hooks (`use-modules.ts`) | **Actively used** | Billing/Analytics invalidate marketplace module keys | Not dead — naming legacy |
| Page-local breadcrumbs duplicated with `AppBreadcrumbs` | **Needs verification** | Many tenant pages still render local crumbs | Cleanup is UX consistency, not dead code |

---

## Backend / routes

| Item | Confidence | Evidence | Recommendation |
|------|------------|----------|----------------|
| Dual dashboard PDF endpoints GET+POST | **Needs verification** | `routes.ts` ~14237 and ~36400 | Trace frontend callers; consolidate after confirming |
| Full-list storage methods vs paginated | **Actively used** (but overlapping) | `getPropertiesByOrganization` vs `listPropertiesPage` | Not dead — overlapping designs |
| Fixflo tables/services | **Needs verification** | Schema + storage imports exist; confirm live customer use | Do not delete |
| Reapit worker | **Actively used** | Started from `server/index.ts` | Keep |

**Limitation:** Exhaustive “unused endpoint” proof across ~549 registrations was not fully automated. Prefer coverage via route inventory + access logs later.

---

## Tests referenced but missing

| Item | Confidence | Evidence | Recommendation |
|------|------------|----------|----------------|
| `server/billing/catalogValidation.test.ts` | **Confirmed absent** | `Test-Path` false; still listed in `runAllBillingTests.mjs` | Restore from git history or rewrite |
| `server/billing/catalogValidation.boundaries.test.ts` | **Confirmed absent** | Same | Same |
| `server/billing/webhookIdempotency.test.ts` | **Confirmed absent** | Same | Same |
| `server/billing/billingWorkflow.guards.test.ts` | **Confirmed absent** | Same | Same |
| `shared/billingFinancialMath.test.ts` | **Confirmed absent** | Same | Same |
| `shared/entitlement.test.ts` | **Confirmed absent** | Same | Same |
| `shared/imageLoadingUx.test.ts` | **Confirmed absent** | Mentioned in `docs/image-loading-ux-implementation-plan.md` | Restore or update docs |
| `TEST_EXECUTION_REPORT.md/json` | **Stale artifact** | Reports “passed” for missing files | Treat as historical; do not trust as current coverage |

These are **dead references**, not dead production code — but they create false confidence.

---

## Repository folders (non-runtime)

| Path | Confidence | Evidence | Recommendation |
|------|------------|----------|----------------|
| `Communication hub and tenancy/` | **Needs verification** | Top-level docs/planning folder name | Exclude from deploy artifacts |
| `rent managment/` | **Needs verification** | Typo’d planning folder | Same |
| `temp_docx/`, `attached_assets/` | **Needs verification** | Likely working files | Do not ship to production image |
| `docs/` | **Actively used** (human) | Specs/plans | Keep |

---

## Shared utilities

| Item | Confidence | Evidence | Recommendation |
|------|------------|----------|----------------|
| `shared/statusPriorityStyles.ts` | **Actively used** | Imported across client | Keep |
| Older inline badge helpers in large pages | **Needs verification** | May duplicate shared helpers | Deduplicate gradually |

---

## Mobile

| Item | Confidence | Evidence | Recommendation |
|------|------------|----------|----------------|
| `mobile/` Expo app | **Actively used** (product) | Present; CORS allows Expo ports in `server/index.ts` | Out of deep scope this pass; audit separately |

---

## Deletion policy (mandatory)

1. Confirm with ripgrep + route table + production access logs.  
2. Feature-flag or 404-monitor for one release.  
3. Backup / tag before removal.  
4. Never delete schema columns without retention review.

**No deletions performed in this audit.**
