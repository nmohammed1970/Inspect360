/**
 * Block Management V2 orchestration tables (Stages 1B–3).
 * Owning engines stay elsewhere — these tables store links/IDs only where possible.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const blockLocations = pgTable(
  "block_locations",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    parentId: varchar("parent_id"),
    name: varchar("name").notNull(),
    locationType: varchar("location_type").notNull().default("common"), // floor|common|plant|external|other
    sortOrder: integer("sort_order").notNull().default(0),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("idx_block_locations_block").on(t.blockId),
    index("idx_block_locations_org").on(t.organizationId),
  ],
);

export const blockStakeholderRoles = pgTable(
  "block_stakeholder_roles",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    propertyId: varchar("property_id"),
    contactId: varchar("contact_id"),
    userId: varchar("user_id"),
    role: varchar("role").notNull(), // leaseholder|occupier|director|freeholder|agent|other
    effectiveFrom: timestamp("effective_from").notNull().defaultNow(),
    effectiveTo: timestamp("effective_to"),
    verificationStatus: varchar("verification_status").notNull().default("unverified"),
    portalScope: varchar("portal_scope").default("none"), // none|unit|block|director
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("idx_bm_stakeholder_block").on(t.blockId),
    index("idx_bm_stakeholder_org").on(t.organizationId),
  ],
);

export const mobilisationTemplates = pgTable("mobilisation_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id"), // null = system default
  name: varchar("name").notNull(),
  version: integer("version").notNull().default(1),
  workstreamsJson: jsonb("workstreams_json")
    .$type<Array<{ key: string; title: string; items: Array<{ title: string; severity: string; required: boolean }> }>>()
    .notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const mobilisationPlans = pgTable(
  "mobilisation_plans",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    templateId: varchar("template_id"),
    templateVersion: integer("template_version"),
    managerUserId: varchar("manager_user_id"),
    status: varchar("status").notNull().default("draft"),
    targetDate: timestamp("target_date"),
    instructionDate: timestamp("instruction_date"),
    occupancyStage: varchar("occupancy_stage"),
    contractScope: text("contract_scope"),
    exceptionJson: jsonb("exception_json").$type<{
      approverUserId?: string;
      basis?: string;
      mitigation?: string;
      ownerUserId?: string;
      expiry?: string;
    } | null>(),
    approvedAt: timestamp("approved_at"),
    approvedByUserId: varchar("approved_by_user_id"),
    operationalActivatedAt: timestamp("operational_activated_at"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_mobilisation_plans_block").on(t.blockId)],
);

export const mobilisationItems = pgTable(
  "mobilisation_items",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    planId: varchar("plan_id").notNull(),
    workstreamKey: varchar("workstream_key").notNull(),
    title: varchar("title").notNull(),
    responsibleUserId: varchar("responsible_user_id"),
    dueAt: timestamp("due_at"),
    severity: varchar("severity").notNull().default("normal"), // critical|high|normal
    required: boolean("required").notNull().default(true),
    status: varchar("status").notNull().default("missing"), // missing|in_progress|review_required|complete|not_applicable
    dependencyItemId: varchar("dependency_item_id"),
    complianceDocumentId: varchar("compliance_document_id"),
    inspectionId: varchar("inspection_id"),
    maintenanceRequestId: varchar("maintenance_request_id"),
    hubCaseId: varchar("hub_case_id"),
    buildingDocumentId: varchar("building_document_id"),
    comments: text("comments"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_mobilisation_items_plan").on(t.planId)],
);

export const buildingDocuments = pgTable(
  "building_documents",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    propertyId: varchar("property_id"),
    assetId: varchar("asset_id"),
    locationId: varchar("location_id"),
    title: varchar("title").notNull(),
    category: varchar("category").notNull().default("general"),
    classification: varchar("classification").notNull().default("internal"), // public|internal|restricted|golden_thread
    status: varchar("status").notNull().default("draft"), // draft|review|approved|rejected|superseded
    ownerUserId: varchar("owner_user_id"),
    currentVersionId: varchar("current_version_id"),
    complianceDocumentId: varchar("compliance_document_id"),
    goldenThreadApplicable: boolean("golden_thread_applicable").notNull().default(false),
    reviewDueAt: timestamp("review_due_at"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_building_documents_block").on(t.blockId)],
);

export const buildingDocumentVersions = pgTable(
  "building_document_versions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    documentId: varchar("document_id").notNull(),
    versionNumber: integer("version_number").notNull(),
    fileUrl: text("file_url").notNull(),
    checksum: varchar("checksum"),
    changeReason: text("change_reason"),
    uploadedByUserId: varchar("uploaded_by_user_id"),
    approvedByUserId: varchar("approved_by_user_id"),
    approvedAt: timestamp("approved_at"),
    effectiveAt: timestamp("effective_at"),
    previousVersionId: varchar("previous_version_id"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_building_doc_version").on(t.documentId, t.versionNumber),
    index("idx_building_doc_versions_doc").on(t.documentId),
  ],
);

export const ppmPlans = pgTable(
  "ppm_plans",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    assetId: varchar("asset_id"),
    locationId: varchar("location_id"),
    title: varchar("title").notNull(),
    taskTemplate: text("task_template"),
    recurrenceCron: varchar("recurrence_cron"), // simplified: daily|weekly|monthly|quarterly|yearly
    recurrence: varchar("recurrence").notNull().default("monthly"),
    startAt: timestamp("start_at").notNull(),
    ownerUserId: varchar("owner_user_id"),
    leadTimeDays: integer("lead_time_days").notNull().default(7),
    dueToleranceDays: integer("due_tolerance_days").notNull().default(3),
    contractorContactId: varchar("contractor_contact_id"),
    evidenceChecklistJson: jsonb("evidence_checklist_json").$type<string[]>().default([]),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_ppm_plans_block").on(t.blockId)],
);

export const ppmOccurrences = pgTable(
  "ppm_occurrences",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    planId: varchar("plan_id").notNull(),
    scheduledWindowStart: timestamp("scheduled_window_start").notNull(),
    scheduledWindowEnd: timestamp("scheduled_window_end"),
    status: varchar("status").notNull().default("pending"), // pending|emitted|cancelled|skipped
    maintenanceRequestId: varchar("maintenance_request_id"),
    emittedAt: timestamp("emitted_at"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_ppm_occurrence").on(t.planId, t.scheduledWindowStart),
    index("idx_ppm_occurrences_plan").on(t.planId),
  ],
);

export const bmProjects = pgTable(
  "bm_projects",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    title: varchar("title").notNull(),
    scope: text("scope"),
    sponsorUserId: varchar("sponsor_user_id"),
    estimatedCost: numeric("estimated_cost", { precision: 14, scale: 2 }),
    currency: varchar("currency").notNull().default("GBP"),
    stage: varchar("stage").notNull().default("draft"),
    procurementStrategy: varchar("procurement_strategy"),
    fundingBasis: text("funding_basis"),
    consultationRequired: boolean("consultation_required").notNull().default(true),
    legalApprovalUserId: varchar("legal_approval_user_id"),
    legalApprovedAt: timestamp("legal_approved_at"),
    financeApprovalUserId: varchar("finance_approval_user_id"),
    financeApprovedAt: timestamp("finance_approved_at"),
    awardBlockedReason: text("award_blocked_reason"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_bm_projects_block").on(t.blockId)],
);

export const bmConsultationRecords = pgTable("bm_consultation_records", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  projectId: varchar("project_id").notNull(),
  applicabilityDecision: varchar("applicability_decision").notNull().default("pending"),
  reviewerUserId: varchar("reviewer_user_id"),
  route: varchar("route"),
  legalBasis: text("legal_basis"),
  noticeVersion: integer("notice_version").default(1),
  hubCaseId: varchar("hub_case_id"),
  deadlineAt: timestamp("deadline_at"),
  observationsJson: jsonb("observations_json").$type<Array<Record<string, unknown>>>().default([]),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const bmTenders = pgTable("bm_tenders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  projectId: varchar("project_id").notNull(),
  supplierContactId: varchar("supplier_contact_id"),
  supplierName: varchar("supplier_name"),
  bidAmount: numeric("bid_amount", { precision: 14, scale: 2 }),
  exclusions: text("exclusions"),
  recommendation: boolean("recommendation").notNull().default(false),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const bmProjectMilestones = pgTable("bm_project_milestones", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  projectId: varchar("project_id").notNull(),
  title: varchar("title").notNull(),
  dueAt: timestamp("due_at"),
  status: varchar("status").notNull().default("open"),
  maintenanceRequestId: varchar("maintenance_request_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const leaseRegisters = pgTable(
  "lease_registers",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    propertyId: varchar("property_id"),
    buildingDocumentId: varchar("building_document_id"),
    partiesJson: jsonb("parties_json").$type<Array<{ name: string; role?: string }>>().default([]),
    startAt: timestamp("start_at"),
    termMonths: integer("term_months"),
    demiseSummary: text("demise_summary"),
    verifiedClausesJson: jsonb("verified_clauses_json")
      .$type<Array<{ clause: string; verified: boolean; source?: string }>>()
      .default([]),
    status: varchar("status").notNull().default("active"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_lease_registers_block").on(t.blockId)],
);

export const legalCases = pgTable(
  "legal_cases",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    propertyId: varchar("property_id"),
    leaseRegisterId: varchar("lease_register_id"),
    caseType: varchar("case_type").notNull(),
    status: varchar("status").notNull().default("new"),
    requesterContactId: varchar("requester_contact_id"),
    ownerUserId: varchar("owner_user_id"),
    dueAt: timestamp("due_at"),
    decision: text("decision"),
    hubCaseId: varchar("hub_case_id"),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_legal_cases_block").on(t.blockId)],
);

export const insurancePolicies = pgTable(
  "insurance_policies",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    policyRef: varchar("policy_ref").notNull(),
    insurer: varchar("insurer"),
    brokerContactId: varchar("broker_contact_id"),
    coverScope: text("cover_scope"),
    startAt: timestamp("start_at"),
    endAt: timestamp("end_at"),
    excess: numeric("excess", { precision: 12, scale: 2 }),
    exclusions: text("exclusions"),
    buildingDocumentId: varchar("building_document_id"),
    status: varchar("status").notNull().default("active"),
    renewalOwnerUserId: varchar("renewal_owner_user_id"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_insurance_policies_block").on(t.blockId)],
);

export const insuranceIncidents = pgTable("insurance_incidents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  blockId: varchar("block_id").notNull(),
  propertyId: varchar("property_id"),
  policyId: varchar("policy_id"),
  occurredAt: timestamp("occurred_at").notNull(),
  incidentType: varchar("incident_type").notNull(),
  severity: varchar("severity").notNull().default("medium"),
  reporterUserId: varchar("reporter_user_id"),
  restricted: boolean("restricted").notNull().default(true),
  summary: text("summary"),
  maintenanceRequestId: varchar("maintenance_request_id"),
  hubCaseId: varchar("hub_case_id"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insuranceClaims = pgTable("insurance_claims", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  blockId: varchar("block_id").notNull(),
  incidentId: varchar("incident_id"),
  policyId: varchar("policy_id"),
  claimReference: varchar("claim_reference"),
  status: varchar("status").notNull().default("open"),
  settlementRef: varchar("settlement_ref"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const riskRegisterItems = pgTable(
  "risk_register_items",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    hazard: varchar("hazard").notNull(),
    scope: text("scope"),
    likelihood: integer("likelihood").notNull().default(1),
    impact: integer("impact").notNull().default(1),
    ownerUserId: varchar("owner_user_id"),
    reviewDueAt: timestamp("review_due_at"),
    mitigation: text("mitigation"),
    residualRisk: varchar("residual_risk"),
    complianceDocumentId: varchar("compliance_document_id"),
    maintenanceRequestId: varchar("maintenance_request_id"),
    assessmentVersion: integer("assessment_version").notNull().default(1),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_risk_register_block").on(t.blockId)],
);

export const clientPacks = pgTable(
  "client_packs",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id"),
    title: varchar("title").notNull(),
    audience: varchar("audience").notNull().default("directors"), // directors|leaseholders|investor|dutyholder
    periodStart: timestamp("period_start"),
    periodEnd: timestamp("period_end"),
    status: varchar("status").notNull().default("draft"), // draft|review|approved|published|superseded
    templateKey: varchar("template_key").notNull().default("monthly_board"),
    ownerUserId: varchar("owner_user_id"),
    snapshotJson: jsonb("snapshot_json").$type<Record<string, unknown>>(),
    pdfUrl: text("pdf_url"),
    approvedByUserId: varchar("approved_by_user_id"),
    approvedAt: timestamp("approved_at"),
    publishedAt: timestamp("published_at"),
    publishedToPortal: boolean("published_to_portal").notNull().default(false),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_client_packs_org").on(t.organizationId)],
);

export const scImportBatches = pgTable("sc_import_batches", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  blockId: varchar("block_id"),
  sourceSystem: varchar("source_system").notNull().default("manual_csv"),
  sourceBatchId: varchar("source_batch_id"),
  status: varchar("status").notNull().default("staged"), // staged|quarantined|committed|rejected
  asOf: timestamp("as_of"),
  totalsJson: jsonb("totals_json").$type<Record<string, unknown>>(),
  errorJson: jsonb("error_json").$type<Record<string, unknown> | null>(),
  committedAt: timestamp("committed_at"),
  committedByUserId: varchar("committed_by_user_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const scBudgetLines = pgTable(
  "sc_budget_lines",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    batchId: varchar("batch_id"),
    periodLabel: varchar("period_label").notNull(),
    category: varchar("category").notNull(),
    scheduleCode: varchar("schedule_code"),
    budgetAmount: numeric("budget_amount", { precision: 14, scale: 2 }).notNull(),
    actualAmount: numeric("actual_amount", { precision: 14, scale: 2 }),
    committedAmount: numeric("committed_amount", { precision: 14, scale: 2 }),
    currency: varchar("currency").notNull().default("GBP"),
    approvalStatus: varchar("approval_status").notNull().default("draft"),
    sourceId: varchar("source_id"),
    sourceVersion: varchar("source_version"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_sc_budget_source").on(t.organizationId, t.sourceId, t.sourceVersion),
    index("idx_sc_budget_block").on(t.blockId),
  ],
);

export const scBalances = pgTable(
  "sc_balances",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    batchId: varchar("batch_id"),
    accountRef: varchar("account_ref").notNull(),
    balanceType: varchar("balance_type").notNull().default("arrears"), // arrears|reserve|operating
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    asOf: timestamp("as_of").notNull(),
    reconciled: boolean("reconciled").notNull().default(false),
    sourceId: varchar("source_id"),
    sourceVersion: varchar("source_version"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_sc_balance_source").on(t.organizationId, t.sourceId, t.sourceVersion),
    index("idx_sc_balances_block").on(t.blockId),
  ],
);

export const scCommitments = pgTable("sc_commitments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  blockId: varchar("block_id").notNull(),
  amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
  category: varchar("category"),
  projectId: varchar("project_id"),
  maintenanceRequestId: varchar("maintenance_request_id"),
  workOrderId: varchar("work_order_id"),
  status: varchar("status").notNull().default("open"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertBlockLocationSchema = createInsertSchema(blockLocations).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  organizationId: true,
});
export const insertStakeholderRoleSchema = createInsertSchema(blockStakeholderRoles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  organizationId: true,
});
export const insertMobilisationPlanSchema = z.object({
  blockId: z.string().min(1),
  templateId: z.string().optional().nullable(),
  managerUserId: z.string().optional().nullable(),
  targetDate: z.coerce.date().optional().nullable(),
  instructionDate: z.coerce.date().optional().nullable(),
  occupancyStage: z.string().optional().nullable(),
  contractScope: z.string().optional().nullable(),
});
export const insertPpmPlanSchema = z.object({
  blockId: z.string().min(1),
  assetId: z.string().optional().nullable(),
  locationId: z.string().optional().nullable(),
  title: z.string().min(1),
  taskTemplate: z.string().optional().nullable(),
  recurrence: z.enum(["daily", "weekly", "monthly", "quarterly", "yearly"]).default("monthly"),
  startAt: z.coerce.date(),
  ownerUserId: z.string().optional().nullable(),
  leadTimeDays: z.number().int().min(0).max(365).optional(),
  dueToleranceDays: z.number().int().min(0).max(90).optional(),
  contractorContactId: z.string().optional().nullable(),
  evidenceChecklistJson: z.array(z.string()).optional(),
});
export const insertBmProjectSchema = z.object({
  blockId: z.string().min(1),
  title: z.string().min(1),
  scope: z.string().optional().nullable(),
  sponsorUserId: z.string().optional().nullable(),
  estimatedCost: z.string().optional().nullable(),
  consultationRequired: z.boolean().optional(),
  procurementStrategy: z.string().optional().nullable(),
  fundingBasis: z.string().optional().nullable(),
});
export const insertLegalCaseSchema = z.object({
  blockId: z.string().min(1),
  propertyId: z.string().optional().nullable(),
  leaseRegisterId: z.string().optional().nullable(),
  caseType: z.string().min(1),
  requesterContactId: z.string().optional().nullable(),
  ownerUserId: z.string().optional().nullable(),
  dueAt: z.coerce.date().optional().nullable(),
  notes: z.string().optional().nullable(),
});
export const insertInsurancePolicySchema = z.object({
  blockId: z.string().min(1),
  policyRef: z.string().min(1),
  insurer: z.string().optional().nullable(),
  brokerContactId: z.string().optional().nullable(),
  coverScope: z.string().optional().nullable(),
  startAt: z.coerce.date().optional().nullable(),
  endAt: z.coerce.date().optional().nullable(),
  excess: z.string().optional().nullable(),
  exclusions: z.string().optional().nullable(),
  renewalOwnerUserId: z.string().optional().nullable(),
});
export const insertRiskItemSchema = z.object({
  blockId: z.string().min(1),
  hazard: z.string().min(1),
  scope: z.string().optional().nullable(),
  likelihood: z.number().int().min(1).max(5).optional(),
  impact: z.number().int().min(1).max(5).optional(),
  ownerUserId: z.string().optional().nullable(),
  reviewDueAt: z.coerce.date().optional().nullable(),
  mitigation: z.string().optional().nullable(),
});
export const insertBuildingDocumentSchema = z.object({
  blockId: z.string().min(1),
  title: z.string().min(1),
  category: z.string().optional(),
  classification: z.string().optional(),
  propertyId: z.string().optional().nullable(),
  assetId: z.string().optional().nullable(),
  locationId: z.string().optional().nullable(),
  fileUrl: z.string().min(1),
  complianceDocumentId: z.string().optional().nullable(),
  goldenThreadApplicable: z.boolean().optional(),
});
export const insertClientPackSchema = z.object({
  blockId: z.string().optional().nullable(),
  title: z.string().min(1),
  audience: z.string().optional(),
  periodStart: z.coerce.date().optional().nullable(),
  periodEnd: z.coerce.date().optional().nullable(),
  templateKey: z.string().optional(),
});
export const insertScBudgetLineSchema = z.object({
  blockId: z.string().min(1),
  periodLabel: z.string().min(1),
  category: z.string().min(1),
  scheduleCode: z.string().optional().nullable(),
  budgetAmount: z.string().min(1),
  actualAmount: z.string().optional().nullable(),
  committedAmount: z.string().optional().nullable(),
  sourceId: z.string().min(1),
  sourceVersion: z.string().min(1),
  asOf: z.coerce.date().optional().nullable(),
});

export type BlockLocation = typeof blockLocations.$inferSelect;
export type MobilisationPlan = typeof mobilisationPlans.$inferSelect;
export type PpmPlan = typeof ppmPlans.$inferSelect;
export type BmProject = typeof bmProjects.$inferSelect;
export type ClientPack = typeof clientPacks.$inferSelect;
