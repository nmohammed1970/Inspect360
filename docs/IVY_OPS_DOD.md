# IVY Ops Intelligence — Definition of Done (Part 14)

Checklist against the organisation-wide AI operations intelligence plan.

| Criterion | Status | Evidence |
|---|---|---|
| Grounded multi-module retrieval | Done | `contextLoader.ts` + `retrieval/domainLoaders.ts` (findings, quotes, delays, comms waits, role-gated finance, `updatedAt` on sources) |
| NL Q&A with sources | Done | `chatService.ts` + `askPlan.ts` (intent plans, ambiguity, gaps, timestamps) |
| Automatic deadline monitoring | Done | `ivy_monitor_alerts` schema + `monitorService.ts` + `tickIvyMonitor` (5m) |
| Briefing ranges/filters + change digest | Done | `briefingService.ts` ranges + `retrieval/changeDigest.ts` |
| Navigate to records | Done | Alert/briefing `href` fields; Watch Open links |
| Ack / snooze / dismiss (ack ≠ complete) | Done | `alertService.ts` + Watch UI + APIs |
| Permissioned recommendations | Done | `recommendationService.ts` → Decision Centre only |
| Historical summaries / reports | Done | `reportsService.ts` monitor + ops metrics; briefing export |
| Admin config | Done | Manage IVY monitor/notification rules in `rulesJson` |
| Notifications via existing infra | Done | `notificationBridge.ts` → `storage.createNotification` |
| AI outage does not stop monitoring | Done | Deterministic scan; worker does not call OpenAI |
| No cross-org leakage | Done | All queries filter `organizationId` |
| Existing modules intact | Done | Additive schema + best-effort event emits |
| Automated tests green | Done | `ivyOpsIntelligence.test.ts` (+ existing ivy tests) |

## Contabo migration

Run as `creativecloud` (never `inspect360` for DDL):

```bash
docker exec -it postgres psql -U creativecloud -d inspect360_dev -f /path/to/addIvyMonitorAlerts.sql
# production:
docker exec -it postgres psql -U creativecloud -d inspect360 -f /path/to/addIvyMonitorAlerts.sql
```

File: `server/migrations/addIvyMonitorAlerts.sql` (includes `GRANT` to `inspect360`).

Also confirm outbox columns from `addIvyOutboxColumns.sql` are present.

## Explicitly later (unchanged Wave D)

Live SMS/HeyTeam (G17), full DSAR/WCAG claim (G18), portfolio-level policy depth (G19), voice (G20), silent Autopilot.
