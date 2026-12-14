import { sql } from "drizzle-orm";
import {
  pgTable,
  varchar,
  text,
  boolean,
  integer,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { organizations, users } from "./schema";

/** Versioned IVY policy / autonomy settings per organisation (and optional portfolio/workflow scope). */
export const ivyPolicies = pgTable(
  "ivy_policies",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id")
      .notNull()
      .references(() => organizations.id),
    portfolioId: varchar("portfolio_id"),
    workflowType: varchar("workflow_type", { length: 64 }),
    version: integer("version").notNull().default(1),
    // observer | assistant | employee | autopilot
    autonomyLevel: varchar("autonomy_level", { length: 32 }).notNull().default("employee"),
    pauseAutomation: boolean("pause_automation").notNull().default(false),
    briefingHour: integer("briefing_hour").notNull().default(8),
    briefingMinute: integer("briefing_minute").notNull().default(30),
    briefingTimezone: varchar("briefing_timezone", { length: 64 }).notNull().default("Europe/London"),
    maxSpendMinor: integer("max_spend_minor").notNull().default(0),
    hourlyCostMinor: integer("hourly_cost_minor"),
    permittedActionsJson: jsonb("permitted_actions_json").$type<string[]>().notNull().default([]),
    rulesJson: jsonb("rules_json").$type<Record<string, unknown>>().notNull().default({}),
    effectiveAt: timestamp("effective_at").notNull().defaultNow(),
    createdByUserId: varchar("created_by_user_id").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    index("idx_ivy_policies_org").on(t.organizationId),
    index("idx_ivy_policies_org_version").on(t.organizationId, t.version),
  ],
);

/** Cross-module operational case — references existing module IDs, does not clone master data. */
export const operationalCases = pgTable(
  "operational_cases",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id")
      .notNull()
      .references(() => organizations.id),
    portfolioId: varchar("portfolio_id"),
    propertyId: varchar("property_id"),
    blockId: varchar("block_id"),
    unitId: varchar("unit_id"),
    tenantAssignmentId: varchar("tenant_assignment_id"),
    // maintenance | inspection | compliance | rent_arrears | complaint | checkout | communications | other
    caseType: varchar("case_type", { length: 64 }).notNull(),
    // low | medium | high | urgent | safety
    severity: varchar("severity", { length: 32 }).notNull().default("medium"),
    // open | in_progress | waiting | blocked | closed | cancelled | reopened
    state: varchar("state", { length: 32 }).notNull().default("open"),
    title: varchar("title", { length: 512 }).notNull(),
    summary: text("summary"),
    ownerUserId: varchar("owner_user_id").references(() => users.id),
    workflowVersion: integer("workflow_version").notNull().default(1),
    sourceRefsJson: jsonb("source_refs_json")
      .$type<Array<{ type: string; id: string; label?: string }>>()
      .notNull()
      .default([]),
    linkedMaintenanceId: varchar("linked_maintenance_id"),
    linkedWorkOrderId: varchar("linked_work_order_id"),
    linkedInspectionId: varchar("linked_inspection_id"),
    linkedComplianceId: varchar("linked_compliance_id"),
    linkedCommunicationCaseId: varchar("linked_communication_case_id"),
    dueAt: timestamp("due_at"),
    openedAt: timestamp("opened_at").notNull().defaultNow(),
    lastEventAt: timestamp("last_event_at").defaultNow(),
    closedAt: timestamp("closed_at"),
    closureReason: text("closure_reason"),
    recordVersion: integer("record_version").notNull().default(1),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("idx_operational_cases_org").on(t.organizationId),
    index("idx_operational_cases_org_state").on(t.organizationId, t.state),
    index("idx_operational_cases_property").on(t.propertyId),
  ],
);

export const ivyWorkflowDefinitions = pgTable(
  "ivy_workflow_definitions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").references(() => organizations.id),
    workflowType: varchar("workflow_type", { length: 64 }).notNull(),
    version: integer("version").notNull().default(1),
    label: varchar("label", { length: 255 }).notNull(),
    stagesJson: jsonb("stages_json")
      .$type<
        Array<{
          key: string;
          label: string;
          optional?: boolean;
          parallelGroup?: string;
          /** Hours from stage start before SLA breach */
          slaHours?: number;
          /** When this stage reaches a status, jump to stage key */
          onStatus?: Record<string, string>;
        }>
      >()
      .notNull()
      .default([]),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_ivy_workflow_type_version").on(t.workflowType, t.version, t.organizationId),
  ],
);

export const ivyStageInstances = pgTable(
  "ivy_stage_instances",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id")
      .notNull()
      .references(() => organizations.id),
    caseId: varchar("case_id")
      .notNull()
      .references(() => operationalCases.id),
    workflowDefinitionId: varchar("workflow_definition_id").references(() => ivyWorkflowDefinitions.id),
    stageKey: varchar("stage_key", { length: 64 }).notNull(),
    stageLabel: varchar("stage_label", { length: 255 }).notNull(),
    // pending | current | completed | blocked | failed | skipped | reopened
    status: varchar("status", { length: 32 }).notNull().default("pending"),
    ownerUserId: varchar("owner_user_id").references(() => users.id),
    ownerLabel: varchar("owner_label", { length: 128 }),
    waitingOn: varchar("waiting_on", { length: 255 }),
    linkedRecordType: varchar("linked_record_type", { length: 64 }),
    linkedRecordId: varchar("linked_record_id"),
    linkedHref: varchar("linked_href", { length: 512 }),
    dependencyIdsJson: jsonb("dependency_ids_json").$type<string[]>().notNull().default([]),
    attemptCount: integer("attempt_count").notNull().default(0),
    startedAt: timestamp("started_at"),
    dueAt: timestamp("due_at"),
    completedAt: timestamp("completed_at"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("idx_ivy_stages_case").on(t.caseId),
    index("idx_ivy_stages_org").on(t.organizationId),
  ],
);

export const ivyEvents = pgTable(
  "ivy_events",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id")
      .notNull()
      .references(() => organizations.id),
    eventType: varchar("event_type", { length: 128 }).notNull(),
    source: varchar("source", { length: 64 }).notNull(),
    sourceRecordId: varchar("source_record_id"),
    caseId: varchar("case_id").references(() => operationalCases.id),
    actorType: varchar("actor_type", { length: 32 }),
    actorId: varchar("actor_id"),
    correlationId: varchar("correlation_id", { length: 128 }),
    causationId: varchar("causation_id", { length: 128 }),
    idempotencyKey: varchar("idempotency_key", { length: 255 }).notNull(),
    schemaVersion: integer("schema_version").notNull().default(1),
    payloadJson: jsonb("payload_json").$type<Record<string, unknown>>().notNull().default({}),
    occurredAt: timestamp("occurred_at").notNull().defaultNow(),
    receivedAt: timestamp("received_at").notNull().defaultNow(),
    /** Outbox delivery: pending | processed | failed | dead_letter */
    outboxStatus: varchar("outbox_status", { length: 32 }).notNull().default("pending"),
    outboxAttempts: integer("outbox_attempts").notNull().default(0),
    outboxNextAttemptAt: timestamp("outbox_next_attempt_at"),
    outboxProcessedAt: timestamp("outbox_processed_at"),
    outboxLastError: text("outbox_last_error"),
  },
  (t) => [
    uniqueIndex("uq_ivy_events_idempotency").on(t.organizationId, t.idempotencyKey),
    index("idx_ivy_events_org").on(t.organizationId),
    index("idx_ivy_events_case").on(t.caseId),
    index("idx_ivy_events_outbox").on(t.outboxStatus, t.outboxNextAttemptAt),
  ],
);

export const ivyActionProposals = pgTable(
  "ivy_action_proposals",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id")
      .notNull()
      .references(() => organizations.id),
    caseId: varchar("case_id").references(() => operationalCases.id),
    actionType: varchar("action_type", { length: 128 }).notNull(),
    title: varchar("title", { length: 512 }).notNull(),
    rationale: text("rationale"),
    paramsJson: jsonb("params_json").$type<Record<string, unknown>>().notNull().default({}),
    sourceRefsJson: jsonb("source_refs_json")
      .$type<Array<{ type: string; id: string; label?: string; href?: string }>>()
      .notNull()
      .default([]),
    affectedRecordsJson: jsonb("affected_records_json")
      .$type<Array<{ type: string; id: string; label: string; href?: string }>>()
      .notNull()
      .default([]),
    policyVersionId: varchar("policy_version_id").references(() => ivyPolicies.id),
    riskFlagsJson: jsonb("risk_flags_json").$type<string[]>().notNull().default([]),
    requiresApproval: boolean("requires_approval").notNull().default(true),
    estimatedCostMinor: integer("estimated_cost_minor"),
    // draft | pending | approved | rejected | expired | cancelled | executed
    status: varchar("status", { length: 32 }).notNull().default("pending"),
    recordVersion: integer("record_version").notNull().default(1),
    idempotencyKey: varchar("idempotency_key", { length: 255 }).notNull(),
    expiresAt: timestamp("expires_at"),
    createdByUserId: varchar("created_by_user_id").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_ivy_proposals_idempotency").on(t.organizationId, t.idempotencyKey),
    index("idx_ivy_proposals_org_status").on(t.organizationId, t.status),
  ],
);

export const ivyExecutions = pgTable(
  "ivy_executions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id")
      .notNull()
      .references(() => organizations.id),
    proposalId: varchar("proposal_id")
      .notNull()
      .references(() => ivyActionProposals.id),
    idempotencyKey: varchar("idempotency_key", { length: 255 }).notNull(),
    // queued | running | waiting_approval | blocked | failed | completed | cancelled
    status: varchar("status", { length: 32 }).notNull().default("queued"),
    attempt: integer("attempt").notNull().default(0),
    providerRef: varchar("provider_ref", { length: 255 }),
    resultJson: jsonb("result_json").$type<Record<string, unknown>>(),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at"),
    completedAt: timestamp("completed_at"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_ivy_executions_idempotency").on(t.organizationId, t.idempotencyKey),
    index("idx_ivy_executions_proposal").on(t.proposalId),
  ],
);

export const ivyDecisions = pgTable(
  "ivy_decisions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id")
      .notNull()
      .references(() => organizations.id),
    caseId: varchar("case_id").references(() => operationalCases.id),
    proposalId: varchar("proposal_id").references(() => ivyActionProposals.id),
    title: varchar("title", { length: 512 }).notNull(),
    // quote | spend | landlord_consent | payment_arrangement | disputed_evidence | high_risk_closure | policy_conflict | manual_review
    decisionType: varchar("decision_type", { length: 64 }).notNull().default("manual_review"),
    // pending | approved | rejected | info_requested | referred | expired
    status: varchar("status", { length: 32 }).notNull().default("pending"),
    severity: varchar("severity", { length: 32 }).notNull().default("medium"),
    rationale: text("rationale"),
    evidenceJson: jsonb("evidence_json")
      .$type<Array<{ type: string; id: string; label?: string; href?: string }>>()
      .notNull()
      .default([]),
    amountMinor: integer("amount_minor"),
    policyVersionId: varchar("policy_version_id").references(() => ivyPolicies.id),
    recordVersion: integer("record_version").notNull().default(1),
    dueAt: timestamp("due_at"),
    approverUserId: varchar("approver_user_id").references(() => users.id),
    decidedByUserId: varchar("decided_by_user_id").references(() => users.id),
    decisionReason: text("decision_reason"),
    decidedAt: timestamp("decided_at"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("idx_ivy_decisions_org_status").on(t.organizationId, t.status),
    index("idx_ivy_decisions_due").on(t.dueAt),
  ],
);

export const ivyConversations = pgTable(
  "ivy_conversations",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id")
      .notNull()
      .references(() => organizations.id),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id),
    // ask | instruct | monitor | act
    mode: varchar("mode", { length: 32 }).notNull().default("ask"),
    title: varchar("title", { length: 255 }),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_ivy_conversations_user").on(t.organizationId, t.userId)],
);

export const ivyMessages = pgTable(
  "ivy_messages",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    conversationId: varchar("conversation_id")
      .notNull()
      .references(() => ivyConversations.id),
    organizationId: varchar("organization_id")
      .notNull()
      .references(() => organizations.id),
    role: varchar("role", { length: 32 }).notNull(),
    content: text("content").notNull(),
    sourcesJson: jsonb("sources_json")
      .$type<Array<{ type: string; id: string; label: string; href?: string; updatedAt?: string }>>()
      .notNull()
      .default([]),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().default({}),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [index("idx_ivy_messages_conversation").on(t.conversationId)],
);

export const ivyBriefings = pgTable(
  "ivy_briefings",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id")
      .notNull()
      .references(() => organizations.id),
    scopeJson: jsonb("scope_json").$type<Record<string, unknown>>().notNull().default({}),
    generatedAt: timestamp("generated_at").notNull().defaultNow(),
    timezone: varchar("timezone", { length: 64 }).notNull().default("Europe/London"),
    summaryText: text("summary_text"),
    metricsJson: jsonb("metrics_json").$type<Record<string, unknown>>().notNull().default({}),
    prioritiesJson: jsonb("priorities_json")
      .$type<Array<{ type: string; label: string; href?: string; severity?: string }>>()
      .notNull()
      .default([]),
    sourceRefsJson: jsonb("source_refs_json")
      .$type<Array<{ type: string; id: string; label?: string }>>()
      .notNull()
      .default([]),
    deterministicOnly: boolean("deterministic_only").notNull().default(false),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [index("idx_ivy_briefings_org").on(t.organizationId, t.generatedAt)],
);

export const ivyMetricSnapshots = pgTable(
  "ivy_metric_snapshots",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id")
      .notNull()
      .references(() => organizations.id),
    periodStart: timestamp("period_start").notNull(),
    periodEnd: timestamp("period_end").notNull(),
    timezone: varchar("timezone", { length: 64 }).notNull().default("Europe/London"),
    metricKey: varchar("metric_key", { length: 128 }).notNull(),
    metricDefVersion: integer("metric_def_version").notNull().default(1),
    numerator: integer("numerator").notNull().default(0),
    denominator: integer("denominator").notNull().default(0),
    valueNumeric: integer("value_numeric"),
    exclusionsJson: jsonb("exclusions_json").$type<string[]>().notNull().default([]),
    definition: text("definition"),
    generatedAt: timestamp("generated_at").notNull().defaultNow(),
  },
  (t) => [index("idx_ivy_metrics_org_period").on(t.organizationId, t.periodStart, t.metricKey)],
);

export const ivyJobs = pgTable(
  "ivy_jobs",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id")
      .notNull()
      .references(() => organizations.id),
    // ask | instruct | monitor | act | briefing | triage | report
    jobType: varchar("job_type", { length: 64 }).notNull(),
    title: varchar("title", { length: 512 }).notNull(),
    // queued | running | waiting_approval | blocked | failed | completed | cancelled
    status: varchar("status", { length: 32 }).notNull().default("queued"),
    caseId: varchar("case_id").references(() => operationalCases.id),
    proposalId: varchar("proposal_id").references(() => ivyActionProposals.id),
    payloadJson: jsonb("payload_json").$type<Record<string, unknown>>().notNull().default({}),
    resultJson: jsonb("result_json").$type<Record<string, unknown>>(),
    errorMessage: text("error_message"),
    attemptCount: integer("attempt_count").notNull().default(0),
    nextRunAt: timestamp("next_run_at"),
    startedAt: timestamp("started_at"),
    completedAt: timestamp("completed_at"),
    createdByUserId: varchar("created_by_user_id").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("idx_ivy_jobs_org_status").on(t.organizationId, t.status),
    index("idx_ivy_jobs_next_run").on(t.nextRunAt),
  ],
);

export const ivyAuditEvents = pgTable(
  "ivy_audit_events",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id")
      .notNull()
      .references(() => organizations.id),
    actorType: varchar("actor_type", { length: 32 }).notNull(),
    actorId: varchar("actor_id"),
    action: varchar("action", { length: 128 }).notNull(),
    entityType: varchar("entity_type", { length: 64 }),
    entityId: varchar("entity_id"),
    caseId: varchar("case_id"),
    policyVersionId: varchar("policy_version_id"),
    correlationId: varchar("correlation_id", { length: 128 }),
    beforeJson: jsonb("before_json").$type<Record<string, unknown>>(),
    afterJson: jsonb("after_json").$type<Record<string, unknown>>(),
    rationale: text("rationale"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    index("idx_ivy_audit_org").on(t.organizationId, t.createdAt),
    index("idx_ivy_audit_entity").on(t.entityType, t.entityId),
  ],
);

/**
 * Durable monitor alerts — keyed uniquely per org/record/kind/window.
 * Does not clone master data; references source records only.
 * States: open | acknowledged | snoozed | resolved | dismissed
 * Acknowledge ≠ complete — underlying issue must still close for resolve.
 */
export const ivyMonitorAlerts = pgTable(
  "ivy_monitor_alerts",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id")
      .notNull()
      .references(() => organizations.id),
    recordType: varchar("record_type", { length: 64 }).notNull(),
    recordId: varchar("record_id").notNull(),
    alertKind: varchar("alert_kind", { length: 64 }).notNull(),
    windowKey: varchar("window_key", { length: 32 }).notNull(),
    category: varchar("category", { length: 64 }).notNull(),
    severity: varchar("severity", { length: 32 }).notNull().default("medium"),
    title: varchar("title", { length: 512 }).notNull(),
    detail: text("detail"),
    href: varchar("href", { length: 512 }),
    dueAt: timestamp("due_at"),
    propertyId: varchar("property_id"),
    blockId: varchar("block_id"),
    assigneeUserId: varchar("assignee_user_id"),
    // open | acknowledged | snoozed | resolved | dismissed
    status: varchar("status", { length: 32 }).notNull().default("open"),
    snoozedUntil: timestamp("snoozed_until"),
    acknowledgedAt: timestamp("acknowledged_at"),
    acknowledgedByUserId: varchar("acknowledged_by_user_id").references(() => users.id),
    dismissedAt: timestamp("dismissed_at"),
    dismissedByUserId: varchar("dismissed_by_user_id").references(() => users.id),
    dismissReason: text("dismiss_reason"),
    resolvedAt: timestamp("resolved_at"),
    firstSeenAt: timestamp("first_seen_at").notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
    sourceRefsJson: jsonb("source_refs_json")
      .$type<Array<{ type: string; id: string; label?: string; href?: string; updatedAt?: string }>>()
      .notNull()
      .default([]),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_ivy_monitor_alerts_key").on(
      t.organizationId,
      t.recordType,
      t.recordId,
      t.alertKind,
      t.windowKey,
    ),
    index("idx_ivy_monitor_alerts_org_status").on(t.organizationId, t.status),
    index("idx_ivy_monitor_alerts_org_severity").on(t.organizationId, t.severity),
    index("idx_ivy_monitor_alerts_due").on(t.dueAt),
  ],
);

/** Optional audit trail for monitor scan runs. */
export const ivyMonitorRuns = pgTable(
  "ivy_monitor_runs",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id")
      .notNull()
      .references(() => organizations.id),
    startedAt: timestamp("started_at").notNull().defaultNow(),
    completedAt: timestamp("completed_at"),
    alertCount: integer("alert_count").notNull().default(0),
    openedCount: integer("opened_count").notNull().default(0),
    resolvedCount: integer("resolved_count").notNull().default(0),
    triggeredBy: varchar("triggered_by", { length: 64 }).notNull().default("system"),
    triggeredByUserId: varchar("triggered_by_user_id").references(() => users.id),
    summaryJson: jsonb("summary_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [index("idx_ivy_monitor_runs_org").on(t.organizationId, t.startedAt)],
);
