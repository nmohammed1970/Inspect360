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
import { organizations, users, adminUsers } from "./schema";

/** Platform feature flag + programme settings (key/value). */
export const partnerProgrammeConfig = pgTable("partner_programme_config", {
  key: varchar("key", { length: 128 }).primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const partnerPolicyVersions = pgTable("partner_policy_versions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  versionLabel: varchar("version_label", { length: 64 }).notNull(),
  effectiveFrom: timestamp("effective_from").notNull().defaultNow(),
  ownDiscountBps: integer("own_discount_bps").notNull().default(2000),
  influencerCommissionBps: integer("influencer_commission_bps").notNull().default(2000),
  minPayoutMinor: integer("min_payout_minor").notNull().default(2500),
  attributionDays: integer("attribution_days").notNull().default(90),
  annualAllocationMode: varchar("annual_allocation_mode", { length: 32 })
    .notNull()
    .default("monthly_over_term"),
  payoutCurrency: varchar("payout_currency", { length: 3 }).notNull().default("GBP"),
  eligiblePlanCodesJson: jsonb("eligible_plan_codes_json").$type<string[]>().notNull().default([]),
  allowDiscountStacking: boolean("allow_discount_stacking").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
});

export const partners = pgTable(
  "partners",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id")
      .notNull()
      .unique()
      .references(() => organizations.id),
    publicCode: varchar("public_code", { length: 64 }).notNull().unique(),
    legalName: varchar("legal_name", { length: 255 }).notNull(),
    displayName: varchar("display_name", { length: 255 }),
    email: varchar("email", { length: 255 }).notNull(),
    partnerType: varchar("partner_type", { length: 32 }).notNull().default("influencer"),
    // invited | pending | active | suspended | terminated
    status: varchar("status", { length: 32 }).notNull().default("invited"),
    countryCode: varchar("country_code", { length: 2 }).default("GB"),
    currency: varchar("currency", { length: 3 }).notNull().default("GBP"),
    website: text("website"),
    socialChannelsJson: jsonb("social_channels_json").$type<Record<string, string>>(),
    vatNumber: varchar("vat_number", { length: 64 }),
    vatRegistered: boolean("vat_registered").notNull().default(false),
    sponsorPartnerId: varchar("sponsor_partner_id"),
    policyVersionId: varchar("policy_version_id").references(() => partnerPolicyVersions.id),
    termsVersion: varchar("terms_version", { length: 64 }),
    termsAcceptedAt: timestamp("terms_accepted_at"),
    payoutVerified: boolean("payout_verified").notNull().default(false),
    payoutHold: boolean("payout_hold").notNull().default(false),
    // Encrypted/masked bank payload — store only last4 + provider token in v1 JSON
    bankDetailsJson: jsonb("bank_details_json").$type<{
      accountName?: string;
      sortCodeLast4?: string;
      accountLast4?: string;
      verifiedAt?: string;
    } | null>(),
    stripeCouponId: varchar("stripe_coupon_id", { length: 128 }),
    approvedByAdminId: varchar("approved_by_admin_id").references(() => adminUsers.id),
    approvedAt: timestamp("approved_at"),
    invitedAt: timestamp("invited_at").defaultNow(),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("idx_partners_status").on(t.status),
    index("idx_partners_sponsor").on(t.sponsorPartnerId),
  ],
);

export const partnerUsers = pgTable(
  "partner_users",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    partnerId: varchar("partner_id")
      .notNull()
      .references(() => partners.id),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id),
    // owner | finance
    role: varchar("role", { length: 32 }).notNull().default("owner"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [uniqueIndex("uq_partner_users").on(t.partnerId, t.userId)],
);

export const partnerInvites = pgTable("partner_invites", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  partnerId: varchar("partner_id")
    .notNull()
    .references(() => partners.id),
  tokenHash: varchar("token_hash", { length: 128 }).notNull().unique(),
  email: varchar("email", { length: 255 }).notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  consumedAt: timestamp("consumed_at"),
  createdByAdminId: varchar("created_by_admin_id").references(() => adminUsers.id),
  createdAt: timestamp("created_at").defaultNow(),
});

export const channelDeals = pgTable(
  "channel_deals",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    customerOrganizationId: varchar("customer_organization_id")
      .notNull()
      .references(() => organizations.id),
    channelPartnerId: varchar("channel_partner_id")
      .notNull()
      .references(() => partners.id),
    agreedRateBps: integer("agreed_rate_bps").notNull(),
    // monthly_arrears | quarterly | custom
    payoutSchedule: varchar("payout_schedule", { length: 32 }).notNull().default("monthly_arrears"),
    agreementReference: varchar("agreement_reference", { length: 128 }),
    // draft | approved | revoked
    approvalStatus: varchar("approval_status", { length: 32 }).notNull().default("draft"),
    effectiveFrom: timestamp("effective_from").notNull(),
    effectiveTo: timestamp("effective_to"),
    approvedByAdminId: varchar("approved_by_admin_id").references(() => adminUsers.id),
    approvedAt: timestamp("approved_at"),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("idx_channel_deals_customer").on(t.customerOrganizationId),
    index("idx_channel_deals_partner").on(t.channelPartnerId),
  ],
);

export const referralClicks = pgTable(
  "referral_clicks",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    partnerId: varchar("partner_id")
      .notNull()
      .references(() => partners.id),
    opaqueToken: varchar("opaque_token", { length: 64 }).notNull().unique(),
    partnerCode: varchar("partner_code", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    campaignMetaJson: jsonb("campaign_meta_json").$type<Record<string, string>>(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [index("idx_referral_clicks_partner").on(t.partnerId)],
);

export const referralAttributions = pgTable(
  "referral_attributions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    customerOrganizationId: varchar("customer_organization_id")
      .notNull()
      .unique()
      .references(() => organizations.id),
    partnerId: varchar("partner_id")
      .notNull()
      .references(() => partners.id),
    sourceClickId: varchar("source_click_id").references(() => referralClicks.id),
    sourceCode: varchar("source_code", { length: 64 }),
    // eligible | suppressed_channel | ineligible_existing | revoked
    eligibilityStatus: varchar("eligibility_status", { length: 32 }).notNull().default("eligible"),
    suppressedReason: text("suppressed_reason"),
    registeredAt: timestamp("registered_at").notNull().defaultNow(),
    lockedAt: timestamp("locked_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [index("idx_referral_attr_partner").on(t.partnerId)],
);

export const commissionLedger = pgTable(
  "commission_ledger",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    partnerId: varchar("partner_id")
      .notNull()
      .references(() => partners.id),
    customerOrganizationId: varchar("customer_organization_id")
      .notNull()
      .references(() => organizations.id),
    // channel | influencer
    sourceType: varchar("source_type", { length: 32 }).notNull(),
    channelDealId: varchar("channel_deal_id").references(() => channelDeals.id),
    policyVersionId: varchar("policy_version_id").references(() => partnerPolicyVersions.id),
    providerInvoiceId: varchar("provider_invoice_id", { length: 128 }),
    paymentRef: varchar("payment_ref", { length: 128 }),
    lineRef: varchar("line_ref", { length: 128 }),
    earningPeriodYm: varchar("earning_period_ym", { length: 7 }).notNull(),
    servicePeriodYm: varchar("service_period_ym", { length: 7 }),
    currency: varchar("currency", { length: 3 }).notNull().default("GBP"),
    eligibleAmountMinor: integer("eligible_amount_minor").notNull().default(0),
    rateBps: integer("rate_bps").notNull(),
    commissionMinor: integer("commission_minor").notNull(),
    // accrual | reversal | restore | adjustment
    entryType: varchar("entry_type", { length: 32 }).notNull().default("accrual"),
    sourceEconomicEventKey: varchar("source_economic_event_key", { length: 255 }).notNull(),
    originalEntryId: varchar("original_entry_id"),
    // open | held | allocated | paid | written_off
    allocationStatus: varchar("allocation_status", { length: 32 }).notNull().default("open"),
    payoutDueYm: varchar("payout_due_ym", { length: 7 }),
    payoutProofUrl: text("payout_proof_url"),
    payoutComment: text("payout_comment"),
    paidAt: timestamp("paid_at"),
    paidByAdminId: varchar("paid_by_admin_id").references(() => adminUsers.id),
    /** Approved for payment by one admin; a different admin marks it as paid. */
    payoutApprovedByAdminId: varchar("payout_approved_by_admin_id"),
    payoutApprovedAt: timestamp("payout_approved_at"),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_commission_source_key").on(t.sourceEconomicEventKey),
    index("idx_commission_partner_period").on(t.partnerId, t.earningPeriodYm),
    index("idx_commission_customer").on(t.customerOrganizationId),
  ],
);

export const payoutBatches = pgTable("payout_batches", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  periodYm: varchar("period_ym", { length: 7 }).notNull(),
  currency: varchar("currency", { length: 3 }).notNull().default("GBP"),
  // DRAFT | REVIEW | APPROVED | RELEASED | PARTIALLY_RECONCILED | RECONCILED | CANCELLED
  state: varchar("state", { length: 32 }).notNull().default("DRAFT"),
  totalNetMinor: integer("total_net_minor").notNull().default(0),
  createdByAdminId: varchar("created_by_admin_id").references(() => adminUsers.id),
  reviewedByAdminId: varchar("reviewed_by_admin_id").references(() => adminUsers.id),
  approvedByAdminId: varchar("approved_by_admin_id").references(() => adminUsers.id),
  exportChecksum: varchar("export_checksum", { length: 128 }),
  createdAt: timestamp("created_at").defaultNow(),
  approvedAt: timestamp("approved_at"),
  releasedAt: timestamp("released_at"),
});

export const payoutItems = pgTable(
  "payout_items",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    batchId: varchar("batch_id")
      .notNull()
      .references(() => payoutBatches.id),
    partnerId: varchar("partner_id")
      .notNull()
      .references(() => partners.id),
    netCommissionMinor: integer("net_commission_minor").notNull().default(0),
    vatMinor: integer("vat_minor").notNull().default(0),
    grossMinor: integer("gross_minor").notNull().default(0),
    // ELIGIBLE | HELD | APPROVED | IN_FLIGHT | PAID | FAILED | CARRIED_FORWARD
    paymentStatus: varchar("payment_status", { length: 32 }).notNull().default("ELIGIBLE"),
    bankTransactionRef: varchar("bank_transaction_ref", { length: 128 }),
    statementRef: varchar("statement_ref", { length: 128 }),
    createdAt: timestamp("created_at").defaultNow(),
    paidAt: timestamp("paid_at"),
  },
  (t) => [
    uniqueIndex("uq_payout_item_bank_ref").on(t.bankTransactionRef),
    index("idx_payout_items_batch").on(t.batchId),
  ],
);

export const payoutAllocations = pgTable(
  "payout_allocations",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    ledgerEntryId: varchar("ledger_entry_id")
      .notNull()
      .references(() => commissionLedger.id),
    payoutItemId: varchar("payout_item_id")
      .notNull()
      .references(() => payoutItems.id),
    allocatedMinor: integer("allocated_minor").notNull(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [uniqueIndex("uq_payout_alloc_ledger").on(t.ledgerEntryId)],
);

export const partnerAuditEvents = pgTable(
  "partner_audit_events",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    actorType: varchar("actor_type", { length: 32 }).notNull(),
    actorId: varchar("actor_id", { length: 128 }),
    partnerId: varchar("partner_id"),
    action: varchar("action", { length: 128 }).notNull(),
    entityType: varchar("entity_type", { length: 64 }),
    entityId: varchar("entity_id", { length: 128 }),
    beforeJson: jsonb("before_json"),
    afterJson: jsonb("after_json"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [index("idx_partner_audit_partner").on(t.partnerId)],
);

export const partnerAdminGrants = pgTable(
  "partner_admin_grants",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    adminUserId: varchar("admin_user_id")
      .notNull()
      .references(() => adminUsers.id),
    // partner_ops | finance_preparer | finance_approver | payment_releaser | partner_audit_readonly
    grantKey: varchar("grant_key", { length: 64 }).notNull(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [uniqueIndex("uq_partner_admin_grant").on(t.adminUserId, t.grantKey)],
);

/** Org-submitted applications to join the Partner Programme. */
export const partnerApplications = pgTable(
  "partner_applications",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id")
      .notNull()
      .references(() => organizations.id),
    applicantUserId: varchar("applicant_user_id")
      .notNull()
      .references(() => users.id),
    legalName: varchar("legal_name", { length: 255 }).notNull(),
    contactEmail: varchar("contact_email", { length: 255 }).notNull(),
    message: text("message"),
    // pending | accepted | rejected | withdrawn
    status: varchar("status", { length: 32 }).notNull().default("pending"),
    reviewedByAdminId: varchar("reviewed_by_admin_id").references(() => adminUsers.id),
    reviewedAt: timestamp("reviewed_at"),
    reviewNote: text("review_note"),
    partnerId: varchar("partner_id").references(() => partners.id),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("idx_partner_applications_status").on(t.status),
    index("idx_partner_applications_org").on(t.organizationId),
    uniqueIndex("uq_partner_applications_org_pending")
      .on(t.organizationId)
      .where(sql`${t.status} = 'pending'`),
  ],
);
