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

/** Location node types for building hierarchy (Screen 02). */
export const BLOCK_LOCATION_TYPES = [
  "floor",
  "common",
  "plant",
  "external",
  "unit",
  "other",
] as const;
export type BlockLocationType = (typeof BLOCK_LOCATION_TYPES)[number];

/** Suggested common-area inspection template names (match by name when binding). */
export const COMMON_AREA_TEMPLATE_HINTS = [
  "Entrance / lobby",
  "Stairs / corridors",
  "Fire doors",
  "Roof / grounds",
  "Plant room",
] as const;

export const blockLocations = pgTable(
  "block_locations",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    parentId: varchar("parent_id"),
    /** Optional link to a residential unit property when locationType=unit. */
    propertyId: varchar("property_id"),
    name: varchar("name").notNull(),
    locationType: varchar("location_type").notNull().default("common"), // floor|common|plant|external|unit|other
    sortOrder: integer("sort_order").notNull().default(0),
    /** Access restrictions / keyholding notes. */
    accessNotes: text("access_notes"),
    /** Demise / responsibility scope (e.g. landlord common parts). */
    responsibility: text("responsibility"),
    /** Preferred inspection template for this location (common-area binding). */
    inspectionTemplateId: varchar("inspection_template_id"),
    /** Service-charge / cost schedule code reference. */
    costScheduleCode: varchar("cost_schedule_code"),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("idx_block_locations_block").on(t.blockId),
    index("idx_block_locations_org").on(t.organizationId),
    index("idx_block_locations_parent").on(t.parentId),
  ],
);

/** Audit trail for BM orchestration mutations (location moves, etc.). */
export const bmAuditEvents = pgTable(
  "bm_audit_events",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id"),
    actorUserId: varchar("actor_user_id"),
    entityType: varchar("entity_type").notNull(),
    entityId: varchar("entity_id").notNull(),
    action: varchar("action").notNull(),
    summary: text("summary"),
    metadata: jsonb("metadata").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    index("idx_bm_audit_org").on(t.organizationId),
    index("idx_bm_audit_block").on(t.blockId),
    index("idx_bm_audit_entity").on(t.entityType, t.entityId),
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
    /** When true, overlapping exclusive roles (e.g. co-leaseholders) are allowed. */
    allowsCoOwnership: boolean("allows_co_ownership").notNull().default(false),
    serviceAddress: text("service_address"),
    contactPreferences: text("contact_preferences"),
    verificationEvidenceUrl: text("verification_evidence_url"),
    /** none|pending|active|revoked|failed */
    portalInviteStatus: varchar("portal_invite_status").default("none"),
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
    /** Reason recorded on accept/reject of linked evidence. */
    reviewReason: text("review_reason"),
    evidenceRequestedAt: timestamp("evidence_requested_at"),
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
    projectId: varchar("project_id"),
    title: varchar("title").notNull(),
    category: varchar("category").notNull().default("general"),
    classification: varchar("classification").notNull().default("internal"), // public|internal|restricted|golden_thread
    status: varchar("status").notNull().default("draft"), // draft|review|approved|rejected|superseded
    ownerUserId: varchar("owner_user_id"),
    currentVersionId: varchar("current_version_id"),
    complianceDocumentId: varchar("compliance_document_id"),
    goldenThreadApplicable: boolean("golden_thread_applicable").notNull().default(false),
    isRequired: boolean("is_required").notNull().default(false),
    authorSource: varchar("author_source"),
    hubCaseId: varchar("hub_case_id"),
    permissionsJson: jsonb("permissions_json").$type<Array<Record<string, unknown>>>().default([]),
    effectiveAt: timestamp("effective_at"),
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
    reviewerUserId: varchar("reviewer_user_id"),
    permissionsJson: jsonb("permissions_json").$type<Array<Record<string, unknown>>>().default([]),
    rejectedReason: text("rejected_reason"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_building_doc_version").on(t.documentId, t.versionNumber),
    index("idx_building_doc_versions_doc").on(t.documentId),
  ],
);

export const bmEvidencePacks = pgTable(
  "bm_evidence_packs",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id"),
    title: varchar("title").notNull(),
    scopeJson: jsonb("scope_json").$type<Record<string, unknown>>().default({}),
    approvedOnly: boolean("approved_only").notNull().default(true),
    missingIndexJson: jsonb("missing_index_json").$type<Array<Record<string, unknown>>>().default([]),
    redactionsJson: jsonb("redactions_json").$type<Array<Record<string, unknown>>>().default([]),
    documentIndexJson: jsonb("document_index_json").$type<Array<Record<string, unknown>>>().default([]),
    recipient: varchar("recipient"),
    status: varchar("status").notNull().default("draft"), // draft|exported
    exportUrl: text("export_url"),
    exportedAt: timestamp("exported_at"),
    exportedByUserId: varchar("exported_by_user_id"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("idx_bm_evidence_packs_org").on(t.organizationId),
    index("idx_bm_evidence_packs_block").on(t.blockId),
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
    /** Competence codes the assigned contractor should hold */
    requiredCompetencies: jsonb("required_competencies").$type<string[]>().default([]),
    /** Soft-block override when contractor is unqualified / insurance expired */
    contractorOverrideReason: text("contractor_override_reason"),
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

export const LEGAL_CASE_TYPES = [
  "alteration_consent",
  "sublet_consent",
  "consent",
  "extension",
  "sales_pack",
  "transfer",
  "governance_kyc",
  "dispute",
  "other",
] as const;

export const DEFAULT_S20_POLICY = {
  worksThresholdPerLeaseholderGbp: 250,
  longTermAgreementThresholdGbpPerYear: 100,
  longTermAgreementMonths: 12,
  requireLegalReview: true,
  requireNamedExceptionBasis: true,
  notes:
    "England-first process thresholds. Legal review must confirm applicability per project — not certified advice.",
} as const;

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
    plannedStartAt: timestamp("planned_start_at"),
    plannedEndAt: timestamp("planned_end_at"),
    riskNotes: text("risk_notes"),
    costSchedulesJson: jsonb("cost_schedules_json").$type<Array<Record<string, unknown>>>().default([]),
    affectedUnitsJson: jsonb("affected_units_json").$type<Array<Record<string, unknown>>>().default([]),
    capexAssetId: varchar("capex_asset_id"),
    contractRef: varchar("contract_ref"),
    awardedSupplierName: varchar("awarded_supplier_name"),
    awardedAmount: numeric("awarded_amount", { precision: 14, scale: 2 }),
    completionEvidenceJson: jsonb("completion_evidence_json")
      .$type<Array<Record<string, unknown>>>()
      .default([]),
    warrantiesJson: jsonb("warranties_json").$type<Array<Record<string, unknown>>>().default([]),
    finalReportUrl: text("final_report_url"),
    closedAt: timestamp("closed_at"),
    closedByUserId: varchar("closed_by_user_id"),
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
  deadlineFlaggedAt: timestamp("deadline_flagged_at"),
  exceptionBasis: text("exception_basis"),
  observationsJson: jsonb("observations_json").$type<Array<Record<string, unknown>>>().default([]),
  recipientSnapshotJson: jsonb("recipient_snapshot_json")
    .$type<Array<Record<string, unknown>>>()
    .default([]),
  deliveryEvidenceJson: jsonb("delivery_evidence_json")
    .$type<Array<Record<string, unknown>>>()
    .default([]),
  noticesJson: jsonb("notices_json").$type<Array<Record<string, unknown>>>().default([]),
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
  completedAt: timestamp("completed_at"),
  notes: text("notes"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

export const bmProjectVariations = pgTable(
  "bm_project_variations",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    projectId: varchar("project_id").notNull(),
    title: varchar("title").notNull(),
    description: text("description"),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull().default("0"),
    currency: varchar("currency").notNull().default("GBP"),
    status: varchar("status").notNull().default("draft"),
    consultationReassessmentRequired: boolean("consultation_reassessment_required")
      .notNull()
      .default(false),
    legalApprovedAt: timestamp("legal_approved_at"),
    legalApprovalUserId: varchar("legal_approval_user_id"),
    financeApprovedAt: timestamp("finance_approved_at"),
    financeApprovalUserId: varchar("finance_approval_user_id"),
    commitmentId: varchar("commitment_id"),
    approvedAt: timestamp("approved_at"),
    approvedByUserId: varchar("approved_by_user_id"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_bm_project_variations_project").on(t.projectId)],
);

export const leaseRegisters = pgTable(
  "lease_registers",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    propertyId: varchar("property_id"),
    unitLabel: varchar("unit_label"),
    buildingDocumentId: varchar("building_document_id"),
    partiesJson: jsonb("parties_json").$type<Array<{ name: string; role?: string }>>().default([]),
    startAt: timestamp("start_at"),
    termMonths: integer("term_months"),
    demiseSummary: text("demise_summary"),
    schedulesJson: jsonb("schedules_json").$type<Array<Record<string, unknown>>>().default([]),
    responsibilitiesJson: jsonb("responsibilities_json")
      .$type<Array<Record<string, unknown>>>()
      .default([]),
    restrictionsJson: jsonb("restrictions_json").$type<Array<Record<string, unknown>>>().default([]),
    amendmentRefsJson: jsonb("amendment_refs_json").$type<Array<Record<string, unknown>>>().default([]),
    extractionDraftJson: jsonb("extraction_draft_json").$type<Record<string, unknown>>().default({}),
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
    authority: text("authority"),
    requestedDecision: text("requested_decision"),
    checklistJson: jsonb("checklist_json").$type<Array<Record<string, unknown>>>().default([]),
    conditionsJson: jsonb("conditions_json").$type<Array<Record<string, unknown>>>().default([]),
    timelineJson: jsonb("timeline_json").$type<Array<Record<string, unknown>>>().default([]),
    evidenceRefsJson: jsonb("evidence_refs_json").$type<Array<Record<string, unknown>>>().default([]),
    professionalAdvice: text("professional_advice"),
    decision: text("decision"),
    decidedAt: timestamp("decided_at"),
    decidedByUserId: varchar("decided_by_user_id"),
    communicatedAt: timestamp("communicated_at"),
    hubCaseId: varchar("hub_case_id"),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_legal_cases_block").on(t.blockId)],
);

export const bmSalesPacks = pgTable(
  "bm_sales_packs",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    propertyId: varchar("property_id"),
    leaseRegisterId: varchar("lease_register_id"),
    legalCaseId: varchar("legal_case_id"),
    title: varchar("title").notNull(),
    status: varchar("status").notNull().default("draft"),
    includeRestricted: boolean("include_restricted").notNull().default(false),
    authorisedByUserId: varchar("authorised_by_user_id"),
    snapshotJson: jsonb("snapshot_json").$type<Record<string, unknown>>(),
    redactionsJson: jsonb("redactions_json").$type<Array<Record<string, unknown>>>().default([]),
    exportedAt: timestamp("exported_at"),
    exportedByUserId: varchar("exported_by_user_id"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_bm_sales_packs_block").on(t.blockId)],
);

export const bmCompanySecretarialItems = pgTable(
  "bm_company_secretarial_items",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    title: varchar("title").notNull(),
    filingType: varchar("filing_type").notNull().default("board_action"),
    dueAt: timestamp("due_at"),
    status: varchar("status").notNull().default("open"),
    ownerUserId: varchar("owner_user_id"),
    notes: text("notes"),
    supportingDocsJson: jsonb("supporting_docs_json")
      .$type<Array<Record<string, unknown>>>()
      .default([]),
    completedAt: timestamp("completed_at"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_bm_co_sec_block").on(t.blockId)],
);

export const bmOwnershipKycReviews = pgTable(
  "bm_ownership_kyc_reviews",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    propertyId: varchar("property_id"),
    contactId: varchar("contact_id"),
    stakeholderRoleId: varchar("stakeholder_role_id"),
    status: varchar("status").notNull().default("pending"),
    identityVerified: boolean("identity_verified").notNull().default(false),
    authorityVerified: boolean("authority_verified").notNull().default(false),
    restrictedDocsJson: jsonb("restricted_docs_json")
      .$type<Array<Record<string, unknown>>>()
      .default([]),
    reviewerUserId: varchar("reviewer_user_id"),
    notes: text("notes"),
    reviewedAt: timestamp("reviewed_at"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_bm_kyc_block").on(t.blockId)],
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
    valuationAmount: numeric("valuation_amount", { precision: 14, scale: 2 }),
    valuationDate: timestamp("valuation_date"),
    valuationSource: text("valuation_source"),
    buildingDocumentId: varchar("building_document_id"),
    status: varchar("status").notNull().default("active"),
    renewalOwnerUserId: varchar("renewal_owner_user_id"),
    renewalRemindedAt: timestamp("renewal_reminded_at"),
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
  locationId: varchar("location_id"),
  policyId: varchar("policy_id"),
  occurredAt: timestamp("occurred_at").notNull(),
  incidentType: varchar("incident_type").notNull(),
  severity: varchar("severity").notNull().default("medium"),
  reporterUserId: varchar("reporter_user_id"),
  restricted: boolean("restricted").notNull().default(true),
  summary: text("summary"),
  thirdPartiesJson: jsonb("third_parties_json").$type<Array<Record<string, unknown>>>().default([]),
  immediateActions: text("immediate_actions"),
  evidenceRefsJson: jsonb("evidence_refs_json").$type<Array<Record<string, unknown>>>().default([]),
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
  decisionsJson: jsonb("decisions_json").$type<Array<Record<string, unknown>>>().default([]),
  closedAt: timestamp("closed_at"),
  closedReason: text("closed_reason"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const bmRestrictedAttachments = pgTable(
  "bm_restricted_attachments",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    entityType: varchar("entity_type").notNull(),
    entityId: varchar("entity_id").notNull(),
    fileUrl: text("file_url").notNull(),
    fileName: varchar("file_name"),
    classification: varchar("classification").notNull().default("claim_restricted"),
    uploadedByUserId: varchar("uploaded_by_user_id"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [index("idx_bm_restricted_attachments_entity").on(t.entityType, t.entityId)],
);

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
    methodology: varchar("methodology").notNull().default("5x5_matrix"),
    ownerUserId: varchar("owner_user_id"),
    reviewerUserId: varchar("reviewer_user_id"),
    reviewDueAt: timestamp("review_due_at"),
    mitigation: text("mitigation"),
    residualRisk: varchar("residual_risk"),
    residualLikelihood: integer("residual_likelihood"),
    residualImpact: integer("residual_impact"),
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
    clientLabel: varchar("client_label"),
    scope: varchar("scope").default("block"), // portfolio|block|client
    audience: varchar("audience").notNull().default("directors"), // directors|leaseholders|investor|dutyholder
    periodStart: timestamp("period_start"),
    periodEnd: timestamp("period_end"),
    dueAt: timestamp("due_at"),
    financeAsOf: timestamp("finance_as_of"),
    status: varchar("status").notNull().default("draft"), // draft|review|approved|published|superseded
    templateKey: varchar("template_key").notNull().default("monthly_board"),
    templateVersion: integer("template_version").notNull().default(1),
    versionNumber: integer("version_number").notNull().default(1),
    supersedesPackId: varchar("supersedes_pack_id"),
    ownerUserId: varchar("owner_user_id"),
    snapshotJson: jsonb("snapshot_json").$type<Record<string, unknown>>(),
    sectionsJson: jsonb("sections_json").$type<Record<string, unknown>>().default({}),
    commentary: text("commentary"),
    redactionsJson: jsonb("redactions_json").$type<Array<Record<string, unknown>>>().default([]),
    completenessJson: jsonb("completeness_json").$type<Record<string, unknown>>(),
    freshnessJson: jsonb("freshness_json").$type<Record<string, unknown>>(),
    rejectionReason: text("rejection_reason"),
    deliveryLogJson: jsonb("delivery_log_json").$type<Array<Record<string, unknown>>>().default([]),
    evidenceIndexJson: jsonb("evidence_index_json").$type<Array<Record<string, unknown>>>().default([]),
    scheduledDraft: boolean("scheduled_draft").notNull().default(false),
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
  externalStatus: varchar("external_status"), // draft|stale|reconciled|out_of_balance|locked
  periodLabel: varchar("period_label"),
  periodLocked: boolean("period_locked").notNull().default(false),
  expectedTotal: numeric("expected_total", { precision: 14, scale: 2 }),
  importedTotal: numeric("imported_total", { precision: 14, scale: 2 }),
  asOf: timestamp("as_of"),
  totalsJson: jsonb("totals_json").$type<Record<string, unknown>>(),
  errorJson: jsonb("error_json").$type<Record<string, unknown> | null>(),
  correctionReason: text("correction_reason"),
  correctionAuthorisedByUserId: varchar("correction_authorised_by_user_id"),
  correctionAuthorisedAt: timestamp("correction_authorised_at"),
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
    balanceType: varchar("balance_type").notNull().default("arrears"), // arrears|reserve|operating|invoice
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    outstandingAmount: numeric("outstanding_amount", { precision: 14, scale: 2 }),
    asOf: timestamp("as_of").notNull(),
    dueAt: timestamp("due_at"),
    disputeFlag: boolean("dispute_flag").notNull().default(false),
    hubCaseId: varchar("hub_case_id"),
    supplierInvoiceRef: varchar("supplier_invoice_ref"),
    costScheduleCode: varchar("cost_schedule_code"),
    projectId: varchar("project_id"),
    maintenanceRequestId: varchar("maintenance_request_id"),
    workOrderId: varchar("work_order_id"),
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

/** Stage 3 — apportionment review (preview only; no demand issuance) */
export const scApportionmentPreviews = pgTable(
  "sc_apportionment_previews",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    leaseRegisterId: varchar("lease_register_id"),
    scheduleCode: varchar("schedule_code").notNull(),
    unitLabel: varchar("unit_label"),
    shareBasis: varchar("share_basis").notNull().default("percentage"), // percentage|fixed|area
    sharePercent: numeric("share_percent", { precision: 9, scale: 4 }),
    shareAmount: numeric("share_amount", { precision: 14, scale: 2 }),
    validatedPercent: numeric("validated_percent", { precision: 9, scale: 4 }),
    sourceClause: text("source_clause"),
    effectiveFrom: timestamp("effective_from"),
    effectiveTo: timestamp("effective_to"),
    reviewerUserId: varchar("reviewer_user_id"),
    reviewedAt: timestamp("reviewed_at"),
    status: varchar("status").notNull().default("draft"), // draft|validated|rejected
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_sc_apportionment_block").on(t.blockId)],
);

/** Stage 3 — demand reference preview only (Stage 4 issues/posts) */
export const scDemandPreviews = pgTable(
  "sc_demand_previews",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    apportionmentPreviewId: varchar("apportionment_preview_id"),
    periodLabel: varchar("period_label").notNull(),
    accountRef: varchar("account_ref"),
    scheduleCode: varchar("schedule_code"),
    previewAmount: numeric("preview_amount", { precision: 14, scale: 2 }).notNull(),
    currency: varchar("currency").notNull().default("GBP"),
    externalDemandRef: varchar("external_demand_ref"),
    status: varchar("status").notNull().default("preview"), // preview only — never issued here
    notes: text("notes"),
    createdByUserId: varchar("created_by_user_id"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [index("idx_sc_demand_preview_block").on(t.blockId)],
);

export const scReserves = pgTable(
  "sc_reserves",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    fundName: varchar("fund_name").notNull(),
    restrictedPurpose: text("restricted_purpose").notNull(),
    balanceAmount: numeric("balance_amount", { precision: 14, scale: 2 }).notNull().default("0"),
    forecastAmount: numeric("forecast_amount", { precision: 14, scale: 2 }),
    currency: varchar("currency").notNull().default("GBP"),
    asOf: timestamp("as_of"),
    status: varchar("status").notNull().default("active"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_sc_reserves_block").on(t.blockId)],
);

/** Drawdown approval record — not a payment / never moves client money */
export const scReserveDrawdownApprovals = pgTable(
  "sc_reserve_drawdown_approvals",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    reserveId: varchar("reserve_id").notNull(),
    blockId: varchar("block_id").notNull(),
    requestedAmount: numeric("requested_amount", { precision: 14, scale: 2 }).notNull(),
    purpose: text("purpose").notNull(),
    status: varchar("status").notNull().default("pending"), // pending|approved|rejected
    requestedByUserId: varchar("requested_by_user_id"),
    approvedByUserId: varchar("approved_by_user_id"),
    approvedAt: timestamp("approved_at"),
    decisionNotes: text("decision_notes"),
    projectId: varchar("project_id"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [index("idx_sc_reserve_drawdowns_reserve").on(t.reserveId)],
);

/** Year-end approved statement — immutable once published */
export const scYearEndStatements = pgTable(
  "sc_year_end_statements",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    blockId: varchar("block_id").notNull(),
    periodLabel: varchar("period_label").notNull(),
    title: varchar("title").notNull(),
    status: varchar("status").notNull().default("draft"), // draft|approved|published
    statementJson: jsonb("statement_json").$type<Record<string, unknown>>(),
    approvedByUserId: varchar("approved_by_user_id"),
    approvedAt: timestamp("approved_at"),
    publishedAt: timestamp("published_at"),
    clientPackId: varchar("client_pack_id"),
    publishedByUserId: varchar("published_by_user_id"),
    immutable: boolean("immutable").notNull().default(false),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_sc_year_end_period").on(t.organizationId, t.blockId, t.periodLabel),
    index("idx_sc_year_end_block").on(t.blockId),
  ],
);

/** Roles that may see unmasked SC finance figures */
export const BM_FINANCE_VIEW_ROLES = ["owner", "clerk", "compliance", "maintenance_admin"] as const;

export function canViewBmFinance(role?: string | null): boolean {
  return !!role && (BM_FINANCE_VIEW_ROLES as readonly string[]).includes(role);
}

export const insertBlockLocationSchema = z.object({
  blockId: z.string().min(1),
  parentId: z.string().min(1).optional().nullable(),
  propertyId: z.string().min(1).optional().nullable(),
  name: z.string().min(1).max(255),
  locationType: z.enum(BLOCK_LOCATION_TYPES).default("common"),
  sortOrder: z.number().int().min(0).max(100000).optional(),
  accessNotes: z.string().optional().nullable(),
  responsibility: z.string().optional().nullable(),
  inspectionTemplateId: z.string().min(1).optional().nullable(),
  costScheduleCode: z.string().max(128).optional().nullable(),
  notes: z.string().optional().nullable(),
});

export const updateBlockLocationSchema = z.object({
  parentId: z.string().min(1).optional().nullable(),
  propertyId: z.string().min(1).optional().nullable(),
  name: z.string().min(1).max(255).optional(),
  locationType: z.enum(BLOCK_LOCATION_TYPES).optional(),
  sortOrder: z.number().int().min(0).max(100000).optional(),
  accessNotes: z.string().optional().nullable(),
  responsibility: z.string().optional().nullable(),
  inspectionTemplateId: z.string().min(1).optional().nullable(),
  costScheduleCode: z.string().max(128).optional().nullable(),
  notes: z.string().optional().nullable(),
});

export const moveBlockLocationSchema = z.object({
  newParentId: z.string().min(1).nullable(),
  confirm: z.boolean().optional(),
});
export const insertStakeholderRoleSchema = createInsertSchema(blockStakeholderRoles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  organizationId: true,
});
export const insertMobilisationPlanSchema = z.object({
  blockId: z.string().min(1),
  templateId: z.string().min(1),
  managerUserId: z.string().min(1),
  targetDate: z.coerce.date(),
  instructionDate: z.coerce.date().optional().nullable(),
  occupancyStage: z.string().optional().nullable(),
  contractScope: z.string().optional().nullable(),
});

export const mobilisationExceptionSchema = z.object({
  basis: z.string().min(1),
  mitigation: z.string().min(1),
  ownerUserId: z.string().min(1),
  expiry: z.string().min(1),
  approverUserId: z.string().optional(),
});

export const patchMobilisationItemSchema = z.object({
  status: z.enum(["missing", "in_progress", "review_required", "complete", "not_applicable"]).optional(),
  responsibleUserId: z.string().min(1).optional().nullable(),
  dueAt: z.coerce.date().optional().nullable(),
  severity: z.enum(["critical", "high", "normal"]).optional(),
  dependencyItemId: z.string().min(1).optional().nullable(),
  comments: z.string().optional().nullable(),
  complianceDocumentId: z.string().min(1).optional().nullable(),
  inspectionId: z.string().min(1).optional().nullable(),
  maintenanceRequestId: z.string().min(1).optional().nullable(),
  hubCaseId: z.string().min(1).optional().nullable(),
  buildingDocumentId: z.string().min(1).optional().nullable(),
  reviewReason: z.string().optional().nullable(),
});

export const EXCLUSIVE_STAKEHOLDER_ROLES = ["leaseholder", "freeholder", "occupier"] as const;
export const PPM_RECURRENCE_FREQUENCIES = [
  "daily",
  "weekly",
  "monthly",
  "quarterly",
  "yearly",
] as const;

export const insertPpmPlanSchema = z
  .object({
    blockId: z.string().min(1),
    assetId: z.string().optional().nullable(),
    locationId: z.string().optional().nullable(),
    title: z.string().min(1),
    taskTemplate: z.string().min(1),
    recurrence: z.enum(PPM_RECURRENCE_FREQUENCIES).default("monthly"),
    startAt: z.coerce.date(),
    ownerUserId: z.string().min(1),
    leadTimeDays: z.number().int().min(0).max(365).optional(),
    dueToleranceDays: z.number().int().min(0).max(90).optional(),
    contractorContactId: z.string().optional().nullable(),
    evidenceChecklistJson: z.array(z.string()).optional(),
    requiredCompetencies: z.array(z.string()).optional(),
    contractorOverrideReason: z.string().optional().nullable(),
    isActive: z.boolean().optional(),
  })
  .refine((d) => Boolean(d.assetId || d.locationId), {
    message: "Asset or location is required",
    path: ["assetId"],
  });

export const updatePpmPlanSchema = z.object({
  assetId: z.string().optional().nullable(),
  locationId: z.string().optional().nullable(),
  title: z.string().min(1).optional(),
  taskTemplate: z.string().min(1).optional(),
  recurrence: z.enum(PPM_RECURRENCE_FREQUENCIES).optional(),
  startAt: z.coerce.date().optional(),
  ownerUserId: z.string().min(1).optional(),
  leadTimeDays: z.number().int().min(0).max(365).optional(),
  dueToleranceDays: z.number().int().min(0).max(90).optional(),
  contractorContactId: z.string().optional().nullable(),
  evidenceChecklistJson: z.array(z.string()).optional(),
  requiredCompetencies: z.array(z.string()).optional(),
  contractorOverrideReason: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
});
export const insertBmProjectSchema = z.object({
  blockId: z.string().min(1),
  title: z.string().min(1),
  scope: z.string().min(1),
  sponsorUserId: z.string().min(1),
  estimatedCost: z.string().optional().nullable(),
  consultationRequired: z.boolean().optional(),
  procurementStrategy: z.string().optional().nullable(),
  fundingBasis: z.string().optional().nullable(),
  plannedStartAt: z.coerce.date().optional().nullable(),
  plannedEndAt: z.coerce.date().optional().nullable(),
  riskNotes: z.string().optional().nullable(),
  costSchedulesJson: z.array(z.record(z.unknown())).optional(),
  affectedUnitsJson: z.array(z.record(z.unknown())).optional(),
  capexAssetId: z.string().optional().nullable(),
});
export const insertLeaseRegisterSchema = z.object({
  blockId: z.string().min(1),
  propertyId: z.string().optional().nullable(),
  unitLabel: z.string().optional().nullable(),
  buildingDocumentId: z.string().optional().nullable(),
  partiesJson: z.array(z.object({ name: z.string(), role: z.string().optional() })).optional(),
  startAt: z.coerce.date().optional().nullable(),
  termMonths: z.number().int().optional().nullable(),
  demiseSummary: z.string().optional().nullable(),
  schedulesJson: z.array(z.record(z.unknown())).optional(),
  responsibilitiesJson: z.array(z.record(z.unknown())).optional(),
  restrictionsJson: z.array(z.record(z.unknown())).optional(),
  amendmentRefsJson: z.array(z.record(z.unknown())).optional(),
  extractionDraftJson: z.record(z.unknown()).optional(),
  verifiedClausesJson: z
    .array(z.object({ clause: z.string(), verified: z.boolean(), source: z.string().optional() }))
    .optional(),
});
export const insertLegalCaseSchema = z.object({
  blockId: z.string().min(1),
  propertyId: z.string().optional().nullable(),
  leaseRegisterId: z.string().optional().nullable(),
  caseType: z.enum(LEGAL_CASE_TYPES),
  requesterContactId: z.string().optional().nullable(),
  ownerUserId: z.string().optional().nullable(),
  dueAt: z.coerce.date().optional().nullable(),
  authority: z.string().optional().nullable(),
  requestedDecision: z.string().optional().nullable(),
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
  valuationAmount: z.string().optional().nullable(),
  valuationDate: z.coerce.date().optional().nullable(),
  valuationSource: z.string().optional().nullable(),
  buildingDocumentId: z.string().optional().nullable(),
  renewalOwnerUserId: z.string().optional().nullable(),
});
export const insertRiskItemSchema = z.object({
  blockId: z.string().min(1),
  hazard: z.string().min(1),
  scope: z.string().optional().nullable(),
  likelihood: z.number().int().min(1).max(5).optional(),
  impact: z.number().int().min(1).max(5).optional(),
  methodology: z.string().optional(),
  ownerUserId: z.string().optional().nullable(),
  reviewerUserId: z.string().optional().nullable(),
  reviewDueAt: z.coerce.date().optional().nullable(),
  mitigation: z.string().optional().nullable(),
  residualRisk: z.string().optional().nullable(),
  residualLikelihood: z.number().int().min(1).max(5).optional().nullable(),
  residualImpact: z.number().int().min(1).max(5).optional().nullable(),
  complianceDocumentId: z.string().optional().nullable(),
  maintenanceRequestId: z.string().optional().nullable(),
});
export const insertBuildingDocumentSchema = z.object({
  blockId: z.string().min(1),
  title: z.string().min(1),
  category: z.string().optional().default("general"),
  classification: z.string().optional().default("internal"),
  ownerUserId: z.string().optional().nullable(),
  propertyId: z.string().optional().nullable(),
  assetId: z.string().optional().nullable(),
  locationId: z.string().optional().nullable(),
  projectId: z.string().optional().nullable(),
  fileUrl: z.string().min(1),
  complianceDocumentId: z.string().optional().nullable(),
  goldenThreadApplicable: z.boolean().optional(),
  isRequired: z.boolean().optional(),
  authorSource: z.string().optional().nullable(),
  effectiveAt: z.coerce.date().optional().nullable(),
  reviewDueAt: z.coerce.date().optional().nullable(),
  permissionsJson: z.array(z.record(z.unknown())).optional(),
});
export const insertClientPackSchema = z.object({
  blockId: z.string().optional().nullable(),
  title: z.string().min(1),
  clientLabel: z.string().optional().nullable(),
  scope: z.string().optional(),
  audience: z.string().optional().default("directors"),
  periodStart: z.coerce.date().optional().nullable(),
  periodEnd: z.coerce.date().optional().nullable(),
  dueAt: z.coerce.date().optional().nullable(),
  financeAsOf: z.coerce.date().optional().nullable(),
  templateKey: z.string().optional().default("monthly_board"),
  ownerUserId: z.string().optional().nullable(),
  scheduledDraft: z.boolean().optional(),
});
export const insertEvidencePackSchema = z.object({
  blockId: z.string().optional().nullable(),
  title: z.string().min(1),
  approvedOnly: z.boolean().optional(),
  recipient: z.string().optional().nullable(),
  scopeJson: z.record(z.unknown()).optional(),
  redactions: z.array(z.record(z.unknown())).optional(),
  missingCategories: z.array(z.string()).optional(),
});
export type BmEvidencePack = typeof bmEvidencePacks.$inferSelect;
export const insertScBudgetLineSchema = z.object({
  blockId: z.string().min(1),
  periodLabel: z.string().min(1),
  category: z.string().min(1),
  scheduleCode: z.string().optional().nullable(),
  budgetAmount: z.string().min(1),
  actualAmount: z.string().optional().nullable(),
  committedAmount: z.string().optional().nullable(),
  currency: z.string().min(1).max(8).optional().default("GBP"),
  sourceId: z.string().min(1),
  sourceVersion: z.string().min(1),
  asOf: z.coerce.date().optional().nullable(),
});

export const insertScBalanceSchema = z.object({
  blockId: z.string().min(1),
  accountRef: z.string().min(1),
  balanceType: z.enum(["arrears", "reserve", "operating", "invoice"]).default("arrears"),
  amount: z.string().min(1),
  outstandingAmount: z.string().optional().nullable(),
  asOf: z.coerce.date(),
  dueAt: z.coerce.date().optional().nullable(),
  disputeFlag: z.boolean().optional(),
  hubCaseId: z.string().optional().nullable(),
  supplierInvoiceRef: z.string().optional().nullable(),
  costScheduleCode: z.string().optional().nullable(),
  projectId: z.string().optional().nullable(),
  maintenanceRequestId: z.string().optional().nullable(),
  workOrderId: z.string().optional().nullable(),
  sourceId: z.string().min(1),
  sourceVersion: z.string().min(1),
});

export const insertScCommitmentSchema = z.object({
  blockId: z.string().min(1),
  amount: z.string().min(1),
  category: z.string().optional().nullable(),
  projectId: z.string().optional().nullable(),
  maintenanceRequestId: z.string().optional().nullable(),
  workOrderId: z.string().optional().nullable(),
});

export const insertScApportionmentPreviewSchema = z.object({
  blockId: z.string().min(1),
  leaseRegisterId: z.string().optional().nullable(),
  scheduleCode: z.string().min(1),
  unitLabel: z.string().optional().nullable(),
  shareBasis: z.enum(["percentage", "fixed", "area"]).default("percentage"),
  sharePercent: z.string().optional().nullable(),
  shareAmount: z.string().optional().nullable(),
  validatedPercent: z.string().optional().nullable(),
  sourceClause: z.string().optional().nullable(),
  effectiveFrom: z.coerce.date().optional().nullable(),
  effectiveTo: z.coerce.date().optional().nullable(),
  reviewerUserId: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export const insertScDemandPreviewSchema = z.object({
  blockId: z.string().min(1),
  apportionmentPreviewId: z.string().optional().nullable(),
  periodLabel: z.string().min(1),
  accountRef: z.string().optional().nullable(),
  scheduleCode: z.string().optional().nullable(),
  previewAmount: z.string().min(1),
  currency: z.string().min(1).max(8).optional().default("GBP"),
  externalDemandRef: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export const insertScReserveSchema = z.object({
  blockId: z.string().min(1),
  fundName: z.string().min(1),
  restrictedPurpose: z.string().min(1),
  balanceAmount: z.string().min(1),
  forecastAmount: z.string().optional().nullable(),
  currency: z.string().min(1).max(8).optional().default("GBP"),
  asOf: z.coerce.date().optional().nullable(),
});

export const insertScReserveDrawdownSchema = z.object({
  reserveId: z.string().min(1),
  blockId: z.string().min(1),
  requestedAmount: z.string().min(1),
  purpose: z.string().min(1),
  projectId: z.string().optional().nullable(),
});

export const insertScYearEndStatementSchema = z.object({
  blockId: z.string().min(1),
  periodLabel: z.string().min(1),
  title: z.string().min(1),
  statementJson: z.record(z.unknown()).optional().nullable(),
});

export const authoriseScBatchCorrectionSchema = z.object({
  reason: z.string().min(1),
});

export const commitScBatchOptionsSchema = z.object({
  expectedTotal: z.string().optional().nullable(),
});

export type BlockLocation = typeof blockLocations.$inferSelect;
export type BmAuditEvent = typeof bmAuditEvents.$inferSelect;
export type MobilisationPlan = typeof mobilisationPlans.$inferSelect;
export type PpmPlan = typeof ppmPlans.$inferSelect;
export type BmProject = typeof bmProjects.$inferSelect;
export type BmProjectVariation = typeof bmProjectVariations.$inferSelect;
export type BmSalesPack = typeof bmSalesPacks.$inferSelect;
export type ClientPack = typeof clientPacks.$inferSelect;
export type ScBudgetLine = typeof scBudgetLines.$inferSelect;
export type ScBalance = typeof scBalances.$inferSelect;
export type ScCommitment = typeof scCommitments.$inferSelect;
export type ScImportBatch = typeof scImportBatches.$inferSelect;
export type ScApportionmentPreview = typeof scApportionmentPreviews.$inferSelect;
export type ScDemandPreview = typeof scDemandPreviews.$inferSelect;
export type ScReserve = typeof scReserves.$inferSelect;
export type ScReserveDrawdownApproval = typeof scReserveDrawdownApprovals.$inferSelect;
export type ScYearEndStatement = typeof scYearEndStatements.$inferSelect;
