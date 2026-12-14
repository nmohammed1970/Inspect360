# IVY prioritized gap backlog

Derived from the feature-list audit vs the locked **Employee-directed** model (no silent auto-send/close).  
Companion: [`IVY_PRODUCTION_GATES.md`](./IVY_PRODUCTION_GATES.md).

**Shipping bar today:** Employee control plane (brief → Digital Employee ask/instruct → decide → jobs → cues).  
**Not the bar:** Autopilot zero-touch, live HeyTeam/SMS, unverified 50% ROI, WCAG AA claim.

Effort: **S** ≤2d · **M** ~1w · **L** 1–2w · **XL** multi-sprint.

---

## Waves

| Wave | IDs | Goal | Status |
|------|-----|------|--------|
| **A — Integrity** | G01–G04 | Outbox, E2E acceptance scaffolding, default/copy honesty | **Done** (run Contabo outbox ALTER) |
| **B — Operator depth** | G05–G10 | Maintenance pilot depth, channels, Decision/Dashboard/Workspace/Manage | **Done** (live APIs still stub until secrets) |
| **C — Product depth** | G11–G15 | LiveFlow engine, handover/Watch, reports, perf SLO, security suite | **Done** (p95 load proof is operational) |
| **E — Digital Employee UX** | G21–G24 | Charlie/HeyTeam shell parity (Inspect360 colours; character unchanged) | **Done** |
| **D — Later / gated** | G16–G20 | Phase 4 workflows, HeyTeam/SMS, GDPR/AA, portfolio policies, voice | Pending |

**Contabo:** `server/migrations/addIvyOutboxColumns.sql` as `creativecloud`.

---

## P0 — Critical (Wave A)

| ID | Area | Gap | Effort | Notes |
|----|------|-----|--------|-------|
| G01 | NFR / Arch | Wire `ivy_events` as transactional outbox | L | **Done** — `outboxService` + worker tick |
| G02 | Acceptance | Expand acceptance scenarios | L | **Done** — ~17 contract tests |
| G03 | Manage IVY | Employee vs Assistant default copy | S | **Done** — gates + Manage IVY copy |
| G04 | Comms | Employee-directed not zero-touch | S | **Done** — gates + channel status API |

## P1 — Next build (Wave B)

| ID | Area | Gap | Effort | Notes |
|----|------|-----|--------|-------|
| G05 | Maintenance | Deepen pilot toward authorised close | XL | **Done** — trades/access/evidence/close gate |
| G06 | Comms | Channel adapter contracts | XL | **Done** — status API; live send still stub |
| G07 | Decisions | Filters + bulk low-risk | M | **Done** |
| G08 | Dashboard | Briefing entity dedupe + material event | M | **Done** |
| G09 | Workspace | My Work richness | M | **Done** |
| G10 | Manage IVY | Channels/hours/escalation/approval note | L | **Done** |

## P2 — Deepen (Wave C)

| ID | Area | Gap | Effort | Notes |
|----|------|-----|--------|-------|
| G11 | LiveFlow | Branches, parallel, SLA clocks | XL | **Done** |
| G12 | Pulse/Watch | Handover scopes + blocked deps | M | **Done** |
| G13 | Reports | Drill-through parity | L | **Done** |
| G14 | NFR | Cache headers + stats endpoint | M | **Done** (load p95 ops) |
| G15 | Security | Injection + forged webhook suite | M | **Done** |

## P2b — Digital Employee UX (Wave E)

| ID | Area | Gap | Effort | Notes |
|----|------|-----|--------|-------|
| G21 | FAB / shell | Charlie-layout floating Digital Employee panel | M | **Done** — `IvyDigitalEmployeePanel` (character untouched) |
| G22 | Ask UX | Looking at, chips, Tools→Instruct, entity cards, history | M | **Done** — page context + Tools menu |
| G23 | Responses | Structured headings/bullets + compact Ask tokens | S | **Done** — `responseFormat.ts` |
| G24 | Honesty | Channels/usage surfaces; no fake live SMS | S | **Done** — status + `usage/today` + Manage IVY card |

## P3 — Later / gated (Wave D)

| ID | Area | Gap | Effort |
|----|------|-----|--------|
| G16 | Later workflows | Inspection / compliance / rent automation beyond cues | XL |
| G17 | Outbound | HeyTeam / SMS live after verified API contract | XL |
| G18 | GDPR / A11y | Full DSAR product + WCAG 2.2 AA audit | XL |
| G19 | Manage IVY | Portfolio-level policy | L |
| G20 | Brand / voice | Voice input (UI placeholder today); optional brand extras — **do not replace IvyCharacter artwork** | S |

---

## Explicit non-goals (until unlocked)

- Silent Autopilot send / auto-close
- Live HeyTeam / SMS outbound without verified contract
- Claiming 50% effort reduction without pilot baselines
- Full UK GDPR DSAR product (retention stub only today)
- Claiming WCAG 2.2 AA certification without audit
- Changing IvyCharacter SVG / motion (reuse only)
