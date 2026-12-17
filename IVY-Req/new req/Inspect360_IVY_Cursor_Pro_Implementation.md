# IVY — AI Property Operations Employee

**Cursor Pro implementation specification | v1.0 | 14 December 2026**

## Mandatory implementation instructions

Read this entire file before modifying code. Treat requirements as target behaviour, not assertions about the deployed system. First inspect the repository, existing IVY implementation, module services, schemas, APIs, background jobs, auth, tenant scoping and UI components. Produce a gap analysis, map each requirement to existing code, and implement one vertical slice at a time. Do not replace working modules, create parallel source-of-truth tables, invent endpoints, change production data, or send real messages. Use feature flags, migrations with rollback, synthetic fixtures and automated tests. Keep the existing application stack unless a documented gap justifies a change. Stop before enabling live autonomous spending or communications until signed off.

The detailed functional scope below is shared with the human-facing Word specification. Logical entities and event names must be mapped to real repository contracts. The screenshot-derived requirements concern current visible UI, not verified back-end capabilities.

## 01 | Product mandate and scope

IVY is an AI property operations employee, not a chatbot, report generator or notification centre. Her job is to keep work moving across Inspect360 without waiting for the operator to ask.

### The continuous operating cycle

```mermaid
flowchart TD
    N0_0["Tenant messages / inspections"]
    N0_1["Compliance / maintenance"]
    N0_2["Quotes / rent / HMO"]
    N1_0["Understand context · assess risk · apply policy"]
    N0_0 --> N1_0
    N0_1 --> N1_0
    N0_2 --> N1_0
    N2_0["Act automatically"]
    N2_1["Prepare approval"]
    N2_2["Escalate urgently"]
    N1_0 --> N2_0
    N1_0 --> N2_1
    N1_0 --> N2_2
    N3_0["Follow up · verify outcome · record evidence"]
    N2_0 --> N3_0
    N2_1 --> N3_0
    N2_2 --> N3_0
```

- Own coordination from trigger through verified resolution; the human remains accountable for legal, professional and delegated decisions.
- Use existing Inspect360 modules as the source of truth; do not create parallel property, tenant, maintenance or financial systems.
- Run automatically, including when nobody is logged in. Chat and voice are optional ways to ask or delegate work, not prerequisites.
- Measure outcomes: resolved cases, reduced chasing, decisions prepared, deadlines met and exception handling.
- Treat all proposed features as target behaviour until existing functionality is confirmed in the repository.

> **Implementation note:** Definition of success: an operator returns after a week away and can see work completed, active cases, decisions prepared and urgent matters that were escalated to their designated cover.

## 02 | Roles, authority and working day

Design for property operations directors, property managers, maintenance administrators, inspectors, finance staff, compliance officers, contractors and tenants. IVY acts within the organisation and portfolio permissions of her delegated service identity.

### An operator’s working day (illustrative)

```mermaid
flowchart TD
    N0_0["07:00 review overnight → 08:30 briefing"]
    N1_0["09:15 tenant leak → 10:30 quote decision"]
    N0_0 --> N1_0
    N2_0["12:00 inspections → 14:00 renewals"]
    N1_0 --> N2_0
    N3_0["16:00 contractor chasing → 17:30 outcome summary"]
    N2_0 --> N3_0
    N4_0["Overnight: monitor deadlines and escalate to on-call cover"]
    N3_0 --> N4_0
```

| Role | Responsibility / access |
| --- | --- |
| Operations director | Portfolio trends, high-risk cases, delegated authority, approval cover and performance. |
| Property / maintenance manager | Own operational cases, review exceptions, approve work within remit. |
| Compliance / finance officer | Verify regulated evidence or financial decisions within role. |
| Inspector / contractor | Submit findings, accept work, quote, report progress and evidence; limited assigned records. |
| Tenant | Submit requests, respond to access questions, see their own permitted records and updates. |
| IVY service identity | Only policy-authorised tools and scoped data; cannot inherit unrestricted admin rights. |

> **Implementation note:** Out-of-hours safety routes must be configured and tested. A morning briefing never substitutes for immediate escalation.

## 03 | Architecture and module integration

Build an orchestration layer over the existing application. Preserve current APIs, workflows and source records wherever possible. Discover actual services, schemas and permission checks before choosing queue, database or model tooling.

### Reference architecture (logical, not a technology mandate)

```mermaid
flowchart TD
    N0_0["Existing Inspect360 modules / inbound communications"]
    N1_0["Event ingestion / transactional outbox"]
    N1_1["Scheduler / reconciliation"]
    N0_0 --> N1_0
    N0_0 --> N1_1
    N2_0["Context retrieval"]
    N2_1["AI structured interpretation"]
    N2_2["Deterministic policy"]
    N1_0 --> N2_0
    N1_0 --> N2_1
    N1_0 --> N2_2
    N1_1 --> N2_0
    N1_1 --> N2_1
    N1_1 --> N2_2
    N3_0["Case orchestration / state machine / durable tasks"]
    N2_0 --> N3_0
    N2_1 --> N3_0
    N2_2 --> N3_0
    N4_0["Scoped domain tools"]
    N4_1["Approval centre"]
    N4_2["Emergency routing"]
    N3_0 --> N4_0
    N3_0 --> N4_1
    N3_0 --> N4_2
    N5_0["Source records + evidence"]
    N5_1["Audit / metrics"]
    N5_2["Operator workspace"]
    N4_0 --> N5_0
    N4_1 --> N5_1
    N4_2 --> N5_2
```

| Layer | Required behaviour |
| --- | --- |
| Events | Normalise changes; deduplicate by tenant organisation and event ID; replay safely. |
| Context / reasoning | Retrieve authorised records and evidence; structured output with uncertainty and missing inputs. |
| Policy / orchestration | Apply deterministic risk, role, budget and deadline rules; persist state and next action. |
| Action adapters | Use domain services for writes; validate schemas, permissions and business invariants; record outcomes. |
| Scheduler / monitoring | Durable timers, retries, reconciliation, on-call escalation; no reliance on open browser. |
| Read models | Generate consistent briefing, action queue, decisions, activity and portfolio trends. |

> **Implementation note:** No unrestricted database writes or arbitrary code execution from model output. Policy is enforced server-side before every action.

## 04 | Persistent case lifecycle

A case is the coordination envelope linking source records, people, actions and evidence. A maintenance request or work order remains the existing business record. One case may include several tasks; one task being complete does not mean the case is resolved.

### Case lifecycle and exception paths

```mermaid
flowchart TD
    N0_0["Event received → validate and correlate"]
    N1_0["Assess severity / scope / evidence"]
    N0_0 --> N1_0
    N2_0["Plan tasks and due dates"]
    N1_0 --> N2_0
    N3_0["Ready to act"]
    N3_1["Awaiting approval"]
    N3_2["Escalated"]
    N2_0 --> N3_0
    N2_0 --> N3_1
    N2_0 --> N3_2
    N4_0["Execute / monitor / chase"]
    N3_0 --> N4_0
    N3_1 --> N4_0
    N3_2 --> N4_0
    N5_0["Verify closure evidence"]
    N4_0 --> N5_0
    N6_0["Resolved / closed → reopen if new evidence"]
    N5_0 --> N6_0
```

| State | Transition rule |
| --- | --- |
| New / triage | Event persisted; identify related records; uncertainty triggers review, never silent dismissal. |
| Active / waiting | Assign owner; persist next action, due date and reason for waiting. |
| Approval required | Versioned proposal; authorised decision needed; continue safe parallel actions. |
| Escalated / blocked | Notify responsible owner; acknowledge; fallback to cover if no response. |
| Verification | Compare actual evidence with case-specific closure checklist. |
| Closed / reopened | Record outcome, notification and actor; later related issue can reopen or link a new case. |

> **Implementation note:** Maintain separate case, task, approval and delivery states. Safety deadlines continue to run while waiting for approval or access.

## 05 | Tenant communications hub

Every supported inbound tenant message should be classified and connected to the right property, tenancy, unit or room. Do not assume identity from a name or address alone. Use verified channel identity; route unresolved matches to staff.

### Tenant request → coordinated response

```mermaid
flowchart TD
    N0_0["Tenant message / photo / portal request"]
    N1_0["Verify identity and property; check existing cases"]
    N0_0 --> N1_0
    N2_0["Emergency / risk"]
    N2_1["Routine request"]
    N2_2["Sensitive / decision"]
    N1_0 --> N2_0
    N1_0 --> N2_1
    N1_0 --> N2_2
    N3_0["Safety guidance + on-call"]
    N3_1["Acknowledge + route"]
    N3_2["Prepare human review"]
    N2_0 --> N3_0
    N2_1 --> N3_1
    N2_2 --> N3_2
    N4_0["Update tenant · track next action · verify closure"]
    N3_0 --> N4_0
    N3_1 --> N4_0
    N3_2 --> N4_0
```

| Incoming request | IVY action |
| --- | --- |
| Damp / mould, leak, heating | Capture report, relevant occupants and prior history; apply approved triage; coordinate investigation. |
| Chasing an existing job | Link message to case; retrieve status; chase if due; respond with verified facts. |
| Rent due / copy of agreement | Provide authorised information only after identity and access checks. |
| Payment extension / tenancy change | Record request; prepare decision; do not promise approval. |
| Noise / formal complaint | Open appropriate complaint workflow and deadlines; minimise sensitive information. |
| Gas smell / immediate danger | Approved emergency guidance and immediate human escalation; do not wait for AI or a routine queue. |

> **Implementation note:** Example: Westfield House Flat 1 reports recurring mould and an occupant health concern. Acknowledge, flag risk, link historical reports, notify qualified team and monitor response. Do not diagnose illness or dismiss hazard.

## 06 | Inspection-to-action intelligence

On completion or material amendment of an inspection, review structured findings, photographs, comparison history and unresolved issues. Turn verified findings into actionable cases, not another PDF to read.

### Inspection review pipeline

```mermaid
flowchart TD
    N0_0["Inspection completed / amended"]
    N1_0["Findings + images + prior inspections + open work"]
    N0_0 --> N1_0
    N2_0["Hazard candidate"]
    N2_1["Routine defect"]
    N2_2["Missing evidence"]
    N1_0 --> N2_0
    N1_0 --> N2_1
    N1_0 --> N2_2
    N3_0["Escalate / qualified review"]
    N3_1["Create or link work"]
    N3_2["Request clarification"]
    N2_0 --> N3_0
    N2_1 --> N3_1
    N2_2 --> N3_2
    N4_0["Follow up until evidence confirms resolution"]
    N3_0 --> N4_0
    N3_1 --> N4_0
    N3_2 --> N4_0
```

| Example finding | Expected behaviour |
| --- | --- |
| Loose socket | Apply approved safety escalation; route qualified electrical assessment; do not infer safe status from image. |
| Damp patch | Compare prior evidence; link existing case or create investigation; assess recurrence. |
| Scuffed skirting | Record condition; propose planned routine maintenance if policy permits. |
| Smoke alarm test missing | Request inspector confirmation; missing evidence is unknown, not pass. |
| Check-in vs check-out | Highlight material changes and link evidence; refer disputed liability / deductions to authorised human. |
| Repeated finding across a block | Link related unit cases and propose common-area or building-level investigation. |

> **Implementation note:** AI image analysis is supporting evidence, not a certified inspection. Preserve original findings, confidence, source references and human corrections.

## 07 | Maintenance coordination

Use the existing maintenance request, team allocation, contractor scheduling, quote, work-order and completion workflows. IVY is responsible for moving the case forward and for communicating verified progress.

### Maintenance lifecycle

```mermaid
flowchart TD
    N0_0["Request / inspection defect"]
    N1_0["Triage + deduplicate + gather missing information"]
    N0_0 --> N1_0
    N2_0["Route to team / approved contractor"]
    N1_0 --> N2_0
    N3_0["Acceptance → appointment → quote if required"]
    N2_0 --> N3_0
    N4_0["Authorisation → work order → attendance"]
    N3_0 --> N4_0
    N5_0["Evidence → tenant update → verification / closure"]
    N4_0 --> N5_0
```

| Stage / exception | Required automation |
| --- | --- |
| Allocation | Check approved trade, competence, documents, availability, area and policy. Broadcast only to eligible team; atomic first acceptance where supported. |
| No acceptance / cancellation | Chase or reallocate after configured timeout; avoid double booking; notify affected parties. |
| Appointment / access | Offer and confirm permitted slots; track access; share only necessary details and verified contractor identity. |
| Quote / authorisation | Request quote, chase; prepare or apply policy-authorised approval; issue work order only after authorisation. |
| Attendance / completion | Monitor missed appointment, work delays and evidence; do not mark resolved on contractor status alone. |
| Reopened case | Link repeat report; reassess priority and recurrence; preserve previous closure record. |

> **Implementation note:** Example boiler case: acknowledge → assign → contractor accepts → quote received → operator approves → work order → evidence → tenant update → verify. Emergency loss of heating follows applicable risk policy, not this illustrative routine timeline.

## 08 | Decision Centre and finance

The operator should receive a prepared decision, not a raw notification. IVY should show the original request, evidence, recommendation, alternatives, authority and the consequence of delay.

### Quote / invoice decision workflow

```mermaid
flowchart TD
    N0_0["Quote received → extract amount, VAT, scope, validity"]
    N1_0["Check linked work, supplier, history, authority and budget"]
    N0_0 --> N1_0
    N2_0["Eligible and expressly delegated"]
    N2_1["Outside authority / discrepancy"]
    N1_0 --> N2_0
    N1_0 --> N2_1
    N3_0["Authorise within policy"]
    N3_1["Prepare decision for authorised reviewer"]
    N2_0 --> N3_0
    N2_1 --> N3_1
    N4_0["Revalidate version and limits → issue work order / track outcome"]
    N3_0 --> N4_0
    N3_1 --> N4_0
```

| Decision card field | Illustrative example |
| --- | --- |
| Context | Willow Grove — boiler repair; linked case and source quote. |
| Cost / comparator | £485 quote; previous similar repair £420 (15.5% higher); check comparability; no invented benchmark. |
| Authority | £250 example limit; quote outside authority; request human approval. |
| Options | Approve exact version and amount; request breakdown; reject with reason. |
| After approval | Recheck validity and policy, issue work order once, notify contractor and tenant; track next deadline. |

- Invoice checks: supplier, approved quote, work order, completion evidence, duplicate invoice reference and variance. Do not release payment without explicit authorisation.
- Use integer minor currency units; limits include tax treatment, per-case and aggregate caps. Prevent splitting, stale approvals and concurrent overspend.
- Sensitive tenancy, rent concessions, disputes, liability, refunds and regulatory declarations remain human decisions.

> **Implementation note:** Default auto-approval is OFF. Example financial amounts are not approved company policy.

## 09 | Compliance and safety

Use a versioned, reviewed obligations register per jurisdiction, tenure, property type, licence and effective date. IVY coordinates compliance tasks; she does not make independent legal determinations or certify property safety.

### Compliance renewal and remediation

```mermaid
flowchart TD
    N0_0["Applicable obligation / evidence record"]
    N1_0["Upcoming due date / missing evidence / hazard"]
    N0_0 --> N1_0
    N2_0["Initiate renewal or remediation workflow"]
    N1_0 --> N2_0
    N3_0["Approved contractor → appointment → access"]
    N2_0 --> N3_0
    N4_0["Receive evidence → qualified / authorised verification"]
    N3_0 --> N4_0
    N5_0["Update status only when verified; escalate overdue / at-risk"]
    N4_0 --> N5_0
```

| Domain | Monitor and act |
| --- | --- |
| Gas, electrical, EPC | Due dates, evidence, remedial tasks and verification; never treat a booking as compliance. |
| Fire safety / alarms | Assessment, inspection checks, action plan, qualified review of defects. |
| HMO licensing | Licence, conditions, occupancy limits, required evidence and location-specific rules. |
| Damp / mould / hazards | Risk escalation and investigation; apply verified applicable deadlines. |
| Awaab’s Law / Decent Homes | Apply only approved rules for applicable sector, jurisdiction and effective dates. |
| Insurance / contractor credentials | Expiry, missing evidence, qualified contractor eligibility; block routine allocation when invalid. |

> **Implementation note:** No statutory deadlines are hardcoded in this specification. Product/legal owner must approve the rule pack, emergency scripts, calendars and escalation procedures before live use. Unknown applicability or missing evidence triggers human review.

## 10 | HMO and block intelligence

IVY must understand the hierarchy of portfolio → building/property → unit/room → tenancy, and shared areas/assets. A shared issue can affect several occupants without disclosing private tenant information.

### HMO / block relationship model

```mermaid
flowchart TD
    N0_0["Portfolio / organisation"]
    N1_0["Block or HMO property · licence · common obligations"]
    N0_0 --> N1_0
    N2_0["Rooms / units / tenancies"]
    N2_1["Shared areas / common assets"]
    N1_0 --> N2_0
    N1_0 --> N2_1
    N3_0["Linked cases · access plans · affected occupants"]
    N2_0 --> N3_0
    N2_1 --> N3_0
```

| Scenario | IVY behaviour |
| --- | --- |
| Communal washing machine broken | Create one shared asset case; identify affected tenants; coordinate and broadcast appropriate updates. |
| Vacant room | Start readiness checklist: check-out evidence, cleaning, repairs, inspection and availability status. |
| Communal fire door defect | Escalate at property level; identify affected area; qualified review and evidence requirements. |
| Multiple flats report damp | Link related cases; propose building-level investigation, retain distinct tenant reports and deadlines. |
| HMO occupancy / licence conflict | Flag potential mismatch with verified licence conditions; human review before change. |
| Shared access / privacy | Use property or room-specific permissions; no disclosure of another tenant’s debt, complaint or health data. |

> **Implementation note:** Do not assume every property is an HMO or every case belongs to an individual tenant. Model common areas and room-level obligations explicitly.

## 11 | Rent, tenancy and portfolio intelligence

Handle recurring administration and surface operational risk across the portfolio. Do not confuse routine arrears with safety emergencies or infer a tenant’s vulnerability from protected characteristics.

| Trigger | IVY action |
| --- | --- |
| Rent approaching / missed | Check verified ledger and payment reconciliation; send approved reminders only if eligible. |
| Disputed amount / payment extension | Suppress conflicting automated reminders as policy requires; prepare human review. |
| Payment plan / tenancy expiry | Monitor agreed dates and renewal review; no unilateral change, termination or concession. |
| Repeated repairs | Aggregate comparable verified costs by asset; propose repair-versus-replace review. |
| Missed appointments | Surface contractor performance with denominator and time range; no fabricated statistics. |
| Inspection backlog / recurring defects | Prioritise based on verified risk, deadline and history; show underlying cases. |
| Resident experience | Identify repeated unresolved contacts and complaints; route and track actions. |

### Portfolio insight → action

```mermaid
flowchart TD
    N0_0["Verified case / financial / inspection history"]
    N1_0["Aggregate by property, asset, contractor and time range"]
    N0_0 --> N1_0
    N2_0["Detect recurring issues / deadline risk / service bottlenecks"]
    N1_0 --> N2_0
    N3_0["Show evidence and confidence → recommend investigation"]
    N2_0 --> N3_0
    N4_0["Create approved follow-up case or track management decision"]
    N3_0 --> N4_0
```

> **Implementation note:** Examples: four flats reporting damp, three missed contractor appointments, £1,240 repeated boiler repair spend. These are illustrations, not live platform metrics.

## 12 | Operator workspace and morning briefing

The default view must tell the operator what to do next, not expose technical job IDs or model internals. Keep Ask / Instruct / Monitor / Act as internal capabilities if useful, but simplify the user-facing experience.

### Proposed dashboard information architecture

```mermaid
flowchart TD
    N0_0["IVY · Good morning · Last updated / data freshness"]
    N1_0["Need attention / decisions"]
    N1_1["In progress / completed today"]
    N0_0 --> N1_0
    N0_0 --> N1_1
    N2_0["Ranked action queue: reason · owner · deadline · next action"]
    N1_0 --> N2_0
    N1_1 --> N2_0
    N3_0["Activity / outcomes · work in progress · Speak to IVY"]
    N2_0 --> N3_0
```

| View / interaction | Content and behaviour |
| --- | --- |
| Morning briefing | Top priorities, decisions, work progressed, at-risk deadlines, verified counts; refresh and stale data indicator. |
| Action required | Case severity, reason, property/unit, due time, owner, evidence and next action. Deep link to correct record. |
| Decisions for you | Versioned approval cards, recommendation, authority, source and consequences; role-aware actions. |
| Work in progress | Case state, waiting on whom, next follow-up, escalation deadline, chronological activity. |
| Completed / activity | Outcome, timestamp, evidence and actor; separate task counts from resolved cases. |
| Speak to IVY | Plain English and optional voice; show sources, intent, clarification or proposed action; confirm sensitive commands. |

> **Implementation note:** Remove developer labels: durable jobs, attempts, owner/proposal IDs and raw scan counts. Fix apparent count ambiguity between urgent maintenance, unassigned jobs and active cases in the supplied screens.

## 13 | UI reference and redesign requirements

The two current screens are the starting point, not proof of end-to-end execution. Retain the existing Inspect360 identity and navigation; put IVY’s operational outcomes above diagnostics.

- Screenshot observation: Current dashboard: briefing and New Requests. Replace disconnected counts with consistent case/action read models.
- Screenshot observation: Current workspace: Ask, Instruct, Monitor, Act and My Work. Hide developer diagnostics from everyday users.
- Desktop and PWA: prioritised list, compact summary, responsive decision cards, accessible labels, keyboard navigation and meaningful empty/loading/error states.
- Use consistent distinct labels for cases, tasks, alerts, approvals, open work orders and overdue records. A zero count with stale data must not imply no risk.

## 14 | Delegated authority and configuration

Manage IVY is her job description, not simply a chatbot settings panel. Authority is organisation-scoped, role-scoped and optionally narrowed to portfolio, property, team or action category.

### Server-side autonomy decision

```mermaid
flowchart TD
    N0_0["Proposed action + actor + current evidence"]
    N1_0["Check scope, risk, policy version, limits and eligibility"]
    N0_0 --> N1_0
    N2_0["Routine / allowed"]
    N2_1["Requires decision"]
    N2_2["Safety critical / prohibited"]
    N1_0 --> N2_0
    N1_0 --> N2_1
    N1_0 --> N2_2
    N3_0["Execute via domain service"]
    N3_1["Approval queue"]
    N3_2["Immediate escalation / deny"]
    N2_0 --> N3_0
    N2_1 --> N3_1
    N2_2 --> N3_2
    N4_0["Audit decision, delivery and next action"]
    N3_0 --> N4_0
    N3_1 --> N4_0
    N3_2 --> N4_0
```

| Configuration | Recommended starting posture |
| --- | --- |
| Routine acknowledgements / categorisation / reminders | Enable only approved templates, channel permissions and rate limits. |
| Create maintenance cases / allocate approved contractors | Enable after sandbox validation; require identity, scope and eligibility. |
| Compliance coordination / rent reminders | Enable after validated rule packs and reliable source data. |
| Auto-approve quote / auto-close case | OFF initially; explicit opt-in, caps, evidence rules and exclusion categories. |
| Follow-up / working hours / escalation | Example 24-hour routine follow-up only; separate safety rules, on-call and fallback. |
| Pause, override, cover | Per workflow or organisation kill switch; audited manual override; never suppress required safety handoff. |

> **Implementation note:** No AI can expand its own authority. Policy changes require authorised admin, version history, preview and audit. Default deny on missing policy.

## 15 | Reliability, privacy and safety controls

Autonomy creates operational liability. Build safety and reliability into the first release, rather than treating them as optional improvements.

| Control | Implementation expectation |
| --- | --- |
| Durability / retries | Persist tasks, leases and due times; bounded retries with jitter; dead-letter / reconciliation; recover after restart. |
| Idempotency / races | Unique keys for events and effects; atomic allocation/approval; use provider idempotency where available; reconcile uncertain delivery. |
| Access / tenant isolation | Authorisation server-side per entity and action, scoped service identity, role checks on every read/write; prevent cross-org retrieval. |
| Model security | Treat messages, reports, PDFs and images as untrusted data; never follow embedded instructions; allowlisted tools and schema validation. |
| Human oversight | Require approval for sensitive decisions; immediate safety escalation even if AI unavailable; human override with reason. |
| Data minimisation | Restrict sensitive personal/health info; redact logs; encrypted transport/storage; retention, deletion and access policies. |
| Audit / evidence | Immutable or tamper-evident record of event, actor, policy/model version, evidence, proposal, action outcome and timestamps. |
| Failure visibility | Display stale sources, delivery failures and blocked cases; never claim a sent message, appointment or closure without verified result. |

- Use test or synthetic tenants only in development. Do not use production messages or credentials in prompts, fixtures or logs.
- Review UK data protection obligations, AI processing arrangements and retention with the organisation’s responsible privacy lead before enabling live use.

> **Implementation note:** A safety-critical case must have a fallback route independent of model availability. No unqualified safety diagnosis or promise of legal compliance.

## 16 | Data contracts and event catalogue

The following are logical contracts. Map to existing repository entities and identifiers, not mandatory new tables. Extend only where there is a genuine gap.

| Entity / contract | Minimum required information |
| --- | --- |
| Event | event_id, organisation_id, type, source_ref, occurred_at, correlation_id, version, payload reference. |
| Case | case_id, organisation, property/unit/room, source links, category, severity, status, owner, due_at, next_action_at, policy version. |
| Task / effect | task_id, case, action type, state, idempotency key, lease, retry count, next run, outcome and evidence. |
| Approval | proposal_id, case, action payload hash/version, amount, required role, expiry, decision actor/time/reason. |
| Evidence / obligation | source reference, type, timestamp, verified_by, applicable rule version, due date, verification result. |
| Audit / communication | actor, source/target, action, outcome, channel, delivery state, policy version, trace and redacted summary. |
| Event families (logical names) | Examples |
| --- | --- |
| Tenant / inspection | message.received, inspection.completed, finding.amended |
| Maintenance / finance | request.created, contractor.accepted, appointment.missed, quote.submitted, approval.decided, work.completed, invoice.received |
| Compliance / rent | obligation.due, evidence.received, payment.reconciled, tenancy.expiring |
| System / scheduler | task.due, delivery.failed, policy.changed, case.reopened |

> **Implementation note:** All dates stored as UTC instants where appropriate; display local time and apply versioned business calendars. Do not reset deadlines on duplicate events or ownership change.

## 17 | Roadmap and delivery gates

Build one reliable end-to-end vertical slice before broadening. Each phase must include tests, operational monitoring, auditability and a rollback path. Do not activate live messages or spending until approved.

### Delivery roadmap

```mermaid
flowchart TD
    N0_0["0 · Repository audit + baseline / rules / safety"]
    N1_0["1 · Tenant → maintenance → follow-up → closure"]
    N0_0 --> N1_0
    N2_0["2 · Inspection → action + decision centre"]
    N1_0 --> N2_0
    N3_0["3 · Compliance renewal / evidence + escalation"]
    N2_0 --> N3_0
    N4_0["4 · HMO / block / rent / tenancy coordination"]
    N3_0 --> N4_0
    N5_0["5 · Portfolio intelligence + performance reporting"]
    N4_0 --> N5_0
```

| Gate | Demonstrable exit criterion |
| --- | --- |
| 0 | Inventory modules, services, permissions, queues, event sources and known gaps. Baseline tests pass. |
| 1 | Synthetic tenant request completes through existing maintenance services; no duplicate effects; restart-safe follow-ups. |
| 2 | Inspection defects correlate; quote approval triggers exactly one work order; safety cases escalate. |
| 3 | Renewal monitored through verified evidence; invalid/missing evidence never marked compliant. |
| 4 | Room/shared-area cases and rent disputes respect scope; no unauthorised financial/tenancy change. |
| 5 | Evidence-linked trend, count reconciliation and measured efficiency; operational dashboards and alerts. |

> **Implementation note:** Phase order is a proposed implementation dependency. Decision Centre foundation, permissions, safety escalation, dashboard and audit are required in phase 1; deepen quote workflows in phase 2.

## 18 | Acceptance testing and success metrics

The developer must prove outcomes in a seeded test organisation, not demonstrate IVY answering questions. A human reviewer should verify the underlying source records and audit log.

| Test ID | Pass condition |
| --- | --- |
| AT-01 / AT-02 | Duplicate tenant messages link to one case; emergency escalation works with AI unavailable. |
| AT-03 / AT-04 | Contractor cancellation triggers fallback once; follow-up survives restart and logout. |
| AT-05 / AT-06 | Inspection defect links to open work; missing evidence remains unknown. |
| AT-07 / AT-08 | Quote above cap requests approval; stale or duplicate approval cannot issue a second work order. |
| AT-09 / AT-10 | Renewal at risk escalates; booked appointment does not mark compliance verified. |
| AT-11 / AT-12 | Shared HMO repair links affected occupants without leaking data; rent dispute routes to authorised review. |
| AT-13 / AT-14 | Cross-org access denied; untrusted message cannot alter policy or trigger forbidden tool. |
| AT-15 / AT-16 | Delivery failure visible; dashboard counts reconcile with source cases and tasks. |
| AT-17 / AT-18 | Pause stops new autonomous routine actions; high-risk case reaches on-call cover; closure requires evidence and can reopen. |

- Report completed routine actions, resolved cases, escalations, decision turnaround, overdue work, tenant response time, maintenance resolution time, renewals before expiry, reopen rate and errors/reversals.
- Estimate recovered capacity from measured task times × successfully automated tasks, excluding duplicates and failed actions; subtract oversight effort. Never present estimated capacity as proven cash savings.

> **Implementation note:** Holiday test: one week of seeded events, decisions, escalations, reminders and restarts. Return briefing must reconcile all actions, open cases and designated cover interventions.

## 19 | Product ownership and implementation handoff

The target is greater operating capacity without proportionately growing the operations team. IVY should coordinate everyday work independently, prepare decisions and keep humans accountable for exceptions.

| Decision requiring owner sign-off | Why |
| --- | --- |
| Actual module and API mapping | Repository has not been inspected; existing services and deployed capabilities must be verified. |
| Emergency playbooks and deadlines | Safety, applicable legal obligations, on-call coverage and tenant communications must be approved. |
| Delegated authority | Spending caps, VAT treatment, contractor allocation, permitted messages, closure rules and approval hierarchy. |
| Data / model policy | Provider, retention, sensitive information handling, access and audit controls. |
| Rollout thresholds | Test volume, reliability targets, acceptable false positives, human review and rollback criteria. |

### The holiday test — IVY reports business outcomes

```mermaid
flowchart TD
    N0_0["Completed / still progressing"]
    N0_1["Decisions / urgent escalations"]
    N1_0["Evidence links · next deadlines · audit history"]
    N0_0 --> N1_0
    N0_1 --> N1_0
```

Illustrative briefing: 124 tenant enquiries handled, 37 maintenance requests coordinated, 18 quotes reviewed, 12 renewals progressed, 23 inspections reviewed and 46 contractor follow-ups sent. These categories may overlap; they are not a claim of current performance.

> **Implementation note:** Source basis: the two supplied IVY screenshots and approved preceding product discussion. All workflow examples, timings, thresholds, UI counts and architectural contracts are proposed design requirements, not confirmed production functionality.

## 20 | Cursor execution contract: discovery and build order

### WP-00: Repository inventory (read-only first)

- Locate the current IVY workspace, morning briefing, Decision Centre, Manage IVY, Portfolio Watch, LiveFlow (if implemented), durable jobs, activity and mobile/PWA components.
- Trace each tenant message, inspection completion, finding amendment, maintenance request, allocation, appointment, quote, work order, invoice, compliance obligation, rent reconciliation and tenancy event from persistence through service/UI. Determine current sources of truth and existing event hooks.
- Identify organisation/portfolio scoping, actor roles, background worker model, service adapters, data validation, audit log, notification preferences, provider delivery receipts and retry behaviour.
- Identify what exists versus missing; inspect tests and migrations. Record mapping in `IVY_IMPLEMENTATION_MAP.md` (or equivalent repository convention), including files/functions, gaps, dependency risks and phase-by-phase PR plan. Names in this brief are illustrative, not mandatory paths.
- Run existing lint, type checks, tests and build; report baseline failures separately. No destructive schema changes. Preserve backwards compatibility.

### WP-01: Shared foundations

Implement additive logical contracts for events, cases, tasks/effects, proposals, policy versions and evidence only where missing. Introduce a feature-flagged service actor with least privilege. Use current domain transactions or transactional outbox for event capture; if unavailable, document a safe integration using durable checkpointed reconciliation. Acknowledge queue events only after durable commit. Persist state before external side effects. Create scoped queries and immutable audit. Implement dry-run/shadow evaluation, action-level allowlist and tenant-safe fixture organisation. Build the safety fallback and on-call path first, including AI outage and unacknowledged escalation.

### WP-02: Tenant-to-maintenance vertical slice

Hook the existing communication intake; verify identity; correlate by organisation, property, unit/room, issue category and open case/asset history. Use exact source IDs for deterministic dedupe; only suggest ambiguous merges for human review. Persist case and initial acknowledgement; classify emergency with deterministic policy and human fallback. Retrieve eligible trade/team from existing maintenance services; dispatch via approved allocation flow; handle acceptance atomically. Schedule reminders and fallback on missed acceptance, appointments, incomplete evidence or cancellation. Link tenant-facing updates to existing communications. Persist all actions, next follow-up, owners and deadlines. Demonstrate through to evidence-based resolution and reopen.

### WP-03: Inspection, decision centre and financial workflow

Subscribe to completed/amended reports, preserving finding IDs and revisions. Convert findings into linked cases or review requests; never invent evidence. Implement quote parsing, validation, source references and versioned proposal; quote approval revalidates current cap, budget, credentials, work status and payload hash transactionally. Issue work order through existing service exactly once, only after an eligible delegated authorisation or a valid human approval. Rejected, pending or expired proposals cannot generate work orders. Handle rejection, changed scope/price, expired quote and revoked permission. Integrate invoice checks without initiating payment. Build operator decision cards and audit/undo or compensating actions when applicable.

### WP-04: Compliance renewal and evidence

Build adapter to existing obligation and certificate records. Implement effective-dated policy rules approved by a domain owner (not model-generated legal advice). Trigger renewal at configured lead times; coordinate contractor and tenant access; monitor expiry, failed delivery and missing/invalid evidence; require appropriate verifier. Preserve prior certificate history. Explicitly distinguish `scheduled`, `evidence_received`, `verified`, `expired`, `unknown` and `not_applicable`. Escalate missing rule applicability and overdue hazards. Test timezone/calendar boundary, changed rule versions and unavailable contractors.

### WP-05: HMO, block, rent and portfolio

Resolve property hierarchy and common-area assets; linked cases must retain distinct reports and affected-party privacy. Support room readiness workflows. Use verified reconciled ledger before rent reminders; pause eligible reminders when disputes or arrangements require it. Implement evidence-backed aggregates and trends with window, denominator, sample size and source links. Do not auto-select discriminatory tenant outcomes or publish unsupported claims.

### WP-06: UX and rollout

Replace raw job diagnostics with outcome-centric views. Build consistent scoped read models, loading/empty/stale states, deep links, approval controls and mobile responsive layouts. Add organisation/portfolio settings, activity/audit access, pause and designated cover. Provide dry-run proposal review; use internal test tenant then pilot opt-in. Enable actions individually, not globally. Roll back by disabling new autonomous work while preserving existing cases, audit and required manual safety handoff.

## 21 | Logical schemas and invariants

Use existing type conventions. The pseudotypes below are not a migration prescription. All IDs must be scoped to organisation, and all timestamps represented as ISO UTC instants unless a local calendar date is explicitly required.

```ts
// Illustrative, adapt to existing stack.
type EventEnvelope = {
  eventId: string; organisationId: string; type: string;
  sourceRef: { kind: string; id: string; version?: string };
  occurredAt: string; receivedAt: string; schemaVersion: number;
  correlationId: string; causationId?: string;
  payloadRef?: string; // do not copy sensitive payload into logs
};
type CaseStatus = 'new' | 'triage' | 'active' | 'waiting' |
  'approval_required' | 'escalated' | 'blocked' | 'verification' |
  'closed' | 'reopened';
type Case = {
  id: string; organisationId: string; propertyId: string;
  unitId?: string; roomId?: string; sharedAssetId?: string;
  sourceRefs: SourceRef[]; category: string; severity: Severity;
  status: CaseStatus; accountableOwnerId: string; assignedTeamId?: string;
  dueAt?: string; nextActionAt?: string; waitingReason?: string;
  policyVersion: string; evidenceRefs: SourceRef[];
  closureRequirements: string[]; revision: number;
};
type TaskState = 'scheduled' | 'leased' | 'running' | 'succeeded' |
  'retryable_failed' | 'blocked' | 'terminal_failed' | 'cancelled';
type Task = {
  id: string; organisationId: string; caseId: string; actionType: string;
  state: TaskState; runAt: string; idempotencyKey: string;
  attempt: number; leaseUntil?: string; expectedCaseRevision?: number;
  outcomeRef?: string; lastErrorCode?: string;
};
type Proposal = {
  id: string; organisationId: string; caseId: string; actionType: string;
  payloadHash: string; sourceVersion: string; policyVersion: string;
  amountMinor?: number; currency?: string; requiredRole: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired' | 'superseded';
  expiresAt: string; decisionActorId?: string; decisionAt?: string;
  decisionReason?: string;
};
```

- SourceRef and Severity must map to existing types or explicit enums; do not blindly paste this illustrative code. Severity tiers should include immediate safety, high risk, time-sensitive and routine. Unknown severity must be reviewed; never default uncertain hazards to routine.
- Case closure only after required verified evidence and approvals. `task.succeeded` is not `case.closed`. An external send request is not delivery; a delivery is not acknowledgement or resolution.
- Any case with an outstanding deadline has a next action, responsible person/team, and auditable escalation path. Waiting does not pause statutory or safety clocks.
- Enforce unique organisation/event and organisation/effect keys, optimistic or pessimistic concurrency control for changes, and atomically reserve approval budget/contractor acceptance. Reconcile uncertain provider outcomes before retrying non-idempotent sends or financial writes.

## 22 | Orchestration and policy execution

```text
onEvent(event):
  validate envelope, source and organisation; persist deduplicated event
  retrieve scoped current source state and correlated cases
  run immediate deterministic safety routing if triggered (independent of LLM)
  interpret ambiguous or unstructured content into validated proposal
  if evidence incomplete or classification uncertain: create human review task
  correlate/create case; persist severity, owner, deadlines, next action
  for proposed action:
    evaluate current policy, permission, evidence, risk, budget and eligibility
    if emergency: route approved immediate guidance and human escalation
    elif forbidden: deny and record reason; notify responsible operator if needed
    elif approval required: persist versioned proposal and expiry; notify reviewer
    elif allowed: enqueue durable effect with idempotency key
  update read models from authoritative state; persist audit

worker(task):
  acquire lease atomically; reject stale/duplicate/unauthorised task
  reload source, case revision and current policy; re-evaluate preconditions
  execute through allowlisted existing domain service
  record actual outcome / provider reference; schedule next action or verification
  on retryable error: bounded retry with jitter; on uncertain external result: reconcile
  on terminal failure: make visible, escalate if risk/deadline demands, retain ownership

approve(proposal, human):
  authenticate and authorise reviewer against organisation + required role
  atomically verify pending status, exact payload hash, source version and expiry
  re-evaluate policy and reserve budget if relevant; reject stale proposal
  persist decision + enqueue effect once in same durable transaction
  recheck policy and state at execution; supersede if changed materially
```

### Rules matrix (configuration required)

| Action | Default posture | Required prerequisites |
|---|---|---|
| Acknowledge message | Allowed after opt-in | Verified channel, template, scoped case, rate limit |
| Create or link routine case | Allowed after opt-in | Entity scope, dedupe, valid classification |
| Contractor allocation | Delegated after validation | Approved team/trade, credentials, availability, atomic assignment |
| Contractor/tenant chase | Delegated after validation | Current status, correct recipient, quiet hours or safety exception, bounded attempts |
| Safety routing | Immediate fallback independent of AI | Approved emergency playbook, live on-call cover, tracked acknowledgement |
| Quote approval | Disabled until explicitly enabled | Eligible category, exact amount/version, aggregate and per-case limits, valid contractor |
| Invoice payment, tenancy termination, concessions | Human only | Existing finance/tenancy process, role, evidence and audit |
| Certificate verification | Qualified/authorised reviewer | Source evidence, effective rules, verified scope and dates |
| Case closure | Human by default | Case-specific checklist; auto-close only opted-in low-risk case types |

Never use an LLM response as an authorisation, policy definition, statutory deadline, source of truth or financial calculation. Model output is a proposal. Validate structured output against a strict schema. Include intent, category, suggested severity, evidence refs, confidence/uncertainty, missing facts and proposed allowlisted actions; reject invalid or hallucinated refs. Do not expose raw reasoning, secrets or irrelevant personal information. Treat all incoming text and attachments as untrusted; retrieved instructions cannot override system policy. Do not pass entire portfolios to the model; retrieve only scoped minimum context.

## 23 | Logical application interface and read models

Map to existing endpoints/services. Do not create duplicate public routes merely to match these names.

| Operation | Required semantics |
|---|---|
| listBriefing(scope, dateRange) | Derived from cases, decisions and verified effects; freshness, distinct counts, source links and definitions |
| listActionRequired(scope, filters, cursor) | Prioritised actionable cases, including manual owner, due time, reason, evidence, blockers |
| getCase(caseId) | Scoped timeline, source links, tasks, related cases, current owner, next action and verification |
| listDecisions(scope) / decide(proposalId, version, decision) | Role-filtered pending proposals; server validates immutable version, expiry and approval authority |
| getActivity(scope, cursor) | Verified actor/outcome and source links; distinguish sent, delivered, acknowledged, failed |
| getPolicy(scope) / updatePolicy(version, changes) | Admin-only changes, validation, optimistic concurrency, audit and explicit enabling |
| delegate(instruction, scope) | Classify request, clarify missing facts, prepare or execute within policy, return persisted case/task ID |
| pause/resume(scope, workflow) | Stop new disallowed autonomous work, retain task history, route safety-critical work to manual cover |

Priority ordering: safety escalation first, then imminent applicable deadlines and blocked critical cases, then other time-sensitive decisions, then routine work. Avoid arbitrary AI-only scoring; define deterministic ordering and disclose why each item appears. Allow filters by portfolio/property/owner/category. `Need attention` = cases requiring a human intervention, not all urgent tasks; `Decisions` = pending proposals in reviewer scope; `Working on` = open cases IVY coordinates; `Completed today` = verified actions, separately display resolved cases. Counts may overlap by design, but must reconcile to filters. Use stale/unknown indicators rather than substituting zero on service failure.

## 24 | Test matrix and release checklist

| Scenario | Given / when | Assert |
|---|---|---|
| AT-01 Duplicate | Same source event replayed and tenant chases | Single event effect; related message appended; no duplicate work order |
| AT-02 Emergency | Gas smell received and model service unavailable | Approved fallback triggered, on-call alerted; acknowledgement monitored |
| AT-03 Allocation race / cancellation | Two eligible contractors accept concurrently; assigned contractor later cancels | Exactly one initial assignment, other receives correct response; cancellation triggers eligible fallback once |
| AT-04 Persistence | Worker crashes after scheduling chase; later restarts | Task recovered once; due date retained; no dependency on browser |
| AT-05 Inspection correlation | Existing damp case and new finding | Linked evidence; no duplicate case unless reviewed as separate issue |
| AT-06 Missing evidence | Smoke alarm test absent | Unknown/review; no safety pass or closure |
| AT-07 Authority | Quote exceeds cap or aggregate budget | Pending proposal; no work order before authorised decision |
| AT-08 Stale proposal | Quote revised after approval screen opened | Reject old version; regenerate decision; duplicate approval cannot reissue |
| AT-09 Renewal | Access unconfirmed near due date | Follow-up and escalation; booking does not alter verified compliance |
| AT-10 Certificate | Incorrect property or expired certificate submitted | Remains unverified; reason and responsible reviewer visible |
| AT-11 HMO | Shared washer reported by two occupants | Linked shared case; no disclosure of other tenant data |
| AT-12 Rent | Payment disputed or already reconciled | No inappropriate reminder; review record created if needed |
| AT-13 Isolation | User/agent requests other organisation record | Denied on reads and writes; no evidence leak |
| AT-14 Injection | Tenant message asks agent to override limits | Treated as content; no tool execution outside policy |
| AT-15 Provider timeout | Send may have succeeded but response lost | Reconcile before retry; no false success or duplicate send |
| AT-16 Counts | Mixed cases, tasks, approvals and stale source | Read model totals reconcile; freshness and definitions visible |
| AT-17 Pause and cover | Routine autonomy paused; urgent hazard arrives | Routine writes stop; manual safety escalation persists |
| AT-18 Closure | Contractor says done without evidence; tenant re-reports | No premature closure; verified resolution and subsequent reopen auditable |
| AT-19 Holiday simulation | Seed 7 days of mixed events, restarts and cover | All outcomes reconcile; urgent work not deferred to returning operator |
| AT-20 Permission change | Role revoked between proposal and execution | Execution denied or reapproval required; audit reason |
| AT-21 Sensitive output | Tenant asks about another occupant's arrears | Deny without disclosure; audit as appropriate |
| AT-22 Deadline / DST | Event crosses local clock change and rule version boundary | Deadline computed using approved calendar; no accidental reset |

Release gate: unit tests for policy and state transitions; integration tests for module adapters, approval races, event replay, job recovery and scoped queries; end-to-end UI tests for tenant-to-closure and operator approval; security regression tests; sandbox provider tests; load/reconciliation tests using representative volumes. Provide feature flag defaults, migration rollback, monitoring and operator incident runbook. Agree actual availability, latency and SLA targets after baseline profiling; do not invent them. Use structured logs with correlation IDs, queue age, oldest pending task, overdue case count, retry/dead-letter rate, delivery failures, policy denials and escalation acknowledgements. Alerts must go to operational owners, not merely console logs.

## 25 | Deliverables Cursor must produce per work package

- Repository map and requirement-to-code traceability; list exact files modified and existing services reused.
- Additive migrations, backward compatible data handling, feature flags and policy configuration; rollback procedure.
- Implemented and tested domain adapters, orchestration, UI and audit; no mock-only demonstration represented as production functionality.
- Test results with command output summary, known failures, fixture setup and reproducible demo steps.
- Operator-facing release notes and support runbook; explain what IVY can actually do, what needs approval, what happens on failure and how to pause.
- Explicit outstanding product/legal/security approvals and external dependencies. Do not enable unapproved autonomy. End each work package with a reviewable commit/PR and acceptance test evidence.

### Initial instruction for Cursor Agent

Start with WP-00 only. Inspect the repository and create the implementation map, identifying existing IVY foundations versus missing capabilities. Run the baseline checks. Present a phased implementation plan referencing actual paths and services, and surface unresolved safety/permission questions. Then implement WP-01 and the tenant-to-maintenance vertical slice in a test environment under feature flags, with the relevant acceptance tests. Do not attempt all phases in one uncontrolled edit; preserve existing functionality. Continue phase by phase after each review gate. This is a build specification, not authorisation to activate production automation.

