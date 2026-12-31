# IVY production gates (Employee Act)

## Safe defaults
- `organizations.ivy_enabled` defaults **true**; owners can disable per organisation.
- Autonomy default for new policies: **Employee** (schema + Contabo SQL default `employee`; user-directed Act for low-risk allowlisted actions).
- **Product-copy lock (G03):** Feature-list wording that said “Assistant default” is **superseded**. Selectable levels are **Assistant → Employee → Autopilot** (Observer removed); **new orgs / new policies = Employee**. Legacy `observer` normalizes to `assistant`. Pause forces `assistant`.
- Money / legal / safety / emergency always require Decision Centre (cannot be suppressed by autonomy).
- Expenditure (`estimatedCostMinor > 0`) always requires human approval.
- Act preview is **rejected** when `estimatedCostMinor > maxSpendMinor`.
- Emergency / safety keywords escalate deterministically (no LLM wait).
- No silent auto-send of tenant messages — `send_tenant_message` posts via Inspect360 communications and always requires Decision Centre approval.
- LLM proposes intent + params only; execution only through allowlisted adapters in `server/ivy/actions/`.
- Communications inbound triage is **Employee-directed (G04)**: suggestions only; **not** “zero-touch” silent auto-send / auto-close. Do not market Comms Hub as Autopilot-complete.
- Transactional **outbox** on `ivy_events` (`outbox_*` columns) — run `server/migrations/addIvyOutboxColumns.sql` on Contabo.

## Act path
1. Instruct / cue → preview (`paramsJson` validated with zod).
2. Confirm once.
3. Low-risk Employee + permitted → job `queued` → adapter write → audit.
4. High-risk → Decision Centre → approve → same worker path (hard revalidation: policy/expiry/`isActionPermitted`/recordVersion).
5. `pauseAutomation` or `ivyEnabled=false` blocks Act writes.
6. Failed jobs retry with bounded attempts, then `dead_letter` (owner DLQ list).

## Digital Employee shell (Charlie/HeyTeam UX parity)
Global FAB is the **IVY Digital Employee** (Inspect360 brand chrome; **IvyCharacter artwork/motion unchanged**).

| Capability | Gate |
|------------|------|
| Floating panel | Replaces modal Dialog; expand / minimize / tip bubble |
| Looking at | Path → label + cue `contextType` via `IvyPageContext` |
| Suggestion chips | Page-aware Ask chips |
| Tools menu | Ask prompts or Instruct preview/confirm; Message tenant drafts communications case replies |
| Entity cards | Ask `sources` rendered as deep-link cards |
| History | `GET /api/ivy/conversations` + messages |
| Voice | UI control present, **disabled** (“coming soon”) |
| Usage | `GET /api/ivy/usage/today` — asks counted from `ivy.ask` audit |
| Response format | Headings + bullets (`responseFormat.ts`); compact token budget on Ask |
| Channels honesty | `GET /api/ivy/channels/status` summary on Tools + Manage IVY |

## Feature surfaces (post W1–W8 + Digital Employee)
| Area | Gate |
|------|------|
| Dashboard | Briefing first; 5 queues; N/A resolution when no closures |
| Digital Employee FAB | Panel shell above; Tools → preview, never silent Act |
| Workspace Ask | Evidence snapshot / gaps; entity cards; Instruct cost preview |
| Decision Centre | Detail UX + reject/info reason; stale/expired cannot execute |
| LiveFlow | reopen/block/skip; embedded on domain pages; never chat-auto-complete |
| Comms | Inbox queues; triage pipeline; tenant AI disclosure |
| Pulse / Watch | Deadlines, rent unknown≠compliant; handover CSV/HTML; `/ivy/watch` |
| Reports | Board MD/HTML; labelled synthetic admin-time; capacity N/A without hourly cost |
| Manage IVY | Retention days in `rulesJson` (purge stub); spend limit; outbound channel honesty |
| Maintenance pilot | `run_maintenance_pilot` cue/Instruct; Decision when blocked/spend |

## Rollback
1. `POST /api/ivy/automation/pause` with `{ "paused": true }` (owner).
2. Or disable org flag: `POST /api/ivy/org/enable` with `{ "enabled": false }`.
3. Contabo SQL reverse is drop-new-tables only if needed; never drop domain tables.

## Remaining external blockers (documented, not fake-implemented)
- HeyTeam API: adapter interface deferred until verified contract.
- SMS providers: not wired for IVY Act outbound.
- Silent Autopilot / zero-touch send: out of scope.
- Claiming 50% effort reduction without pilot baselines: forbidden in ROI copy.
- Full UK GDPR DSAR product: retention knob + purge stub only.
- Full WCAG AA certification: not claimed; keep reduced-motion + text+icon status.
- Portfolio-level policy columns: deferred if unused.
- Voice input: UI placeholder only.

## Regression checklist
- [ ] Login / session
- [ ] Dashboard briefing + five queues + N/A resolution
- [ ] Properties overview + pulse cues + handover CSV/PDF
- [ ] Portfolio Watch `/ivy/watch`
- [ ] Inspections detail cues (assign / start / complete)
- [ ] Maintenance edit cues (assign / status / create WO / **pilot**)
- [ ] Work order detail cues
- [ ] Compliance list / flag renewals
- [ ] Communications case cues (no auto-send) + tenant disclosure banner
- [ ] Rent fetch-only; rent change stays Decision Centre
- [ ] **Digital Employee FAB** — Looking at updates by route; chips Ask; Tools → preview/confirm; history reload; expand/minimize; tip bubble
- [ ] FAB Ask shows entity cards + snapshot/gaps; offline Ask still structured markdown
- [ ] Workspace Ask parity (chips + cards) + Instruct “Do it”
- [ ] Decision Centre approve/reject with reason; stale proposal 409
- [ ] Manage IVY allowlist + retention + audit CSV + **outbound channels honesty**
- [ ] Cross-tenant denial on adapters
- [ ] Duplicate confirm / idempotency
- [ ] Paused org blocks Act jobs
- [ ] Failed job retry → DLQ
- [ ] Board report export
- [ ] Dashboard stats cache HIT within 30s (`X-Dashboard-Cache`)
- [ ] `GET /api/ivy/usage/today` returns asks count

## Tests
- `npm run test:ivy` — foundation + **UI page-context parity** + action registry/policy + security (injection + forged webhook) + **acceptance** (~17 scenarios incl. £485 vs £250, outbox keys).
- `npm run check:ivy` — scoped TypeScript check for IVY modules.
- Dashboard cache: `X-Dashboard-Cache: HIT|MISS`, `GET /api/ivy/dashboard-cache/stats`.
- Outbox: `GET /api/ivy/outbox/stats`; channel honesty: `GET /api/ivy/channels/status`.
- Usage: `GET /api/ivy/usage/today`.
