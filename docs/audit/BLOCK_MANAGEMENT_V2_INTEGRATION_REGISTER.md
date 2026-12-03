# Block Management V2 — Integration Register

**Date:** 2026-03-02  
**Spec:** `New things/Inspect360_Block_Management_V2_Master_Build_Specification.md`  
**Delivery:** Stage 0 + Phase **1A** shipped; Stages **1B–3** implemented in code (sub-flags default OFF); Stage **4** gated by ADR  

## Design rules (locked)

- Reuse owning modules; do not duplicate Communications, Maintenance jobs, Rent ledger, or app shell.
- Live Inspect360 design system only (ignore V1 HTML CSS).
- Canonical building URL remains `/blocks/:id`.
- Units in 1A = `properties` with `blockId`. No `locations` table in 1A.
- Feature flag `block_management` default **OFF**.

## Screen → decision matrix

| # | Screen | Logical route | Existing anchors | Decision | Phase |
|---|--------|---------------|------------------|----------|-------|
| 01 | Portfolio Overview | `/block-management/overview` | Dashboard; `/blocks` list | **New** overview + aggregate API; reuse compliance/maintenance counts | **1A** |
| 02 | Blocks & Estates | `/block-management/blocks/:id` → `/blocks/:id` | `Blocks.tsx`, `BlockDetail.tsx`, `BlockFormPage.tsx`, `/api/blocks*` | **Extend** metadata + workspace tabs | **1A** |
| 03 | Mobilisation | `/block-management/mobilisation/:planId` | `server/blockManagement/*` | **New** orchestration | 1B done |
| 04 | Leaseholders & Residents | `/block-management/people` | Contacts, Hub, stakeholder roles | **Extend** | 1B done |
| 05 | Assets & Plant | Asset Inventory + QR | `assetInventory.qrToken`, `locationId` | **Extend** | 1B done |
| 06 | Compliance & Safety | existing + compliance-to-job | Compliance, WO certs | **Reuse** | 1A/1B |
| 07 | Maintenance & PPM | `/block-management/ppm` + Maintenance | PPM plans → MR once | **Reuse** + **New** PPM | 2 (`bm_ppm`) |
| 08 | Major Works & S20 | `/block-management/projects` | bm_projects + gates | **New** | 2 (`bm_s20`) |
| 09 | Service Charges & Finance | `/block-management/finance` | SC import only; not rent | **External** import | 3 (`bm_finance_import`) |
| 10 | Lease & Legal | `/block-management/legal` | legal_cases, lease_registers | **New** | 2 done |
| 11 | Insurance & Risk | `/block-management/risk` | policies/incidents/claims/risk | **New** | 2 done |
| 12 | Documents / Golden Thread | `/block-management/documents` | building_documents + versions | **Extend** | 1B/2 done |
| 13 | Client Reporting | `/block-management/packs` | client_packs snapshots | **Extend** | 1B/2 (`bm_portals`) |

## API / file anchors (current)

| Area | Paths |
|------|--------|
| Schema blocks | `shared/schema.ts` — `blocks` |
| Schema assets | `shared/schema.ts` — `assetInventory.blockId` |
| Block HTTP | `server/routes.ts` — `/api/blocks`, `/:id`, properties, compliance, tenants, tags |
| UI list/detail/form | `client/src/pages/Blocks.tsx`, `BlockDetail.tsx`, `BlockFormPage.tsx`, `BlockTenants.tsx` |
| Modules | `shared/companyModules.ts`, `client/src/hooks/useCompanyModules.ts`, `CompanyModulesSettings.tsx` |
| Nav | `client/src/components/app-sidebar.tsx` — Blocks → `/blocks` |

## Phase 1A deliverables (this build)

1. Org flag `block_management` (opt-in).
2. Additive `blocks` metadata columns.
3. `GET /api/block-management/portfolio-summary` + overview UI + nav when enabled.
4. BlockDetail projections: Overview, People, Assets, Jobs, Documents/Activity stubs; form fields for new metadata.
5. Alias route `/block-management/blocks/:id` → `/blocks/:id`.

## Regression surfaces

| Surface | Expectation when BM off |
|---------|-------------------------|
| `/blocks` CRUD | Unchanged |
| Properties / Inspections | Unchanged |
| Maintenance / Compliance | Unchanged |
| Communications Hub | Unchanged |
| Rent Manager / tenant portal | Unchanged |

## Open discovery (blocked for later phases)

Accounting platform/API, Section 20 legal policy, dutyholder model, board-pack templates — required before Phase 2/3 finance/legal/insurance, not 1A.
