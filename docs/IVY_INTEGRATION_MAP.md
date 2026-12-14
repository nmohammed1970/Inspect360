# IVY integration map (baseline)

Source-of-truth modules IVY reads — never clone master data.

| Domain | Service / storage | IVY entry |
|--------|-------------------|-----------|
| Properties / blocks | `storage.getProperties*`, `getBlocks*` | `contextLoader`, Pulse, pageAsk |
| Tenants | `getTenantAssignmentsByOrganization` | `contextLoader` |
| Inspections | `getInspectionsByOrganization` + findings APIs | `contextLoader`, adapters |
| Compliance | `getComplianceDocuments` | monitor, Watch, briefing |
| Maintenance / WOs | maintenance + work order storage | monitor, pilot adapters |
| Finance | `propertyFinanceService.listOverdueRentPeriodsForOrganization` | contextLoader, Pulse (role-gated) |
| Communications | `communications/service.listCases` | contextLoader |
| Documents | compliance + `listBuildingDocuments` | contextLoader |
| Organisation | users, teams, `ivyPolicies` | Manage IVY, Ask |
| Tasks | `operationalCases`, `ivyDecisions`, `ivyJobs` | briefing, Watch, monitor |
| Events / outbox | `ivy_events` | change digests, worker |
| Notifications | `storage.createNotification` | alert bridge |
| Schedulers | `startIvyWorkers` | jobs, briefings, outbox, **monitor tick (5m)** |
| Durable alerts | `ivy_monitor_alerts` / `ivy_monitor_runs` | `monitorService`, Watch ack/snooze/dismiss |
| Quotes | `maintenance_quotes` | contextLoader, monitor approvals |
| Change digests | `ivy_events` since last briefing | `retrieval/changeDigest`, briefing metrics |

**Contabo:** apply [`server/migrations/addIvyOutboxColumns.sql`](../server/migrations/addIvyOutboxColumns.sql) and [`server/migrations/addIvyMonitorAlerts.sql`](../server/migrations/addIvyMonitorAlerts.sql) as `creativecloud`, then `GRANT` to `inspect360`.

**Product lock:** Employee-directed; no silent Autopilot; HeyTeam/SMS outbound stub until verified.
