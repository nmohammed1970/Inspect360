# Inspect360 | IVY — AI Property Operations Employee

**Developer implementation specification · v1.0 · 7 December 2026**  
**Status:** proposed product requirements; not a statement of delivered functionality.  
**Audience:** product owner, UX designer, frontend/backend engineers, QA and security leads.  
**Primary goal:** manage more properties with less routine administration, while maintaining evidence, safety and human control.

## 1. Product mandate and scope

Inspect360 must evolve from a collection of operator-driven modules into an AI-powered operations platform. IVY is a named, clearly disclosed AI employee that reads operational information, plans authorised actions, monitors work and progresses cases to verified resolution. Operators manage exceptions rather than repeatedly chasing, copying and updating records. Existing modules remain available and own their records; IVY orchestrates them through governed service interfaces. Do not rebuild the CRM, inspections, maintenance, compliance, rent or communications modules.

**Product pillars:** IVY (employee), LiveFlow (visual status and navigation), Autopilot (authorised execution), Property Pulse (property intelligence), Decision Centre (human decisions). A single case model connects these experiences. The user must be able to move from a portfolio summary to the underlying record without searching manually.

**Source and constraints:** the user-approved strategy and supplied live dashboard screenshot are the design basis. The Limehouse operating model is a user-described comparator, not independently verified. The live codebase, schema, existing route paths, provider integrations and permissions were not supplied; proposed identifiers and examples below are conceptual contracts, not claims about existing implementation. Inspect and map the repository before changing code. All mock-up figures and names are illustrative; the source screenshot contains live-system display values, not validated operational metrics.

**Out of scope for first release:** replacement of accounting/property-management systems, unrestricted autonomous actions, legal notices, automatic compliance certification, new standalone mobilisation module, unverified third-party integrations, and production voice agent. Validate asset mobilisation separately. Do not gate IVY on HeyTeam integration.

**Success definition:** an operator opens the dashboard and understands urgent risks, ownership, overdue deadlines, decisions, work in progress and IVY's completed work within 30 seconds; routine cases can progress without operator handoffs, while sensitive cases are escalated and fully auditable.

## 2. UI design system and navigation

![Current Inspect360 dashboard supplied by product owner](inspect360_ivy_assets/00-current-dashboard.png)

Preserve the current Inspect360 shell: left navigation grouped under Workspace, Communications, Finance and Management; white top bar with breadcrumb, help, notifications and profile; light grey workspace; navy headings; turquoise primary buttons; restrained white cards with thin borders and subtle shadows. Preserve module labels, routes, access controls and deep links. Add IVY and LiveFlow under Workspace, with the Decision Centre and Manage IVY accessible from IVY. Reports remain under Management; inbox remains under Communications. Avoid another sprawling menu. Preserve existing floating IVY entry point as contextual access, not a competing navigation system.

**Implemented (Digital Employee UX):** The FAB is a Charlie/HeyTeam-style floating panel (Looking at, suggestion chips, Tools → Instruct preview, history, expand/minimize, entity cards) using Inspect360 brand tokens. Do **not** replace IvyCharacter SVG/motion — reuse only. Live HeyTeam/SMS and voice remain gated; Tools must show honesty when outbound is not connected.

| Design element | Implementation requirement |
|---|---|
| Colours | Approximate screenshot-derived tokens: navy #06243A, turquoise #00BDB8, background #F6F8F8, white #FFFFFF, border #DFE8EB, muted #557286, urgent #D74747, amber #A66B10. Use actual repository tokens where available; adjust foreground contrast to meet WCAG 2.2 AA. |
| Typography and spacing | Match existing font and hierarchy; mock-ups use Inter-style typography. 24–28px page headings, 16–18px section titles, 13–14px body, 12px secondary labels, 8px spacing grid. Do not shrink text to fit tables. |
| Navigation | Contextual breadcrumbs; persistent scoped filters; direct link to source record, with back navigation preserving filters and selection. Search by property, tenant, case ID, contractor and record subject. |
| Status and usability | Status text + icon, never colour alone; show current owner, next action, due time and last update on each case. Use plain language; avoid raw AI confidence percentages. Show uncertainty explicitly. |
| Responsive | Desktop sidebar; tablet collapsed rail/drawer; mobile bottom navigation or existing responsive drawer, stacked cards, vertical flow, sticky primary action. No horizontal viewport overflow. Tables may scroll locally with sticky headers. |
| Accessibility | Keyboard navigation, semantic headings, visible focus, 44px touch targets where practical, labelled controls, accessible dialogs, screen-reader status announcements, reduced motion. |
| States | Loading skeleton, empty, no access, stale data, partial provider outage, offline read-only, failed action, retry and conflict. Never show a false success or silently hide an overdue safety item. |

## 3. Screen 01 — Operations Dashboard / Morning Briefing

![Proposed dashboard](inspect360_ivy_assets/01-dashboard.png)

- Put IVY briefing and decisions first; include urgent exceptions, completed actions, cases in progress and compact existing portfolio metrics. Preserve the block/property filters and PDF export. Add assigned portfolio filter, last refresh time, date range where relevant and role-scoped drill-downs.
- Replace the single undifferentiated critical alert total with deduplicated, actionable queues: urgent safety, due decisions, overdue obligations, routine arrears and informational alerts. A routine overdue rent item is not automatically a safety-critical alert. Counts must reconcile to distinct records and show data gaps; avoid double-counting a single case across headline metrics.
- Morning briefing generated at configured local time (default 08:30 Europe/London), on-demand refresh and material event updates. Include scope, timestamp, top priorities, overdue/at-risk work, ownership, unassigned cases, today's renewals and actions completed. Persist snapshots and source references. If summarisation unavailable, show deterministic metrics and queue.
- Decision card navigates to selected decision; urgent exceptions navigate to scoped incident queue; IVY activity opens audited action history. Existing occupancy, compliance, inspection, resolution and rent measures remain available in the portfolio overview or Reports. Never imply 0 days average resolution when no closures exist; display N/A with denominator.

## 4. Screen 02 — IVY Workspace / Portfolio Intelligence

![IVY workspace](inspect360_ivy_assets/02-ivy-workspace.png)

IVY supports four modes: Ask (read-only), Instruct (delegate), Monitor (scheduled/event-based detection) and Act (policy-authorised execution). Provide a global Ask IVY entry point and contextual property/case prompts. The chat is a control surface, not the system of record.

- Answers retrieve authorised structured records first, then permission-filtered documents and communications. Prefer structured markdown (headings + bullets) over single paragraphs; show source **entity cards**, snapshot time, affected portfolio, assumptions and missing fields; quote no information that cannot be evidenced. Use exact deterministic aggregation for totals and financial values. No invented statuses or dates. Keep Ask LLM prompts compact (token budget).
- Example questions: What expires in 30 days? Which inspections are overdue? Who owns each unresolved case? Which contractor is repeatedly late? What is happening at Willow Grove? Who is overloaded? Which portfolios have unassigned work? Produce a linked table when needed, not a wall of text.
- Instructions like “chase all overdue quotations” produce a bounded preview: affected cases/recipients, action, policy, cost if any, exclusions, required approval and idempotency key. Confirm unless already covered by authorised automation; allow cancel before dispatch. Batch actions report individual success/failure, not a blanket success.
- My Work shows queued/running/waiting/failed/completed jobs, owner, next run, dependency, logs and safe retry. Use a real background worker; no browser session dependency. Conversation history is scoped, searchable and subject to retention controls. Voice input is optional later; always show editable transcript before actions.

## 5. Screen 03 — Communications Hub / zero-touch triage

![Communications triage](inspect360_ivy_assets/03-inbox-triage.png)

Use the existing Inbox as the canonical communication interface. Ingest WhatsApp, email, tenant portal, maintenance portal, inspection findings and approved SMS/webhooks where connectors exist. Keep original content, attachments, provider IDs and message threading. Voice/call transcripts are a later adapter with appropriate disclosure and consent handling.

**Triage sequence:** receive → deduplicate → identify tenant/property/unit (or request verification) → retrieve scoped context → classify intent and urgency → detect existing incident → determine workflow and authorised actions → create/update case → acknowledge/assign → monitor until verified closure. Use deterministic safety flags and conservative escalation; AI classification may propose but cannot override policy. Untrusted messages, attachments and document text must never be treated as executable instructions.

| Intent | Proposed IVY behaviour |
|---|---|
| Routine tenancy question | Verify identity and answer from approved records/templates; link source internally; no cross-tenant data. |
| Maintenance / inspection finding | Collect safe clarifications, assess urgency, link existing incident or open case, assign eligible owner, start LiveFlow. |
| Damp/mould, gas, fire, major leak or other danger | Invoke configured emergency/safety route immediately, alert duty owner, follow approved instructions; do not delay for AI, quote or approval. Never diagnose or mark safe autonomously. |
| Inspection booking/change | Check availability and permission, propose/confirm allowed time, notify parties and track completion. |
| Rent query / payment extension | Retrieve verified account; routine facts allowed; payment arrangement, terms change or financial adjustment requires authorised human. |
| Formal complaint / sensitive issue | Acknowledge, preserve original wording and evidence, initiate dedicated case and deadline; escalate per policy. |
| Duplicate / multiple residents | Suggest common incident using block, category, time and evidence; link separate threads while protecting resident privacy. Do not auto-merge ambiguous cases. |
| Unknown identity / low certainty | Hold sensitive responses and writes; route to human or verified channel; record why. |

Inbox views: Needs review, IVY handling, Assigned to me, All cases, Closed. Thread pane includes classification, risk, identity status, case link, owner, proposed action and source message. Operator can edit/reassign/merge/split/override, with audit reason. Keep notification volume low via grouping, but urgent safety events always escalate independently.

## 6. Screen 04 — LiveFlow / visual case navigation

![LiveFlow case](inspect360_ivy_assets/04-liveflow.png)

Create a reusable LiveFlow component across Inbox, Property, Inspection, Maintenance, Compliance, Rent and reporting drill-downs. Horizontal stepper on wide screens; vertical accessible timeline on mobile. Show completed/current/pending/blocked/failed/reopened/skipped stages, actual and target timestamps, responsible person or IVY, waiting-on party and dependency. Each node opens the actual authorised module record (quotation, inspection, conversation, certificate, work order, approval) via registered route resolver. If unavailable, explain why without exposing forbidden information. Show planned stages as planned, not completed.

| Workflow | Default path (configurable; not always linear) |
|---|---|
| Maintenance | Receive → triage → allocate → quote (if needed) → approve → schedule → repair → verify → close |
| Inspection | Due → schedule → allocate inspector/tenant → capture → review → corrective actions → close |
| Compliance | Requirement → arrange renewal → evidence received → qualified review → update requirement → close/monitor next due |
| Rent arrears | Detect → authorised reminder → response → arrangement review → reconcile → close |
| Complaint | Receive → acknowledge → investigate → resolve → review → close / reopen |
| Check-out | Notice → schedule → inspect → compare → review deductions → close |
| Mobilisation (future) | Import → extract → validate → resolve gaps → approve → operational handover |

Engine supports branches, parallel tasks, dependency edges, loops, cancellation, escalations, reopening, external wait states and SLA clocks. Stage definitions/version are captured on each case. Existing workflows remain usable manually. Events drive transitions; never infer completion solely from a chat message. Show closure checklist and unresolved linked actions before closure. Case owner remains accountable even when IVY executes tasks.

## 7. Screen 05 — Property Pulse and smart handover

![Property Pulse](inspect360_ivy_assets/05-property-pulse.png)

Add an Overview tab to existing property detail (or enhance the existing tab); preserve all module tabs. A single screen must expose unit/room/tenant context, last updated time, occupancy and operational status, compliance obligations, maintenance, inspection, rent (role-restricted), active LiveFlows, open decisions, owners, upcoming deadlines and recent activity. Every summary item links to scoped evidence. Show unknown/missing data separately; never equate missing data with compliant or healthy.

- IVY writes an evidence-backed property summary on significant events and on demand. Use real counts, explicit overdue/at-risk markers and source timestamps rather than invented numerical health scores. For HMO/blocks distinguish property-level, communal-area, room/unit and tenancy scope.
- Handover: select property/portfolio/person and date range; produce active cases, pending decisions, contacts, outstanding actions, dependencies, deadlines and last tenant/contractor contact. Reassign via existing permissions; generate PDF/CSV or share secure link. Avoid exporting unnecessary personal data.
- Portfolio Watch detects upcoming expiry, missed deadlines, blocked dependencies, unassigned cases, repeated defects, repeated visits and uneven workloads. Workload view groups by owner, weighted open cases and due dates; propose reassignment but do not automatically redistribute unless authorised and eligible.

## 8. Screen 06 — Decision Centre

![Decision centre](inspect360_ivy_assets/06-decision-centre.png)

One queue for approval-required or uncertain actions: quote approval, spending limit, landlord consent, payment arrangements, disputed evidence, high-risk closure, policy conflicts and manual review. Sort by severity then deadline; filter by portfolio, case type, approver and status; support delegated approver and absence routing.

Decision detail: issue, record links, recommendation with factual rationale, source evidence, policy/limit, alternative actions, effect of approval/rejection, deadline and responsible approver. Buttons: Approve, Reject, Request info/alternative, Refer. Show confirmation for material commitments. Re-check current record version, permission, amount and policy before committing; expired or changed proposals must be regenerated. Record actor, reason, timestamp and policy version; dispatch the next authorised action exactly once. For bulk decisions, require per-item visibility and restrict to low-risk compatible actions. Rejection must not silently close the case.

## 9. Screen 07 — Reporting, ROI and operational intelligence

![IVY performance and reporting](inspect360_ivy_assets/07-reporting.png)

Build on the existing Reports and PDF export. Provide role-scoped filters for organisation, portfolio, block, property, workflow, owner, date range and contractor. Show denominator, definition, period, time zone, refresh time, data quality, comparison period and drill-through to records. Provide accessible tables alongside charts. Export PDF and CSV using same filters and snapshot; audit exports; no public links or unrestricted personal data. Reports may be scheduled once scheduling, recipient permissions and secure delivery exist.

| Measure | Definition / calculation |
|---|---|
| Eligible cases | Cases in scope that meet configured automation eligibility at creation; count distinct cases and record eligibility version. |
| Zero-touch resolution | Eligible closed cases with no human operational intervention divided by eligible closed cases in the period; show counts and excluded categories. Cohort-based alternative must be explicitly labelled. |
| Admin time released | Sum of validated baseline manual minutes per comparable workflow minus measured human touch time; floor or show negative transparently, subtract review/rework; label estimates and baseline sample. |
| Financial capacity value | Released hours × customer-supplied fully loaded hourly cost; distinguish potential capacity from actual cash savings; deduct software/AI/implementation costs for net value. |
| SLA and resolution | Median and P90 elapsed time by category; distinguish calendar/business hours and paused time only where policy allows. Overdue open cases and on-time closures shown separately. |
| Risk and quality | Urgent unacknowledged cases, missed deadlines, overrides, failed actions, reopened cases, false routing, tenant satisfaction, data freshness. |
| Contractor performance | Acceptance/response time, appointment adherence, completion time, repeat visits, quote-to-invoice variance; compare comparable work types and minimum samples. |

Board report: executive summary, portfolio trends, risk register, workflow bottlenecks, staffing capacity, contractor performance, compliance evidence gaps, IVY outcomes and recommended actions. No AI-generated financial claims without measured baselines. Initial commercial ambition is 50% reduction in routine administrative effort; validate with a pilot before publishing claims. Illustrative mock-up figures are not production KPI calculations: use the definitions above.

## 10. Screen 08 — Manage IVY / policy and autonomy

![Manage IVY](inspect360_ivy_assets/08-manage-ivy.png)

Treat IVY onboarding as defining a job description. Settings specify authorised portfolios, channels, working hours, contacts, approved templates, SLA policies, contractor eligibility, financial limits, approval chains, escalation timers, retention and allowed actions. Define versioned org defaults with explicit portfolio/workflow overrides; most restrictive applicable rule wins, except configured emergency escalation cannot be suppressed. No global unrestricted autonomy.

| Level | Behaviour |
|---|---|
| Observer | Read, analyse, summarise; no external writes. Emergency detection can notify the approved human safety channel as a separate mandatory control. |
| Assistant (initial default) | Draft/prepare actions, operator approves each execution. |
| Employee | Automatically perform specific low-risk authorised actions; escalate exceptions. |
| Autopilot | Progress approved end-to-end workflows within explicit limits; cannot bypass mandatory approvals or safety review. |

Routine responses, reminders, chasing and case creation may be enabled per policy. Expenditure only with explicit per-case/cumulative limits, approved supplier, permitted scope and current policy; initial pilot requires human approval. Rent/tenancy changes, payment arrangements, legal notices, statutory compliance determinations and safety-critical closure always require human/qualified review. Pause/kill switch stops new autonomous writes, preserves queued state and safety escalation; allow controlled resume/reconciliation. Display policy diff, last editor, effective time and test simulation before activation.

## 11. Architecture and repository implementation approach

![Architecture overview](inspect360_ivy_assets/09-architecture.png)

**Separation of responsibilities:** LLM interprets language, extracts fields, summarises and proposes structured actions; deterministic workflow/policy layer validates schema, permissions, business rules, deadlines, spending, approval and allowed state transitions; existing modules execute via authorised domain services and own canonical data. Do not give the model direct database write access, unrestricted HTTP or shell access, or ability to select arbitrary recipients. Use provider-neutral AI gateway and pluggable connectors.

- First inspect repo: framework, authentication, tenant isolation, module service contracts, existing IVY/chatbot, event producers, queues, scheduler, route names, UI components, data ownership, audit logging, tenancy/role definitions, file storage, integrations and tests. Produce an inventory/mapping and proposed migration plan; reuse established patterns rather than create parallel infrastructure.
- Add additive schema changes, reversible migrations and backfill derived case links without overwriting source records. Map historic items read-only until verified. Feature flags per organisation and workflow. Preserve old dashboard access during rollout. Stage with synthetic data; no production write/dispatch during testing.
- Inbound adapters verify webhook signatures and replay windows, normalise events and persist provider IDs; transactional outbox publishes committed events. Worker consumes with deduplication, lease/lock, bounded retries and dead-letter queue. Scheduler triggers renewals, follow-ups and briefings using organisation time zone and policy deadlines. Handle DST, business hours and escalation fallback.
- Use concurrency controls/optimistic version checks, explicit state machine, durable timers and saga/compensation when external action succeeds but local update fails. If delivery status unknown, reconcile provider before retry; no duplicate dispatch/spend. Mark failed, alert owner, permit controlled retry and record attempt history.

## 12. Suggested data contracts and service boundaries

Adapt names to actual repository conventions. Every record has organisation scope; authorisation must be enforced server-side, including asynchronous jobs, search indexes, exports and callbacks. Reference existing IDs rather than clone master data.

| Entity | Required logical fields |
|---|---|
| OperationalCase | id, org_id, portfolio_id, property_id, optional block/unit/tenant_id, type, severity, state, owner_id, workflow_version, opened_at, due_at, last_event_at, source_refs, version, closed_at, closure_reason |
| WorkflowDefinition / StageInstance | type, version, nodes, edges, guards, SLA policy; case_id, stage_key, state, owner, dependency_ids, started_at, due_at, completed_at, linked_record_refs, attempt_count |
| Event | event_id, org_id, type, source, source_record_id, actor, occurred_at, received_at, correlation_id, causation_id, idempotency_key, schema_version, minimal payload |
| ActionProposal / Execution | proposal_id, case_id, action_type, structured params, source_refs, policy_version, risk_flags, required_approval, expiry, input_version; execution_id, idempotency_key, status, provider_ref, attempt, result/error, timestamps |
| Decision | decision_id, case_id, proposal_id, approver_scope, status, due_at, actor_id, reason, decision_at, record_version, policy_version |
| IVYPolicy / Timer | org/portfolio/workflow scope, version, mode, permitted actions, limits, rules, escalation, effective_at; case_id, timer_type, due_at, state, attempt, dedupe_key |
| EvidenceRef / AuditEvent | typed module reference, record_id, field/document span, timestamp, access scope; actor_type/id, trigger, before/after, decision, policy version, model/version, tool outcome, correlation ID, immutable timestamp |
| Briefing / MetricSnapshot | scope, period, timezone, generated_at, data_freshness, source_refs, metric_def_version, numerator, denominator, baseline, exclusions, values |

Suggested internal endpoints (adapt to current router): `GET /ivy/briefing`, `POST /ivy/query`, `POST /ivy/proposals`, `POST /ivy/proposals/{id}/confirm`, `GET /cases`, `GET /cases/{id}/flow`, `GET /decisions`, `POST /decisions/{id}/resolve`, `GET /properties/{id}/pulse`, `GET /ivy/activity`, `GET /reports/ivy`, `GET/PUT /ivy/policies`, `POST /ivy/policies/simulate`, `POST /ivy/automation/pause`. All mutations require actor context, CSRF protection where appropriate, validation, idempotency and record version checks; return 403/404 without data leakage, 409 on conflict, and structured error codes. Use pagination and filters; avoid full-portfolio loading.

Example structured proposal (illustrative; no real action):

```json
{
  "action_type": "request_contractor_availability",
  "case_id": "MR-1042",
  "scope": {"org_id": "demo", "property_id": "P-012"},
  "source_refs": ["message:MSG-118", "case:MR-1042"],
  "params": {"supplier_id": "SUP-21", "trade": "heating"},
  "policy_version": "3",
  "record_version": 7,
  "risk_flags": ["heating_loss"],
  "requires_approval": true,
  "idempotency_key": "MR-1042:availability:7:SUP-21"
}
```

Server derives scope, permissions and approval requirement independently; never trust these fields merely because the model provides them. Tool registry allowlists action types, validates typed inputs, constrains target records and returns structured results with provenance. Keep minimal prompt logs, redact secrets/PII and separate internal model diagnostics from user-visible audit. Do not store or display hidden model reasoning; store concise factual rationale, rules and evidence.

## 13. End-to-end automation and trades

Maintenance is the first full execution workflow. From tenant/inspection report, IVY identifies issue and scope, applies urgency and emergency policy, checks duplicate/open cases, assigns responsible admin, finds eligible approved trades, obtains availability and quote, checks spending/landlord approvals, coordinates access, sends appointment confirmations/reminders, follows up no-shows/late jobs, obtains job sheet/photos/certificates, requests tenant feedback, validates completeness, reconciles quote/invoice discrepancy and closes only once authorised closure criteria are satisfied. Do not treat photos or tenant satisfaction as professional safety certification. Where no eligible supplier accepts, escalate to duty owner; do not contact unapproved supplier unless explicitly authorised.

| Other workflow | Required progression |
|---|---|
| Inspection | Detect due, choose template/scope, allocate eligible inspector or tenant under policy, notify, chase, receive evidence, require review where appropriate, generate linked corrective actions. Do not let tenant self-report replace required qualified inspection. |
| Compliance | Extract certificate facts and expiry, flag missing/uncertain values, schedule renewal, chase evidence, require qualified validation, update status and renewal date only via existing service. Configurable jurisdiction/tenure rules reviewed by compliance lead; no hardcoded legal deadlines. |
| Rent | Read existing ledger, detect reconciled arrears with data freshness, send authorised reminders, route hardship/disputes/extensions to human. No autonomous debits, payment allocation or tenancy changes. |
| Documents | Extract candidate fields with document/page anchors, confidence bands and validation checks; draft updates for review, never overwrite verified values automatically unless explicitly approved and safe. Malware scan and isolate untrusted files. |
| Handover / mobilisation | Handover in initial intelligence scope; future mobilisation bulk import, duplicate detection, extraction, missing evidence, review and approved creation of property/assets. Validate demand first. |

**HeyTeam optional integration:** Inspect360 owns tenant/property/case/work order; HeyTeam may own crew availability, job broadcast, assignment, attendance and delivery evidence. Design adapter for create/update/cancel job, eligibility, availability, accept/reject, appointment, quote, completion and evidence webhooks. Map external IDs and statuses, verify signatures, reconcile periodically, preserve supplier privacy and send minimum necessary fields. Explicit owner for each field; avoid bidirectional update loops. Existing approved contractor workflow must operate without HeyTeam. Field360 network is a future opt-in source, not mandatory. External PMS integrations follow same pattern; never assume partner APIs or write access until verified.

## 14. IVY character and brand experience

![IVY character and motion states](inspect360_ivy_assets/10-ivy-character.png)

Use a friendly non-human character with a leaf motif and compact rounded form. Turquoise/navy/soft white matches existing brand rather than introducing a new visual identity. The included SVG is a starting vector asset; PNG board is a design reference, not a production Rive/Lottie animation. The supplied HTML screen mock-ups are static implementation references, not a functional app. `inspect360_ivy_assets/ivy-motion-preview.html` is a lightweight animated idle-state concept with a pause control and reduced-motion support.

Motion states: idle (subtle blink), listening (attention), working (leaf sway plus real progress text), completed (brief nod), needs decision (raised hand), urgent (clear text/icon, no distracting animation), paused/offline (neutral state). Use Rive/Lottie or lightweight existing animation framework; load lazily, pause when offscreen, respect reduced motion, no sound by default. Never imply a job is running unless backed by actual job state. Clearly identify IVY as AI in tenant interactions, provide human contact/escalation and avoid anthropomorphic promises. Use short, professional, evidence-based messages, e.g. “I found three overdue cases; two are awaiting contractors. Review case MR-1042.”

## 15. Security, privacy, reliability and QA

- Enforce organisation isolation, role/portfolio/property permissions, least-privilege service identity, explicit action authorisation, secure attachments, encryption in transit/at rest, secret rotation and scoped provider credentials. No tenant data in unrelated chat, search, embeddings, exports or cross-org caches. Verify tenant identity before revealing tenancy details. Review UK GDPR obligations with responsible privacy lead: purpose, retention/deletion, processor contracts, model data handling, access requests and impact assessment as appropriate.
- Protect against prompt injection, malicious attachments, unauthorised tool calls, data exfiltration, spoofed messages, webhook replay, privilege escalation and stale approvals. Use allowlists, typed action schema, content isolation, retrieval access filters, policy validation and human review; no instruction from external content can grant authority.
- Emergency route must not depend on LLM availability. Configure on-call primary/fallback acknowledgement and escalation; display actual delivery failure, retry/fallback and unresolved status. Do not claim compliance or safety until appropriately verified. Audit all actions including manual overrides, policy changes, retries and exports; immutable/append-only within approved retention policy.
- Reliability: bounded retries with jitter, dead-letter review, circuit breakers, outbox, reconciliation, monitoring and alerting. Track latency, AI cost, queue age, failure rate, duplicate prevention and external provider health. Display freshness and data gaps; deterministic fallback if AI unavailable. Define SLOs after load test; proposed targets p95 scoped dashboard under 2s cached, 4s uncached, basic filters under 1s, initial IVY response under 5s or visible progress. Critical escalation dispatch independent of AI and within configured SLA. Validate at 100, 1,000 and 10,000 units with representative data.

| Acceptance test | Expected result |
|---|---|
| Same inbound message delivered twice | One communication/case/action; duplicate receipt audited. |
| Five tenants report same lift issue | One confirmed incident with separately permissioned threads; ambiguous merge reviewed. |
| Gas/fire/major leak keyword or credible risk signal | Immediate configured escalation and fallback without waiting for AI; no autonomous closure. |
| Unknown sender asks for rent balance | No disclosure; verification/human queue. |
| Quote £485 exceeds £250 limit | Approval created; no commitment before valid approval; stale quote causes conflict. |
| Approval followed by worker retry | Exactly one authorised external dispatch or reconciled unknown result; audit visible. |
| Contractor declines/no-show | Case remains open; alternate eligible supplier or human escalation; tenant update tracked. |
| Expired certificate or uncertain extraction | Flag gap and review; no fabricated renewal/compliant status. |
| Cross-org query or forged callback | Rejected; no leakage or writes; security event logged. |
| Malicious instruction in tenant message | Treated as data; no tool permission change or disclosure. |
| Provider/LLM down; user reloads | Work state persists; deterministic queue, visible outage, safe retry; emergency route works. |
| LiveFlow branch/reopen/mobile/keyboard | Accurate actual state, source links, focus and history; no lost data or unreachable action. |
| Report filter/export | Counts and denominator reconcile to scoped records; matching PDF/CSV; unauthorised export blocked. |
| Pause automation | No new autonomous writes; pending work visible; safety escalation remains active. |

## 16. Delivery sequence and Cursor Pro execution instructions

| Phase | Build and exit criteria |
|---|---|
| 0 — Discovery | Inventory repo and actual service routes; data ownership, policies, event map, UI token audit, risk review; obtain product approval for proposed mapping. No destructive changes. |
| 1 — Intelligence and visibility | Add scoped case/event model, audit, read-only IVY query/briefing, dashboard, LiveFlow, Property Pulse and Decision Centre skeleton. Existing module links work; verified counts, evidence and accessibility tests pass. |
| 2 — Governed triage | Inbound normalisation, identity, intent, duplicate detection, case creation proposals, policy engine, approvals, safety escalation, outbox/timers. Run shadow mode and compare human triage; assistant mode before writes. |
| 3 — Maintenance end to end | Approved supplier selection, availability, quote approval, scheduling, notifications, chasing, evidence verification and closure; optional HeyTeam adapter after contract validation. Pilot low-risk workflows with real operators, measured baselines, explicit rollback. |
| 4 — Expand and prove value | Inspection/compliance/rent routine automation, handover, portfolio watch, reporting and ROI; measured quality gates before wider autonomy. Validate external PMS adapters, voice and mobilisation separately. |

**Cursor Pro instruction:** Treat this Markdown as the product requirements and UX contract. Read the repository first and write a short implementation plan identifying existing components, APIs, services, data model and tests. Do not replace working modules or infer actual routes from mock-up text. Implement one phase at a time on a branch using existing design tokens and component library; prefer additive migrations, typed contracts, scoped feature flags and reusable LiveFlow components. For each phase produce migration/rollback, unit and integration tests, end-to-end tests, accessibility review, screenshots compared against these mock-ups, audit evidence, known limitations and a demo with synthetic data. Stop before enabling any production external write or autonomy unless authorised policy and acceptance gates are approved. Never send real tenant/contractor messages during QA.

**Pilot quality gates (proposed):** compare shadow triage against reviewed human cases, require zero missed known emergency test cases, zero cross-tenant leakage, zero duplicate financial commitments, all approval and audit tests pass, and agreed workflow-specific precision/recall and error thresholds before enabling Employee/Autopilot. Track manual minutes, resolution quality, overrides and tenant experience with a measured pre-pilot baseline. Product owner approves deployment scope and rollback. Use existing monitoring; rollback by flag, pause writes, preserve/reconcile events and return to manual workflow.

**Definition of done:** operator can understand status, owner and next action in under 30 seconds in representative usability tests; all key cards drill into records; mobile and keyboard flows work; reports reconcile; IVY never acts beyond policy; current manual workflows continue; failures are visible and recoverable; no unsupported performance/ROI/compliance claims. Design mock-ups are references rather than production code; implementation must be reviewed with actual users before describing usability as 10/10.

