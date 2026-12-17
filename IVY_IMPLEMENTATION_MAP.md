# IVY implementation map

Source: `IVY-Req/new req/Inspect360_IVY_Cursor_Pro_Implementation.md` v1.0.

## Existing foundations

| Requirement | Existing source | Current implementation |
|---|---|---|
| Versioned authority | `server/ivy/policyService.ts`, `ivy_policies` | Organisation policy, action allowlist, spend cap, pause |
| Cases and stages | `server/ivy/workflowService.ts`, `operational_cases`, `ivy_stage_instances` | Cross-module case envelope and LiveFlow stages |
| Durable work | `server/ivy/jobWorker.ts`, `ivy_jobs` | Server worker independent of browser sessions |
| Event dedupe/outbox | `server/ivy/outboxService.ts`, `ivy_events` | Organisation/idempotency-key uniqueness, retries and dead-letter |
| Proposals/decisions | `server/ivy/proposalService.ts`, `server/ivy/decisionService.ts` | Preview, confirmation, approval and execution queue |
| Scoped actions | `server/ivy/actions/*` | Schema-validated allowlisted domain adapters and organisation guards |
| Monitoring | `server/ivy/monitorService.ts` | Maintenance, inspection, compliance, finance, communication and case alerts |
| Operator UI | `client/src/pages/ivy/*`, `client/src/components/ivy/*` | Workspace, Watch, Decisions, Reports, Settings and global panel |

## Requirement trace and staged gaps

| Spec | Required outcome | Existing integration point | Gap / delivery stage |
|---|---|---|---|
| 02, 05, 15 | Model-independent emergency route with cover acknowledgement | `server/communications/ai.ts`, `server/ivy/jobWorker.ts` | Stage 0 adds deterministic phrases, durable escalation, fake provider effect and fallback |
| 14 | Missing policy defaults to deny | `server/ivy/policyService.ts` | Stage 0 changes empty/missing allowlist to deny and migrates existing policy snapshots |
| 15 | Every denial auditable | `actions/registry.ts`, proposal/decision services | Stage 0 audits action, proposal and decision denial paths |
| 05, 07 | Tenant request coordinated to verified closure | Tenant portal and Communications Hub intake; maintenance/work-order services | Stage 1 event hook, correlation, durable tasks, allocation and evidence closure |
| 06 | Inspection finding becomes linked operational work | Inspection status/entries and operational cases | Stage 2 finding revision handler and evidence-aware correlation |
| 08 | Versioned quote approval and invoice checks | `maintenance_quotes`, `maintenance_invoices`, Decision Centre | Stage 2 exact amount/hash/version, aggregate reservation, one work order |
| 09 | Effective-dated obligations and verified evidence | `compliance_documents`, monitor windows | Stage 3 rule/evidence contracts, verifier gate and calendar deadlines |
| 10 | Shared HMO/block issues with privacy | blocks, properties, rooms, tenancies | Stage 4 shared-asset case and affected-party read scope |
| 11 | Reconciled rent handling and evidence-backed trends | `rent_periods`, report services | Stage 4 suppresses disputed/paid reminders; Stage 5 aggregate read models |
| 12, 13 | Outcome-centric reconciled workspace | briefing, watch, decisions, reports | Stage 5 count definitions, freshness and reduced diagnostics |
| 18, 24 | Executed acceptance proof | `server/ivy/*.test.ts`, local acceptance harness | Per-stage tests; full holiday simulation at Stage 5 |

## Data ownership

IVY coordinates but does not duplicate master data. Properties, blocks, rooms, tenants,
maintenance requests, work orders, inspections, compliance documents, communication
cases and rent periods remain authoritative in their existing tables and services.

## Safety posture

- Live tenant/contractor delivery and autonomous spend remain disabled.
- `ivy_provider_effects` records idempotent fake effects for test and review.
- Migrations are additive and tested on disposable local PostgreSQL.
- Production/Contabo application requires a separate owner-approved change window.
