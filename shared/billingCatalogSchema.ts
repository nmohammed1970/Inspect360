import { sql } from "drizzle-orm";
import {
  pgTable,
  varchar,
  text,
  integer,
  boolean,
  bigint,
  numeric,
  timestamp,
  jsonb,
  index,
  primaryKey,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import type { ManagedUnitPricingConfig } from "./managedUnitPricing";

/** Nov 2026 self-serve billing catalog (versioned). Amounts in integer minor units (pence). */

export const billingPriceVersions = pgTable(
  "billing_price_versions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    label: varchar("label", { length: 128 }).notNull(),
    status: varchar("status", { length: 32 }).notNull().default("draft"), // draft | published | archived
    publishedAt: timestamp("published_at"),
    publishedBy: varchar("published_by"),
    checksum: varchar("checksum", { length: 128 }),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
    createdBy: varchar("created_by"),
  },
  (t) => [index("idx_billing_price_versions_status").on(t.status)],
);

export const billingPlans = pgTable(
  "billing_plans",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    code: varchar("code", { length: 64 }).notNull().unique(),
    tab: varchar("tab", { length: 32 }).notNull(), // property_management | ai_inspections
    name: varchar("name", { length: 128 }).notNull(),
    description: text("description"),
    sortOrder: integer("sort_order").notNull().default(0),
    popular: boolean("popular").notNull().default(false),
    enquireOnly: boolean("enquire_only").notNull().default(false),
    maxProperties: integer("max_properties"), // null = unlimited / N/A
    maxUsers: integer("max_users"),
    monthlyInspections: integer("monthly_inspections"),
    yearlyInspections: integer("yearly_inspections"),
    smsPerYear: integer("sms_per_year").default(0),
    allowsPropertyPacks: boolean("allows_property_packs").notNull().default(false),
    allowsExtraUsers: boolean("allows_extra_users").notNull().default(false),
    modulesJson: jsonb("modules_json").$type<Record<string, boolean | "addon">>().default({}),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_billing_plans_tab").on(t.tab)],
);

export const billingPlanPrices = pgTable(
  "billing_plan_prices",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    versionId: varchar("version_id")
      .notNull()
      .references(() => billingPriceVersions.id),
    planCode: varchar("plan_code", { length: 64 }).notNull(),
    cycle: varchar("cycle", { length: 16 }).notNull(), // monthly | yearly
    amountMinor: integer("amount_minor").notNull(), // pence, ex VAT; 0 for enquire
    currency: varchar("currency", { length: 3 }).notNull().default("GBP"),
    stripeLookupKey: varchar("stripe_lookup_key", { length: 128 }),
    paygUnitMinor: integer("payg_unit_minor"), // for pay-as-you-go
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("uidx_billing_plan_prices_ver_plan_cycle").on(t.versionId, t.planCode, t.cycle),
    index("idx_billing_plan_prices_version").on(t.versionId),
  ],
);

export const billingAddons = pgTable("billing_addons", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  code: varchar("code", { length: 64 }).notNull().unique(),
  name: varchar("name", { length: 128 }).notNull(),
  description: text("description"),
  kind: varchar("kind", { length: 32 }).notNull(), // hmo | property_pack | extra_user | heyteam
  monthlyAmountMinor: integer("monthly_amount_minor"),
  yearlyAmountMinor: integer("yearly_amount_minor"),
  currency: varchar("currency", { length: 3 }).notNull().default("GBP"),
  stripeLookupKeyMonth: varchar("stripe_lookup_key_month", { length: 128 }),
  stripeLookupKeyYear: varchar("stripe_lookup_key_year", { length: 128 }),
  maxQuantity: integer("max_quantity"),
  propertiesPerPack: integer("properties_per_pack"),
  inspectionsPerMonth: integer("inspections_per_month"),
  inspectionsPerYear: integer("inspections_per_year"),
  availableOnPlansJson: jsonb("available_on_plans_json").$type<string[]>().default([]),
  includedFreeOnPlansJson: jsonb("included_free_on_plans_json").$type<string[]>().default([]),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const billingTopupPacks = pgTable("billing_topup_packs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  code: varchar("code", { length: 64 }).notNull().unique(),
  kind: varchar("kind", { length: 32 }).notNull(), // inspection | sms
  name: varchar("name", { length: 128 }).notNull(),
  quantity: integer("quantity").notNull(),
  amountMinor: integer("amount_minor").notNull(),
  currency: varchar("currency", { length: 3 }).notNull().default("GBP"),
  expiryMonths: integer("expiry_months").notNull().default(12),
  stripeLookupKey: varchar("stripe_lookup_key", { length: 128 }),
  enabled: boolean("enabled").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const billingPriceVersionItems = pgTable(
  "billing_price_version_items",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    versionId: varchar("version_id")
      .notNull()
      .references(() => billingPriceVersions.id),
    itemType: varchar("item_type", { length: 32 }).notNull(), // plan_price | addon | topup | setting
    itemCode: varchar("item_code", { length: 64 }).notNull(),
    payloadJson: jsonb("payload_json").notNull(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [index("idx_billing_price_version_items_ver").on(t.versionId)],
);

export const billingSubscriptions = pgTable(
  "billing_subscriptions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull().unique(),
    planCode: varchar("plan_code", { length: 64 }).notNull(),
    cycle: varchar("cycle", { length: 16 }).notNull().default("yearly"),
    priceVersionId: varchar("price_version_id").references(() => billingPriceVersions.id),
    status: varchar("status", { length: 32 }).notNull().default("incomplete"),
    // active | past_due | read_only | canceled | incomplete (legacy "trialing" cleared by webhooks)
    periodStart: timestamp("period_start"),
    periodEnd: timestamp("period_end"),
    /** Legacy; purchase trials are no longer granted. Cleared on checkout/webhook sync. */
    trialEnd: timestamp("trial_end"),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    propertyPacks: integer("property_packs").notNull().default(0),
    extraUsers: integer("extra_users").notNull().default(0),
    hmoAddon: boolean("hmo_addon").notNull().default(false),
    stripeCustomerId: varchar("stripe_customer_id"),
    stripeSubscriptionId: varchar("stripe_subscription_id"),
    firstPaymentFailureAt: timestamp("first_payment_failure_at"),
    scheduledPlanCode: varchar("scheduled_plan_code", { length: 64 }),
    scheduledCycle: varchar("scheduled_cycle", { length: 16 }),
    /** Upgrade awaiting proration invoice payment — local planCode stays old until paid. */
    pendingPlanCode: varchar("pending_plan_code", { length: 64 }),
    pendingCycle: varchar("pending_cycle", { length: 16 }),
    pendingAmountMinor: integer("pending_amount_minor"),
    pendingPriceVersionId: varchar("pending_price_version_id"),
    amountMinorFrozen: integer("amount_minor_frozen"),
    /** legacy catalog plan | managed_unit operator subscription */
    pricingModel: varchar("pricing_model", { length: 32 }).notNull().default("legacy"),
    customerSegment: varchar("customer_segment", { length: 32 }).notNull().default("operator"),
    subscribedCapacity: integer("subscribed_capacity"),
    /** Managed-unit pricing version this subscription was last confirmed on. */
    managedPricingVersionId: varchar("managed_pricing_version_id"),
    enterpriseContractId: varchar("enterprise_contract_id"),
    /** Entitlements are only issued for time covered by a paid invoice (or approved invoice terms). */
    paidThrough: timestamp("paid_through"),
    lastPaidInvoiceId: varchar("last_paid_invoice_id"),
    /** Quote whose payment is still outstanding. */
    pendingQuoteId: varchar("pending_quote_id"),
    pendingCapacity: integer("pending_capacity"),
    pendingCapacityAmountMinor: integer("pending_capacity_amount_minor"),
    creditGrantAnchor: timestamp("credit_grant_anchor"),
    subscriptionYearStart: timestamp("subscription_year_start"),
    graceUntil: timestamp("grace_until"),
    currency: varchar("currency", { length: 3 }).notNull().default("GBP"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("idx_billing_subscriptions_status").on(t.status),
    index("idx_billing_subscriptions_stripe").on(t.stripeSubscriptionId),
  ],
);

export const billingOrgSettings = pgTable("billing_org_settings", {
  organizationId: varchar("organization_id").primaryKey(),
  autoTopupEnabled: boolean("auto_topup_enabled").notNull().default(false),
  autoTopupPackCode: varchar("auto_topup_pack_code", { length: 64 }),
  autoTopupCountThisMonth: integer("auto_topup_count_this_month").notNull().default(0),
  autoTopupMonthKey: varchar("auto_topup_month_key", { length: 7 }), // YYYY-MM
  /** Buy when the inspection balance is at or below this. */
  autoTopupThreshold: integer("auto_topup_threshold").notNull().default(5),
  /** Maximum automatic spend per calendar month, ex VAT. Null = purchase-count limit only. */
  autoTopupMonthlyCapMinor: integer("auto_topup_monthly_cap_minor"),
  autoTopupConsentAt: timestamp("auto_topup_consent_at"),
  autoTopupConsentBy: varchar("auto_topup_consent_by"),
  autoTopupPausedReason: text("auto_topup_paused_reason"),
  moneyBackEligibleUntil: timestamp("money_back_eligible_until"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const billingWebhookEvents = pgTable(
  "billing_webhook_events",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    stripeEventId: varchar("stripe_event_id", { length: 255 }).notNull().unique(),
    eventType: varchar("event_type", { length: 128 }).notNull(),
    payloadJson: jsonb("payload_json"),
    processedAt: timestamp("processed_at"),
    error: text("error"),
    attemptCount: integer("attempt_count").notNull().default(0),
    lastError: text("last_error"),
    organizationId: varchar("organization_id"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [index("idx_billing_webhook_events_type").on(t.eventType)],
);

export const billingAuditLog = pgTable(
  "billing_audit_log",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    actorType: varchar("actor_type", { length: 32 }).notNull(), // admin | user | system
    actorId: varchar("actor_id"),
    organizationId: varchar("organization_id"),
    action: varchar("action", { length: 128 }).notNull(),
    entityType: varchar("entity_type", { length: 64 }),
    entityId: varchar("entity_id"),
    beforeJson: jsonb("before_json"),
    afterJson: jsonb("after_json"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    index("idx_billing_audit_org").on(t.organizationId, t.createdAt),
    index("idx_billing_audit_action").on(t.action),
  ],
);

export const billingAnalyticsEvents = pgTable(
  "billing_analytics_events",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id"),
    userId: varchar("user_id"),
    eventName: varchar("event_name", { length: 64 }).notNull(),
    metadataJson: jsonb("metadata_json"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [index("idx_billing_analytics_name").on(t.eventName, t.createdAt)],
);

export const billingPlatformConfig = pgTable("billing_platform_config", {
  key: varchar("key", { length: 80 }).primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export type BillingPriceVersion = typeof billingPriceVersions.$inferSelect;
export type BillingPlan = typeof billingPlans.$inferSelect;
export type BillingPlanPrice = typeof billingPlanPrices.$inferSelect;
export const billingManagedUnits = pgTable(
  "billing_managed_units",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    parentId: varchar("parent_id"),
    sourceType: varchar("source_type", { length: 32 }).notNull(), // property | room | bed | block
    sourceId: varchar("source_id").notNull(),
    propertyId: varchar("property_id"),
    blockId: varchar("block_id"),
    managementLevel: varchar("management_level", { length: 32 }).notNull().default("whole_home"),
    status: varchar("status", { length: 32 }).notNull().default("active"), // active | excluded | offboarded
    billable: boolean("billable").notNull().default(true),
    exclusionReason: varchar("exclusion_reason", { length: 64 }),
    label: varchar("label", { length: 255 }),
    effectiveFrom: timestamp("effective_from").defaultNow(),
    effectiveTo: timestamp("effective_to"),
    actorId: varchar("actor_id"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("uidx_billing_managed_units_source").on(t.organizationId, t.sourceType, t.sourceId),
    index("idx_billing_managed_units_org_status").on(t.organizationId, t.status),
  ],
);

export const billingCreditReservations = pgTable(
  "billing_credit_reservations",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    reportScopeId: varchar("report_scope_id", { length: 128 }).notNull(),
    quantity: integer("quantity").notNull().default(1),
    status: varchar("status", { length: 32 }).notNull().default("reserved"),
    batchId: varchar("batch_id"),
    expiresAt: timestamp("expires_at"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("uidx_billing_credit_reservations_scope").on(t.organizationId, t.reportScopeId),
    index("idx_billing_credit_reservations_status").on(t.organizationId, t.status),
  ],
);

export const billingQuotes = pgTable(
  "billing_quotes",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id"),
    // subscription | change | enterprise | inspection_topup | sms_topup | auto_topup | migration
    kind: varchar("kind", { length: 32 }).notNull(),
    cycle: varchar("cycle", { length: 16 }),
    beforeCapacity: integer("before_capacity"),
    afterCapacity: integer("after_capacity"),
    beforeAmountMinor: integer("before_amount_minor"),
    afterAmountMinor: integer("after_amount_minor"),
    prorationMinor: integer("proration_minor"),
    taxMinor: integer("tax_minor"),
    totalMinor: integer("total_minor"),
    additionalCredits: integer("additional_credits"),
    currency: varchar("currency", { length: 3 }).notNull().default("GBP"),
    providerPreviewId: varchar("provider_preview_id"),
    // review | pending_payment | scheduled | applied | expired | superseded | canceled | failed
    status: varchar("status", { length: 32 }).notNull().default("draft"),
    pricingVersionId: varchar("pricing_version_id"),
    enterpriseContractId: varchar("enterprise_contract_id"),
    expiresAt: timestamp("expires_at"),
    providerPriceId: varchar("provider_price_id"),
    providerSessionId: varchar("provider_session_id"),
    providerInvoiceId: varchar("provider_invoice_id"),
    createdBy: varchar("created_by"),
    acceptedBy: varchar("accepted_by"),
    acceptedAt: timestamp("accepted_at"),
    payloadJson: jsonb("payload_json").$type<Record<string, any>>(),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("idx_billing_quotes_org_status").on(t.organizationId, t.status),
    index("idx_billing_quotes_provider_invoice").on(t.providerInvoiceId),
    uniqueIndex("uidx_billing_quotes_open_auto_topup")
      .on(t.organizationId)
      .where(sql`kind = 'auto_topup' and status = 'pending_payment'`),
  ],
);

/** Versioned managed-unit pricing. Exactly one version is active; activated versions never change. */
export const managedUnitPricingVersions = pgTable(
  "managed_unit_pricing_versions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    label: varchar("label", { length: 128 }).notNull().unique(),
    status: varchar("status", { length: 16 }).notNull().default("draft"), // draft | active | retired
    configJson: jsonb("config_json").$type<ManagedUnitPricingConfig>().notNull(),
    notes: text("notes"),
    effectiveFrom: timestamp("effective_from"),
    effectiveTo: timestamp("effective_to"),
    createdBy: varchar("created_by"),
    activatedBy: varchar("activated_by"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("uidx_managed_unit_pricing_active").on(t.status).where(sql`status = 'active'`),
  ],
);

/** One row per organisation, credit kind and entitlement period. The single record of what was issued. */
export const billingEntitlementWindows = pgTable(
  "billing_entitlement_windows",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    creditKind: varchar("credit_kind", { length: 32 }).notNull(), // inspection | sms
    windowStart: timestamp("window_start").notNull(),
    windowEnd: timestamp("window_end").notNull(),
    /** When credits issued from this window expire. */
    creditsExpireAt: timestamp("credits_expire_at").notNull(),
    /** Full-window allowance at the current capacity. */
    allowance: integer("allowance").notNull(),
    /** Allowance earned so far, including prorated changes. */
    accrued: numeric("accrued", { precision: 14, scale: 6 }).notNull(),
    issued: integer("issued").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("uidx_billing_entitlement_window").on(t.organizationId, t.creditKind, t.windowStart),
  ],
);

/** Something a person must look at: used credits on a refund, failed grants, mismatches. */
export const billingExceptions = pgTable(
  "billing_exceptions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id"),
    type: varchar("type", { length: 64 }).notNull(),
    dedupeKey: varchar("dedupe_key", { length: 255 }).notNull().unique(),
    message: text("message").notNull(),
    detailsJson: jsonb("details_json").$type<Record<string, unknown>>(),
    status: varchar("status", { length: 16 }).notNull().default("open"), // open | resolved
    resolvedBy: varchar("resolved_by"),
    resolvedAt: timestamp("resolved_at"),
    resolutionNote: text("resolution_note"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [index("idx_billing_exceptions_status").on(t.status, t.createdAt)],
);

export const ENQUIRY_STATUSES = [
  "new",
  "contacted",
  "qualified",
  "proposal_sent",
  "accepted",
  "closed",
] as const;
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];

export const ENQUIRY_SECTORS = [
  "build_to_rent",
  "lettings",
  "pbsa",
  "housing",
  "block_management",
  "hmo",
  "other",
] as const;

export const enterpriseEnquiries = pgTable(
  "enterprise_enquiries",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    reference: varchar("reference", { length: 32 }).notNull().unique(),
    /** Stops a retried submission creating a second lead. */
    submissionKey: varchar("submission_key", { length: 64 }).notNull().unique(),
    kind: varchar("kind", { length: 32 }).notNull().default("units"), // units | inspection_credits
    organizationId: varchar("organization_id"),
    userId: varchar("user_id"),
    name: varchar("name", { length: 160 }).notNull(),
    company: varchar("company", { length: 200 }).notNull(),
    email: varchar("email", { length: 254 }).notNull(),
    phone: varchar("phone", { length: 40 }),
    jobTitle: varchar("job_title", { length: 120 }),
    units: integer("units").notNull(),
    sector: varchar("sector", { length: 32 }).notNull(),
    challenges: text("challenges"),
    marketingConsent: boolean("marketing_consent").notNull().default(false),
    marketingConsentAt: timestamp("marketing_consent_at"),
    status: varchar("status", { length: 24 }).notNull().default("new").$type<EnquiryStatus>(),
    ownerAdminId: varchar("owner_admin_id"),
    notifiedAt: timestamp("notified_at"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("idx_enterprise_enquiries_status").on(t.status, t.createdAt),
    index("idx_enterprise_enquiries_email").on(t.email),
  ],
);

export const enterpriseEnquiryEvents = pgTable(
  "enterprise_enquiry_events",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    enquiryId: varchar("enquiry_id").notNull().references(() => enterpriseEnquiries.id),
    eventType: varchar("event_type", { length: 32 }).notNull(), // created | status_changed | note | notified
    fromStatus: varchar("from_status", { length: 24 }),
    toStatus: varchar("to_status", { length: 24 }),
    note: text("note"),
    actorId: varchar("actor_id"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [index("idx_enterprise_enquiry_events").on(t.enquiryId, t.createdAt)],
);

export const enterpriseContracts = pgTable(
  "enterprise_contracts",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    reference: varchar("reference", { length: 32 }).notNull(),
    version: integer("version").notNull().default(1),
    organizationId: varchar("organization_id").notNull(),
    enquiryId: varchar("enquiry_id"),
    // draft | approved | sent | accepted | active | superseded | rejected | withdrawn
    status: varchar("status", { length: 16 }).notNull().default("draft"),
    capacity: integer("capacity").notNull(),
    cycle: varchar("cycle", { length: 16 }).notNull(),
    amountMinor: integer("amount_minor").notNull(),
    inspectionsPerUnitPerYear: integer("inspections_per_unit_per_year").notNull(),
    smsPerUnitPerMonth: integer("sms_per_unit_per_month").notNull(),
    paymentTerms: varchar("payment_terms", { length: 16 }).notNull().default("card"), // card | invoice
    invoiceDueDays: integer("invoice_due_days"),
    termMonths: integer("term_months").notNull().default(12),
    customerNotes: text("customer_notes"),
    /** Admin only. Never returned to customers. */
    internalNotes: text("internal_notes"),
    validUntil: timestamp("valid_until"),
    createdBy: varchar("created_by").notNull(),
    approvedBy: varchar("approved_by"),
    approvedAt: timestamp("approved_at"),
    sentAt: timestamp("sent_at"),
    acceptedBy: varchar("accepted_by"),
    acceptedAt: timestamp("accepted_at"),
    activatedAt: timestamp("activated_at"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("uidx_enterprise_contract_version").on(t.reference, t.version),
    index("idx_enterprise_contracts_org").on(t.organizationId, t.status),
  ],
);

export type BillingQuote = typeof billingQuotes.$inferSelect;
export type ManagedUnitPricingVersion = typeof managedUnitPricingVersions.$inferSelect;
export type EnterpriseEnquiry = typeof enterpriseEnquiries.$inferSelect;
export type EnterpriseContract = typeof enterpriseContracts.$inferSelect;

export const ivyCostLedger = pgTable(
  "ivy_cost_ledger",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    workflowId: varchar("workflow_id"),
    workflowType: varchar("workflow_type", { length: 64 }),
    model: varchar("model", { length: 128 }),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    imageCount: integer("image_count"),
    externalToolCostMinor: integer("external_tool_cost_minor"),
    retries: integer("retries").notNull().default(0),
    outcome: varchar("outcome", { length: 32 }),
    humanReview: boolean("human_review").notNull().default(false),
    estimatedCostMinor: integer("estimated_cost_minor"),
    actualCostMinor: integer("actual_cost_minor"),
    /** Millionths of a pound: single AI calls and SMS segments cost well under a penny. */
    costMicros: bigint("cost_micros", { mode: "number" }),
    smsSegments: integer("sms_segments"),
    /** Unique per billable event so retries do not count cost twice. */
    sourceRef: varchar("source_ref", { length: 255 }),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    index("idx_ivy_cost_ledger_org_created").on(t.organizationId, t.createdAt),
    uniqueIndex("uidx_ivy_cost_ledger_source").on(t.sourceRef),
  ],
);

/** AI requests per company and overall for each day, and analyses per inspection. */
export const aiUsageCounters = pgTable(
  "ai_usage_counters",
  {
    scope: varchar("scope", { length: 160 }).notNull(),
    period: varchar("period", { length: 16 }).notNull(),
    used: integer("used").notNull().default(0),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.period] })],
);

export const billingReconciliationRuns = pgTable(
  "billing_reconciliation_runs",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    status: varchar("status", { length: 32 }).notNull().default("completed"),
    mismatchCount: integer("mismatch_count").notNull().default(0),
    findingsJson: jsonb("findings_json"),
    createdAt: timestamp("created_at").defaultNow(),
  },
);

export type BillingAddon = typeof billingAddons.$inferSelect;
export type BillingTopupPack = typeof billingTopupPacks.$inferSelect;
export type BillingSubscription = typeof billingSubscriptions.$inferSelect;
export type BillingOrgSettings = typeof billingOrgSettings.$inferSelect;

export const insertBillingPlanSchema = createInsertSchema(billingPlans).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertBillingPlan = z.infer<typeof insertBillingPlanSchema>;
