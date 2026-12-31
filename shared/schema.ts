import { sql } from 'drizzle-orm';
import {
  index,
  jsonb,
  pgTable,
  timestamp,
  varchar,
  text,
  integer,
  boolean,
  pgEnum,
  numeric,
  doublePrecision,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { relations } from "drizzle-orm";
import { MIN_PASSWORD_LENGTH } from "./passwordPolicy";

// Session storage table (required for Replit Auth)
export const sessions = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)],
);

// Enums
export const userRoleEnum = pgEnum("user_role", ["owner", "clerk", "compliance", "tenant", "contractor", "maintenance_admin"]);
export const inspectionStatusEnum = pgEnum("inspection_status", ["scheduled", "in_progress", "completed", "reviewed"]);
export const inspectionTypeEnum = pgEnum("inspection_type", ["check_in", "check_out", "hmo", "routine", "maintenance", "esg_sustainability_inspection", "fire_hazard_assessment", "maintenance_inspection", "damage", "emergency", "safety_compliance", "compliance_regulatory", "pre_purchase", "specialized"]);
export const complianceStatusEnum = pgEnum("compliance_status", ["current", "expiring_soon", "expired"]);
export const maintenanceStatusEnum = pgEnum("maintenance_status", ["open", "in_progress", "completed", "closed"]);
export const subscriptionStatusEnum = pgEnum("subscription_status", ["active", "inactive", "cancelled"]);
export const subscriptionLevelEnum = pgEnum("subscription_level", ["free", "starter", "professional", "enterprise", "freelancer", "btr", "pbsa", "housing_association", "council"]);
export const workOrderStatusEnum = pgEnum("work_order_status", [
  "pending_acceptance",
  "assigned",
  "in_progress",
  "waiting_parts",
  "completed",
  "rejected",
]);
export const workOrderCertificateExtractionStatusEnum = pgEnum("work_order_certificate_extraction_status", [
  "uploaded",
  "analysing",
  "needs_info",
  "ready_to_confirm",
  "added_to_compliance",
  "failed",
]);
export const floorPlanAnalysisStatusEnum = pgEnum("floor_plan_analysis_status", [
  "none",
  "uploading",
  "processing",
  "complete",
  "failed",
]);
export const assetConditionEnum = pgEnum("asset_condition", ["excellent", "good", "fair", "poor", "needs_replacement"]);
export const inspectionPointDataTypeEnum = pgEnum("inspection_point_data_type", ["text", "number", "checkbox", "photo", "rating"]);
export const conditionRatingEnum = pgEnum("condition_rating", ["excellent", "good", "fair", "poor", "not_applicable"]);
export const cleanlinessRatingEnum = pgEnum("cleanliness_rating", ["very_clean", "clean", "acceptable", "needs_cleaning", "not_applicable"]);
export const contactTypeEnum = pgEnum("contact_type", ["internal", "contractor", "lead", "company", "partner", "vendor", "tenant", "landlord", "other"]);
export const templateScopeEnum = pgEnum("template_scope", ["block", "property", "both"]);
export const fieldTypeEnum = pgEnum("field_type", ["short_text", "long_text", "number", "select", "multiselect", "boolean", "rating", "date", "time", "datetime", "photo", "photo_array", "video", "gps", "signature", "auto_inspection_date", "auto_inspector", "auto_address", "auto_tenant_names", "auto_bedroom_count", "auto_bathroom_count"]);
export const maintenanceSourceEnum = pgEnum("maintenance_source", [
  "manual",
  "inspection",
  "tenant_portal",
  "routine",
  "hmo_finding",
  "ivy",
]);
export const comparisonReportStatusEnum = pgEnum("comparison_report_status", ["draft", "under_review", "awaiting_signatures", "signed", "filed"]);
export const comparisonItemStatusEnum = pgEnum("comparison_item_status", ["pending", "reviewed", "disputed", "resolved", "waived"]);
export const currencyEnum = pgEnum("currency", ["GBP", "USD", "AED", "EUR"]);
export const planCodeEnum = pgEnum("plan_code", ["starter", "growth", "professional", "enterprise", "enterprise_plus", "freelancer", "btr", "pbsa", "housing_association", "council"]);
export const creditSourceEnum = pgEnum("credit_source", ["plan_inclusion", "topup", "admin_grant", "refund", "adjustment", "consumption", "expiry", "addon_pack"]);
export const topupStatusEnum = pgEnum("topup_status", ["pending", "paid", "failed", "refunded"]);
export const overrideTypeEnum = pgEnum("override_type", ["subscription", "module", "addon"]);
export const limitTypeEnum = pgEnum("limit_type", ["active_tenants", "work_orders", "disputes"]);
export const billingIntervalEnum = pgEnum("billing_interval", ["monthly", "annual"]);

// User storage table
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: varchar("username").unique().notNull(),
  password: varchar("password").notNull(),
  email: varchar("email").unique().notNull(),
  firstName: varchar("first_name"),
  lastName: varchar("last_name"),
  profileImageUrl: varchar("profile_image_url"),
  phone: varchar("phone"),
  address: jsonb("address").$type<{
    street?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    country?: string;
    formatted?: string;
  }>(),
  skills: text("skills").array(),
  qualifications: text("qualifications").array(),
  education: text("education"),
  certificateUrls: text("certificate_urls").array(),
  role: userRoleEnum("role").notNull().default("owner"),
  organizationId: varchar("organization_id"),
  isActive: boolean("is_active").notNull().default(true),
  onboardingCompleted: boolean("onboarding_completed").notNull().default(false),
  biometricEnabled: boolean("biometric_enabled").notNull().default(false),
  lastSeenAt: timestamp("last_seen_at"),
  resetToken: varchar("reset_token"),
  resetTokenExpiry: timestamp("reset_token_expiry"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  resetToken: true,
  resetTokenExpiry: true,
});

export const registerUserSchema = insertUserSchema.pick({
  password: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
}).extend({
  /** Company / organization display name → organizations.name (duplicates allowed). */
  companyName: z.string().trim().min(1, "Company name is required").max(160),
  /** Optional; ignored on register — server derives username from email + companyName. */
  username: z.string().optional(),
  firstName: z.string().trim().min(1, "First name is required").max(100),
  lastName: z.string().trim().min(1, "Last name is required").max(100),
  email: z.string().trim().email("Enter a valid email address"),
  countryCode: z.string().trim().length(2, "Country is required"), // ISO 3166-1 alpha-2
  password: z.string().min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`),
  /** Optional partner public code (also accepted via ?ref= / cookie). */
  referralCode: z.string().trim().max(64).optional().or(z.literal("")),
});

export const loginUserSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(1),
});

export type UpsertUser = typeof users.$inferInsert;
export type User = typeof users.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;
export type RegisterUser = z.infer<typeof registerUserSchema>;
export type LoginUser = z.infer<typeof loginUserSchema>;

// Admin Users (Platform administrators)
export const adminUsers = pgTable("admin_users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: varchar("email").unique().notNull(),
  password: varchar("password").notNull(),
  firstName: varchar("first_name").notNull(),
  lastName: varchar("last_name").notNull(),
  resetToken: varchar("reset_token"),
  resetTokenExpiry: timestamp("reset_token_expiry"),
  /** Billing prices, enterprise quotes and credit corrections. */
  canManagePricing: boolean("can_manage_pricing").notNull().default(false),
  /** Enterprise enquiries. */
  canManageSales: boolean("can_manage_sales").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertAdminUserSchema = createInsertSchema(adminUsers).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  resetToken: true,
  resetTokenExpiry: true,
  canManagePricing: true,
  canManageSales: true,
});

export const loginAdminSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(1),
});

export type AdminUser = typeof adminUsers.$inferSelect;
export type InsertAdminUser = z.infer<typeof insertAdminUserSchema>;
export type LoginAdmin = z.infer<typeof loginAdminSchema>;

// Organizations
export const organizations = pgTable("organizations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name").notNull(),
  ownerId: varchar("owner_id").notNull(),
  stripeCustomerId: varchar("stripe_customer_id"),
  subscriptionStatus: subscriptionStatusEnum("subscription_status").default("inactive"),
  subscriptionLevel: subscriptionLevelEnum("subscription_level").default("free"),
  countryCode: varchar("country_code", { length: 2 }).default("GB"), // ISO 3166-1 alpha-2
  currentPlanId: varchar("current_plan_id"),
  /** When true, Property/Block/Inspection/Comparison/Maintenance require an active trial or paid credits. Existing orgs stay false. */
  trialEnforced: boolean("trial_enforced").notNull().default(false),
  trialStartAt: timestamp("trial_start_at"),
  trialEndAt: timestamp("trial_end_at"),
  isActive: boolean("is_active").default(true),
  // creditsRemaining removed - now using credit_batches system
  includedInspectionsPerMonth: integer("included_inspections_per_month").default(0), // From subscription plan
  usedInspectionsThisMonth: integer("used_inspections_this_month").default(0), // Resets at billing cycle
  topupInspectionsBalance: integer("topup_inspections_balance").default(0), // Rolls over until used
  billingCycleResetAt: timestamp("billing_cycle_reset_at"), // When to reset monthly usage
  preferredCurrency: currencyEnum("preferred_currency").default("GBP"),
  defaultAiMaxWords: integer("default_ai_max_words").default(150), // Eco Admin default max word count
  defaultAiInstruction: text("default_ai_instruction"), // Eco Admin default AI instruction
  logoUrl: varchar("logo_url"), // White-label: Company logo URL
  trademarkUrl: varchar("trademark_url"), // White-label: Trademark/certification image for reports
  brandingName: varchar("branding_name"), // White-label: Display name for company
  brandingEmail: varchar("branding_email"), // White-label: Contact email
  brandingPhone: varchar("branding_phone"), // White-label: Contact phone
  brandingAddress: text("branding_address"), // White-label: Address for reports
  brandingWebsite: varchar("branding_website"), // White-label: Company website
  brandingPrimaryColor: varchar("branding_primary_color"), // White-label: Primary brand color (hex)
  /** Applied report PDF palette (primary/secondary/accent/background/…). */
  brandingReportPalette: jsonb("branding_report_palette").$type<{
    primary: string;
    secondary: string;
    accent: string;
    background: string;
    surface: string;
    text: string;
    mutedText: string;
    border: string;
    success?: string;
    warning?: string;
    danger?: string;
  }>(),
  /** Extraction/apply metadata for report brand palette. */
  brandingPaletteMeta: jsonb("branding_palette_meta").$type<{
    sourceUrl?: string | null;
    extractedAt?: string | null;
    extractionStatus?: string | null;
    appliedAt?: string | null;
  }>(),
  financeEmail: varchar("finance_email"), // Finance department email for liability reports
  autoRenewEnabled: boolean("auto_renew_enabled").default(false), // Auto-renew credits when low
  autoRenewBundleId: varchar("auto_renew_bundle_id"), // Which bundle to auto-purchase
  autoRenewThreshold: integer("auto_renew_threshold").default(10), // Trigger when credits drop below
  autoRenewLastRunAt: timestamp("auto_renew_last_run_at"), // Last auto-renewal execution
  autoRenewFailureCount: integer("auto_renew_failure_count").default(0), // Track consecutive failures
  comparisonAlertThreshold: integer("comparison_alert_threshold").default(20), // Percentage threshold for condition/cleanliness alerts in comparison reports
  tenantPortalCommunityEnabled: boolean("tenant_portal_community_enabled").default(true), // Enable/disable Community feature in tenant portal
  tenantPortalComparisonEnabled: boolean("tenant_portal_comparison_enabled").default(true), // Enable/disable Comparison Reports feature in tenant portal
  tenantPortalChatbotEnabled: boolean("tenant_portal_chatbot_enabled").default(true), // Enable/disable Chatbot feature in tenant portal
  tenantPortalMaintenanceEnabled: boolean("tenant_portal_maintenance_enabled").default(true), // Enable/disable Maintenance Request feature in tenant portal
  checkInApprovalPeriodDays: integer("check_in_approval_period_days").default(5), // Number of days tenants have to review and approve check-in inspections
  /** Company module toggles (Settings → Internal Modules). Default ON for existing orgs. */
  rentalsEnabled: boolean("rentals_enabled").notNull().default(true),
  tenanciesEnabled: boolean("tenancies_enabled").notNull().default(true),
  complianceEnabled: boolean("compliance_enabled").notNull().default(true),
  maintenanceEnabled: boolean("maintenance_enabled").notNull().default(true),
  /** HMO Compliance Intelligence — opt-in (default OFF). */
  hmoComplianceEnabled: boolean("hmo_compliance_enabled").notNull().default(false),
  /** Communications Hub — default ON (can be turned off in Internal Modules). */
  communicationsEnabled: boolean("communications_enabled").notNull().default(true),
  communicationsEmergencyGuidance: text("communications_emergency_guidance"),
  communicationsDefaultLanding: boolean("communications_default_landing").notNull().default(false),
  /** IVY AI operations employee — on by default; owners can disable. */
  ivyEnabled: boolean("ivy_enabled").notNull().default(true),
  /** Block Management V2 — opt-in portfolio / workspace (default OFF). */
  blockManagementEnabled: boolean("block_management_enabled").notNull().default(false),
  /** BM sub-surfaces (default OFF; require block_management). */
  bmPpmEnabled: boolean("bm_ppm_enabled").notNull().default(false),
  bmS20Enabled: boolean("bm_s20_enabled").notNull().default(false),
  bmFinanceImportEnabled: boolean("bm_finance_import_enabled").notNull().default(false),
  bmPortalsEnabled: boolean("bm_portals_enabled").notNull().default(false),
  /** External Inventory: stock control for stores (default OFF). */
  bmInventoryEnabled: boolean("bm_inventory_enabled").notNull().default(false),
  /** Org S20 applicability rules (thresholds/routes). Process control — not legal advice. */
  bmS20PolicyJson: jsonb("bm_s20_policy_json").$type<{
    worksThresholdPerLeaseholderGbp?: number;
    longTermAgreementThresholdGbpPerYear?: number;
    longTermAgreementMonths?: number;
    requireLegalReview?: boolean;
    requireNamedExceptionBasis?: boolean;
    notes?: string;
  } | null>(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertOrganizationSchema = createInsertSchema(organizations).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type Organization = typeof organizations.$inferSelect;
export type InsertOrganization = z.infer<typeof insertOrganizationSchema>;

/** Lightweight audit for trial create/extend and admin credit grants. Credit movements themselves stay on credit_ledger. */
export const entitlementEvents = pgTable("entitlement_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  eventType: varchar("event_type", { length: 40 }).notNull(),
  actorUserId: varchar("actor_user_id"),
  previousTrialEnd: timestamp("previous_trial_end"),
  newTrialEnd: timestamp("new_trial_end"),
  additionalDays: integer("additional_days"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_entitlement_events_org").on(table.organizationId, table.createdAt),
]);

export type EntitlementEvent = typeof entitlementEvents.$inferSelect;

/** Platform-wide admin settings. `default_trial_days` is the trial length for new organizations. */
export const platformSettings = pgTable("platform_settings", {
  key: varchar("key", { length: 80 }).primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export type PlatformSetting = typeof platformSettings.$inferSelect;

/** A user's request for more credits. Granting a row does not add credits. */
export const creditRequests = pgTable("credit_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  requestedByUserId: varchar("requested_by_user_id").notNull(),
  requesterName: varchar("requester_name").notNull(),
  requesterEmail: varchar("requester_email").notNull(),
  organizationName: varchar("organization_name").notNull(),
  creditsRequested: integer("credits_requested").notNull(), // property/unit count; admin chooses credits to grant
  contactPhone: varchar("contact_phone", { length: 50 }),
  message: text("message").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("REQUESTED"),
  emailStatus: varchar("email_status", { length: 20 }).notNull().default("pending"),
  emailError: text("email_error"),
  grantedAt: timestamp("granted_at"),
  grantedBy: varchar("granted_by"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_credit_requests_org").on(table.organizationId, table.createdAt),
  index("idx_credit_requests_user").on(table.requestedByUserId, table.createdAt),
  index("idx_credit_requests_status").on(table.status, table.createdAt),
]);

export type CreditRequest = typeof creditRequests.$inferSelect;

/** One row per organization expiry email. The unique key stops duplicate sends. */
export const entitlementNotificationLog = pgTable("entitlement_notification_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  notificationType: varchar("notification_type", { length: 40 }).notNull(),
  eventKey: varchar("event_key", { length: 40 }).notNull(),
  recipientEmail: varchar("recipient_email"),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  sentAt: timestamp("sent_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  uniqueIndex("entitlement_notification_log_event_uidx").on(
    table.organizationId,
    table.notificationType,
    table.eventKey,
  ),
  index("idx_entitlement_notification_log_status").on(table.status, table.updatedAt),
]);

export type EntitlementNotificationLog = typeof entitlementNotificationLog.$inferSelect;

// Organization Trademarks (Multiple trademark/certification images for reports)
export const organizationTrademarks = pgTable("organization_trademarks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  imageUrl: varchar("image_url").notNull(),
  displayOrder: integer("display_order").default(0),
  altText: varchar("alt_text"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertOrganizationTrademarkSchema = createInsertSchema(organizationTrademarks).omit({
  id: true,
  createdAt: true,
});
export type OrganizationTrademark = typeof organizationTrademarks.$inferSelect;
export type InsertOrganizationTrademark = z.infer<typeof insertOrganizationTrademarkSchema>;

// User Documents (profile-attached documents like certifications, licenses, etc.)
export const userDocuments = pgTable("user_documents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  organizationId: varchar("organization_id").notNull(),
  documentName: varchar("document_name").notNull(),
  documentType: varchar("document_type"), // e.g., "certification", "license", "id", "training", "other"
  fileUrl: varchar("file_url").notNull(),
  expiryDate: timestamp("expiry_date"),
  /** Set after the member has been emailed that this document expired. Cleared when a future expiry is saved. */
  expiryNotifiedAt: timestamp("expiry_notified_at"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertUserDocumentSchema = createInsertSchema(userDocuments).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type UserDocument = typeof userDocuments.$inferSelect;
export type InsertUserDocument = z.infer<typeof insertUserDocumentSchema>;

// Contacts (Internal team members and external contacts)
export const contacts = pgTable("contacts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  type: contactTypeEnum("type").notNull().default("other"),
  firstName: varchar("first_name").notNull(),
  lastName: varchar("last_name").notNull(),
  email: varchar("email"),
  phone: varchar("phone"),
  countryCode: varchar("country_code").default("+1"),
  companyName: varchar("company_name"),
  jobTitle: varchar("job_title"),
  address: text("address"),
  city: varchar("city"),
  state: varchar("state"),
  postalCode: varchar("postal_code"),
  country: varchar("country"),
  website: varchar("website"),
  notes: text("notes"),
  profileImageUrl: varchar("profile_image_url"),
  tags: text("tags").array(),
  linkedUserId: varchar("linked_user_id"),
  /** unverified | pending | approved | rejected | expired — contractor vetting for PPM/BM */
  vettingStatus: varchar("vetting_status").notNull().default("unverified"),
  insuranceExpiryDate: timestamp("insurance_expiry_date"),
  competencies: text("competencies").array().default(sql`'{}'::text[]`),
  /** Trade skills used when IVY auto-assigns a maintenance contractor to a work order. */
  skills: text("skills").array(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertContactSchema = createInsertSchema(contacts).omit({
  id: true,
  organizationId: true,
  createdAt: true,
  updatedAt: true,
});
export type Contact = typeof contacts.$inferSelect;
export type InsertContact = z.infer<typeof insertContactSchema>;

// Blocks (Buildings/Complexes)
export const blocks = pgTable("blocks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  name: varchar("name").notNull(),
  address: text("address").notNull(),
  notes: text("notes"),
  imageUrl: text("image_url"), // Block cover / exterior photo
  /** Assigned block manager (org user id). */
  managerUserId: varchar("manager_user_id"),
  /** e.g. residential, mixed_use, commercial. */
  useType: varchar("use_type"),
  /** e.g. active, mobilising, archived. */
  status: varchar("status"),
  storeys: integer("storeys"),
  /** Approximate building height in metres (optional; complements storeys). */
  heightMetres: numeric("height_metres", { precision: 8, scale: 2 }),
  uprn: varchar("uprn"),
  reference: varchar("reference"),
  managementStart: timestamp("management_start"),
  managementEnd: timestamp("management_end"),
  billingOffboardedAt: timestamp("billing_offboarded_at"),
  dutyholderNotes: text("dutyholder_notes"),
  emergencyContacts: jsonb("emergency_contacts").$type<
    Array<{ name?: string; role?: string; phone?: string; email?: string }>
  >(),
  /**
   * Assessed building-safety classification (e.g. standard|higher_risk|hrb).
   * Drives golden-thread applicability for building documents.
   */
  assessedBuildingClassification: varchar("assessed_building_classification"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertBlockSchema = createInsertSchema(blocks).omit({
  id: true,
  organizationId: true,
  billingOffboardedAt: true,
  createdAt: true,
  updatedAt: true,
});
export type Block = typeof blocks.$inferSelect;
export type InsertBlock = z.infer<typeof insertBlockSchema>;

/** API body for creating a block (optional metadata; dates coerced). */
export const createBlockBodySchema = z.object({
  name: z.string().min(1).max(255),
  address: z.string().min(1),
  notes: z.string().optional().nullable(),
  imageUrl: z.string().optional().nullable(),
  managerUserId: z.string().optional().nullable(),
  useType: z.string().max(64).optional().nullable(),
  status: z.string().max(64).optional().nullable(),
  storeys: z.number().int().min(0).max(200).optional().nullable(),
  heightMetres: z
    .union([z.string(), z.number()])
    .optional()
    .nullable()
    .transform((v) => {
      if (v === null || v === undefined || v === "") return null;
      const n = typeof v === "number" ? v : Number.parseFloat(v);
      return Number.isFinite(n) ? String(n) : null;
    }),
  uprn: z.string().max(64).optional().nullable(),
  reference: z.string().max(128).optional().nullable(),
  managementStart: z.preprocess(
    (v) => (v === "" || v === undefined ? null : v),
    z.coerce.date().nullable().optional(),
  ),
  managementEnd: z.preprocess(
    (v) => (v === "" || v === undefined ? null : v),
    z.coerce.date().nullable().optional(),
  ),
  dutyholderNotes: z.string().optional().nullable(),
  emergencyContacts: z
    .array(
      z.object({
        name: z.string().optional(),
        role: z.string().optional(),
        phone: z.string().optional(),
        email: z.string().optional(),
      }),
    )
    .optional()
    .nullable(),
  assessedBuildingClassification: z.string().max(64).optional().nullable(),
});

// Properties (Buildings/Locations)
// Properties can optionally belong to blocks for organizational hierarchy
export const properties = pgTable("properties", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  blockId: varchar("block_id"), // Optional: properties can be grouped into blocks
  name: varchar("name").notNull(),
  address: text("address").notNull(),
  propertyType: varchar("property_type"), // Property type: apartment, house, studio, etc.
  imageUrl: text("image_url"), // Property image URL
  sqft: integer("sqft"), // Property area in square feet (for cost estimation)
  landlordContactId: varchar("landlord_contact_id"),
  fixfloPropertyId: varchar("fixflo_property_id"), // Fixflo external property/asset ID
  fixfloSyncedAt: timestamp("fixflo_synced_at"), // Last successful sync timestamp
  /** Property layout — source of truth for new inspection room generation (1–30). */
  bedrooms: integer("bedrooms").notNull().default(1),
  kitchens: integer("kitchens").notNull().default(1),
  bathrooms: integer("bathrooms").notNull().default(1),
  livingRooms: integer("living_rooms").notNull().default(1),
  floorPlanUrl: text("floor_plan_url"),
  floorPlanMimeType: varchar("floor_plan_mime_type", { length: 128 }),
  floorPlanFileName: varchar("floor_plan_file_name", { length: 512 }),
  floorPlanUploadedAt: timestamp("floor_plan_uploaded_at"),
  floorPlanAnalysisStatus: floorPlanAnalysisStatusEnum("floor_plan_analysis_status")
    .notNull()
    .default("none"),
  floorPlanAnalysisJson: jsonb("floor_plan_analysis_json"),
  floorPlanAnalysedAt: timestamp("floor_plan_analysed_at"),
  /** HMO setup: HMO | NOT_HMO | UNSURE | null (unset). */
  hmoClassification: varchar("hmo_classification", { length: 32 }),
  /** Billing classification. Written only by the billing service, never by property forms. */
  billingManagementLevel: varchar("billing_management_level", { length: 32 }),
  billingLetMode: varchar("billing_let_mode", { length: 32 }),
  billingLettableUnits: integer("billing_lettable_units"),
  billingInspectionOnly: boolean("billing_inspection_only").default(false),
  billingOffboardedAt: timestamp("billing_offboarded_at"),
  billingOfflineRetained: boolean("billing_offline_retained").default(false),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const roomCountFieldSchema = z.coerce.number().int().min(1).max(30);
export const hmoClassificationSchema = z
  .enum(["HMO", "NOT_HMO", "UNSURE"])
  .nullable()
  .optional();

export const insertPropertySchema = createInsertSchema(properties).omit({
  billingManagementLevel: true,
  billingLetMode: true,
  billingLettableUnits: true,
  billingInspectionOnly: true,
  billingOffboardedAt: true,
  billingOfflineRetained: true,
  id: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  bedrooms: roomCountFieldSchema.optional(),
  kitchens: roomCountFieldSchema.optional(),
  bathrooms: roomCountFieldSchema.optional(),
  livingRooms: roomCountFieldSchema.optional(),
  hmoClassification: hmoClassificationSchema,
});
export type Property = typeof properties.$inferSelect;
export type InsertProperty = z.infer<typeof insertPropertySchema>;

/** Org-scoped room/area categories (Bedroom, Garden, custom, …). */
export const organizationRoomCategories = pgTable(
  "organization_room_categories",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    nameNormalized: varchar("name_normalized", { length: 120 }).notNull(),
    slug: varchar("slug", { length: 80 }).notNull(),
    isSystem: boolean("is_system").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [
    uniqueIndex("organization_room_categories_org_name_uq").on(
      table.organizationId,
      table.nameNormalized,
    ),
    index("organization_room_categories_org_idx").on(table.organizationId),
  ],
);

export const insertOrganizationRoomCategorySchema = createInsertSchema(
  organizationRoomCategories,
).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type OrganizationRoomCategory = typeof organizationRoomCategories.$inferSelect;
export type InsertOrganizationRoomCategory = z.infer<
  typeof insertOrganizationRoomCategorySchema
>;

/** Individual rooms/areas on a property with optional dimensions (mm). */
export const propertyRooms = pgTable(
  "property_rooms",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    propertyId: varchar("property_id").notNull(),
    categoryId: varchar("category_id").notNull(),
    name: varchar("name", { length: 160 }).notNull(),
    widthMm: integer("width_mm"),
    lengthMm: integer("length_mm"),
    ceilingHeightMm: integer("ceiling_height_mm"),
    sortOrder: integer("sort_order").notNull().default(0),
    source: varchar("source", { length: 20 }).notNull().default("manual"),
    aiConfidence: varchar("ai_confidence", { length: 20 }),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [
    index("property_rooms_property_sort_idx").on(table.propertyId, table.sortOrder),
    index("property_rooms_org_idx").on(table.organizationId),
    index("property_rooms_category_idx").on(table.categoryId),
  ],
);

export const propertyRoomInputSchema = z.object({
  id: z.string().optional(),
  categoryId: z.string().min(1),
  name: z.string().trim().min(1).max(160),
  widthMm: z.number().int().positive().nullable().optional(),
  lengthMm: z.number().int().positive().nullable().optional(),
  ceilingHeightMm: z.number().int().positive().nullable().optional(),
  sortOrder: z.number().int().min(0).optional(),
  source: z.enum(["manual", "ai"]).optional(),
  aiConfidence: z.enum(["high", "medium", "low"]).nullable().optional(),
});

export const putPropertyRoomsSchema = z.object({
  rooms: z.array(propertyRoomInputSchema).max(80),
});

export type PropertyRoom = typeof propertyRooms.$inferSelect;
export type PropertyRoomInput = z.infer<typeof propertyRoomInputSchema>;

// Tenant Assignments (tracks which tenant is assigned to which property)
export const tenantAssignments = pgTable("tenant_assignments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  tenantId: varchar("tenant_id").notNull(), // References users.id where role='tenant'
  propertyId: varchar("property_id").notNull(), // References properties.id
  leaseStartDate: timestamp("lease_start_date"),
  leaseEndDate: timestamp("lease_end_date"),
  monthlyRent: numeric("monthly_rent", { precision: 10, scale: 2 }),
  depositAmount: numeric("deposit_amount", { precision: 10, scale: 2 }),
  notes: text("notes"),
  isActive: boolean("is_active").notNull().default(true),
  // Next of Kin Information
  nextOfKinName: varchar("next_of_kin_name", { length: 255 }),
  nextOfKinPhone: varchar("next_of_kin_phone", { length: 50 }),
  nextOfKinEmail: varchar("next_of_kin_email", { length: 255 }),
  nextOfKinRelationship: varchar("next_of_kin_relationship", { length: 100 }),
  // Tenant Portal Access
  hasPortalAccess: boolean("has_portal_access").notNull().default(true),
  /** Day of month rent is due (1–28). Used to generate rent periods. */
  rentDueDay: integer("rent_due_day").notNull().default(1),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertTenantAssignmentSchema = createInsertSchema(tenantAssignments).omit({
  id: true,
  organizationId: true,
  createdAt: true,
  updatedAt: true,
});
export const updateTenantAssignmentSchema = insertTenantAssignmentSchema.partial();
export type TenantAssignment = typeof tenantAssignments.$inferSelect;
export type InsertTenantAssignment = z.infer<typeof insertTenantAssignmentSchema>;

// --- Property finance (deposit / rent / expenses) ---

export const propertyDepositStatusEnum = pgEnum("property_deposit_status", [
  "held",
  "partially_returned",
  "returned",
  "deducted",
]);

export const propertyDeposits = pgTable("property_deposits", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  propertyId: varchar("property_id").notNull(),
  tenantAssignmentId: varchar("tenant_assignment_id").notNull(),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 3 }).notNull().default("GBP"),
  receivedDate: timestamp("received_date"),
  paymentMethod: varchar("payment_method", { length: 40 }),
  status: propertyDepositStatusEnum("status").notNull().default("held"),
  returnedAmount: numeric("returned_amount", { precision: 12, scale: 2 }),
  deductedAmount: numeric("deducted_amount", { precision: 12, scale: 2 }),
  deductionReason: text("deduction_reason"),
  notes: text("notes"),
  receiptUrl: text("receipt_url"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_property_deposits_org_property").on(table.organizationId, table.propertyId),
  index("idx_property_deposits_assignment").on(table.tenantAssignmentId),
]);

export const insertPropertyDepositSchema = createInsertSchema(propertyDeposits).omit({
  id: true,
  organizationId: true,
  createdAt: true,
  updatedAt: true,
});
export type PropertyDeposit = typeof propertyDeposits.$inferSelect;
export type InsertPropertyDeposit = z.infer<typeof insertPropertyDepositSchema>;

export const rentPeriodStatusEnum = pgEnum("rent_period_status", [
  "due",
  "partial",
  "collected",
  "waived",
]);

export const rentPeriods = pgTable("rent_periods", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  propertyId: varchar("property_id").notNull(),
  tenantAssignmentId: varchar("tenant_assignment_id").notNull(),
  periodStart: timestamp("period_start").notNull(),
  periodEnd: timestamp("period_end").notNull(),
  dueDate: timestamp("due_date").notNull(),
  amountDue: numeric("amount_due", { precision: 12, scale: 2 }).notNull(),
  amountPaid: numeric("amount_paid", { precision: 12, scale: 2 }).notNull().default("0"),
  currency: varchar("currency", { length: 3 }).notNull().default("GBP"),
  status: rentPeriodStatusEnum("status").notNull().default("due"),
  collectedAt: timestamp("collected_at"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_rent_periods_org_property").on(table.organizationId, table.propertyId),
  index("idx_rent_periods_assignment").on(table.tenantAssignmentId),
  index("idx_rent_periods_due").on(table.dueDate, table.status),
  uniqueIndex("rent_periods_assignment_start_uidx").on(table.tenantAssignmentId, table.periodStart),
]);

export type RentPeriod = typeof rentPeriods.$inferSelect;

export const propertyExpenseCategoryEnum = pgEnum("property_expense_category", [
  "appliance",
  "repair",
  "furnishing",
  "utilities",
  "insurance",
  "other",
]);

export const propertyExpenses = pgTable("property_expenses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  propertyId: varchar("property_id").notNull(),
  description: text("description").notNull(),
  category: propertyExpenseCategoryEnum("category").notNull().default("other"),
  expenseDate: timestamp("expense_date").notNull(),
  supplier: varchar("supplier", { length: 255 }),
  supplierContact: varchar("supplier_contact", { length: 255 }),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 3 }).notNull().default("GBP"),
  warrantyExpiry: timestamp("warranty_expiry"),
  warrantyNotes: text("warranty_notes"),
  photoUrl: text("photo_url"),
  receiptUrl: text("receipt_url"),
  assetInventoryId: varchar("asset_inventory_id"),
  notes: text("notes"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_property_expenses_org_property").on(table.organizationId, table.propertyId),
]);

export const insertPropertyExpenseSchema = createInsertSchema(propertyExpenses).omit({
  id: true,
  organizationId: true,
  createdAt: true,
  updatedAt: true,
});
export type PropertyExpense = typeof propertyExpenses.$inferSelect;
export type InsertPropertyExpense = z.infer<typeof insertPropertyExpenseSchema>;

export const organizationRentSettings = pgTable("organization_rent_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull().unique(),
  enabled: boolean("enabled").notNull().default(false),
  daysBeforeDue1: integer("days_before_due_1").notNull().default(10),
  daysBeforeDue2: integer("days_before_due_2").notNull().default(5),
  daysBeforeDue3: integer("days_before_due_3").notNull().default(2),
  reminder1Subject: text("reminder1_subject"),
  reminder1Body: text("reminder1_body"),
  reminder2Subject: text("reminder2_subject"),
  reminder2Body: text("reminder2_body"),
  reminder3Subject: text("reminder3_subject"),
  reminder3Body: text("reminder3_body"),
  overdueSubject: text("overdue_subject"),
  overdueBody: text("overdue_body"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export type OrganizationRentSettings = typeof organizationRentSettings.$inferSelect;

export const rentReminderLog = pgTable("rent_reminder_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  rentPeriodId: varchar("rent_period_id").notNull(),
  reminderType: varchar("reminder_type", { length: 40 }).notNull(),
  scheduledForDate: varchar("scheduled_for_date", { length: 40 }).notNull(),
  trigger: varchar("trigger", { length: 20 }).notNull().default("scheduled"),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  recipientEmail: varchar("recipient_email"),
  lastError: text("last_error"),
  sentAt: timestamp("sent_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  uniqueIndex("rent_reminder_log_claim_uidx").on(
    table.rentPeriodId,
    table.reminderType,
    table.scheduledForDate,
    table.trigger,
  ),
  index("idx_rent_reminder_log_org").on(table.organizationId, table.createdAt),
]);

export type RentReminderLog = typeof rentReminderLog.$inferSelect;

// Tenant Assignment Tags (many-to-many relationship)
export const tenantAssignmentTags = pgTable("tenant_assignment_tags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantAssignmentId: varchar("tenant_assignment_id").notNull(),
  tagId: varchar("tag_id").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export type TenantAssignmentTag = typeof tenantAssignmentTags.$inferSelect;

// Tenancy Attachments (documents related to tenant assignments)
export const tenancyAttachments = pgTable("tenancy_attachments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantAssignmentId: varchar("tenant_assignment_id").notNull(),
  organizationId: varchar("organization_id").notNull(),
  fileName: varchar("file_name", { length: 255 }).notNull(),
  fileUrl: text("file_url").notNull(),
  fileType: varchar("file_type", { length: 100 }), // e.g., "application/pdf", "image/png"
  fileSize: integer("file_size"), // Size in bytes
  description: text("description"),
  uploadedBy: varchar("uploaded_by"), // References users.id
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertTenancyAttachmentSchema = createInsertSchema(tenancyAttachments).omit({
  id: true,
  organizationId: true,
  createdAt: true,
  updatedAt: true,
});
export type TenancyAttachment = typeof tenancyAttachments.$inferSelect;
export type InsertTenancyAttachment = z.infer<typeof insertTenancyAttachmentSchema>;

// Inspection Categories
export const inspectionCategories = pgTable("inspection_categories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  name: varchar("name").notNull(),
  description: text("description"),
  sortOrder: integer("sort_order").default(0),
  isDefault: boolean("is_default").default(false),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertInspectionCategorySchema = createInsertSchema(inspectionCategories).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InspectionCategory = typeof inspectionCategories.$inferSelect;
export type InsertInspectionCategory = z.infer<typeof insertInspectionCategorySchema>;

// Template Categories (optional grouping for templates)
export const templateCategories = pgTable("template_categories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  name: varchar("name").notNull(),
  description: text("description"),
  color: varchar("color").default("#5AB5E8"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertTemplateCategorySchema = createInsertSchema(templateCategories).omit({
  id: true,
  createdAt: true,
});
export type TemplateCategory = typeof templateCategories.$inferSelect;
export type InsertTemplateCategory = z.infer<typeof insertTemplateCategorySchema>;

/** Shared report PDF section config used by org + platform inspection templates. */
export type InspectionTemplateReportConfig = {
  showCover: boolean;
  showContentsPage: boolean;
  showFloorPlan?: boolean;
  showTradeMarks: boolean;
  showGlossary: boolean;
  showMaintenanceLog: boolean;
  showInspection: boolean;
  showInventory: boolean;
  showTermsConditions: boolean;
  showClosingSection: boolean;
  /** Order of built-in report sections in generated PDFs / report views. */
  sectionOrder?: Array<
    | "cover"
    | "contents"
    | "floorPlan"
    | "tradeMarks"
    | "glossary"
    | "maintenanceLog"
    | "inspection"
    | "inventory"
    | "termsConditions"
    | "closing"
  >;
  coverPageTitle?: string;
  coverPageSubtitle?: string;
  termsConditionsText?: string;
  closingSectionTitle?: string;
  closingSectionText?: string;
  customSections?: Array<{
    id: string;
    title: string;
    content: string;
    sortOrder: number;
    placement: "before_inspection" | "after_inspection" | "before_closing";
  }>;
};

// Platform (built-in) inspection template catalog — global across all organizations
export const platformInspectionTemplates = pgTable("platform_inspection_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name").notNull(),
  description: text("description"),
  scope: templateScopeEnum("scope").notNull().default("property"),
  version: integer("version").notNull().default(1),
  isActive: boolean("is_active").default(true),
  structureJson: jsonb("structure_json").notNull(),
  aiMaxWords: integer("ai_max_words").default(150),
  aiInstruction: text("ai_instruction"),
  aiIncludeRecommendedActions: boolean("ai_include_recommended_actions").default(false),
  aiIncludeMaintenanceIssues: boolean("ai_include_maintenance_issues").default(false),
  reportConfig: jsonb("report_config").$type<InspectionTemplateReportConfig>(),
  createdByAdminId: varchar("created_by_admin_id"),
  sourceOrganizationId: varchar("source_organization_id"),
  sourceTemplateId: varchar("source_template_id"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  uniqueIndex("platform_inspection_templates_name_scope_uidx").on(table.name, table.scope),
]);

export const insertPlatformInspectionTemplateSchema = createInsertSchema(platformInspectionTemplates).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type PlatformInspectionTemplate = typeof platformInspectionTemplates.$inferSelect;
export type InsertPlatformInspectionTemplate = z.infer<typeof insertPlatformInspectionTemplateSchema>;

// Inspection Templates (JSON-based flexible structure)
export const inspectionTemplates = pgTable("inspection_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  name: varchar("name").notNull(),
  description: text("description"),
  scope: templateScopeEnum("scope").notNull().default("property"),
  version: integer("version").notNull().default(1),
  parentTemplateId: varchar("parent_template_id"), // Links to parent template for versioning
  isActive: boolean("is_active").default(true),
  /** When true, inspections created from this template appear under HMO Evidence. */
  isHmoTemplate: boolean("is_hmo_template").default(false),
  structureJson: jsonb("structure_json").notNull(), // Full template schema with sections/fields
  categoryId: varchar("category_id"), // Optional link to template_categories
  aiMaxWords: integer("ai_max_words").default(150), // Max word count for AI analysis output
  aiInstruction: text("ai_instruction"), // Custom AI instruction/prompt for this template
  /** When true, InspectAI includes a Recommended Actions section. Default off. */
  aiIncludeRecommendedActions: boolean("ai_include_recommended_actions").default(false),
  /** When true, InspectAI includes a Maintenance Issues section. Default off. */
  aiIncludeMaintenanceIssues: boolean("ai_include_maintenance_issues").default(false),
  reportConfig: jsonb("report_config").$type<InspectionTemplateReportConfig>(),
  /** Optional org completion checklist attached to this template (snapshotted onto inspections). */
  completionChecklistId: varchar("completion_checklist_id"),
  /** When set, this org template was seeded/copied from the platform built-in catalog. */
  platformTemplateId: varchar("platform_template_id"),
  createdBy: varchar("created_by").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("inspection_templates_platform_template_id_idx").on(table.platformTemplateId),
]);

export const insertInspectionTemplateSchema = createInsertSchema(inspectionTemplates).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InspectionTemplate = typeof inspectionTemplates.$inferSelect;
export type InsertInspectionTemplate = z.infer<typeof insertInspectionTemplateSchema>;

// Template Inventory Links (bind templates to inventory templates)
export const templateInventoryLinks = pgTable("template_inventory_links", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  templateId: varchar("template_id").notNull(),
  inventoryTemplateId: varchar("inventory_template_id").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("template_inventory_links_template_id_idx").on(table.templateId),
]);

export const insertTemplateInventoryLinkSchema = createInsertSchema(templateInventoryLinks).omit({
  id: true,
  createdAt: true,
});
export type TemplateInventoryLink = typeof templateInventoryLinks.$inferSelect;
export type InsertTemplateInventoryLink = z.infer<typeof insertTemplateInventoryLinkSchema>;

// Inspection Template Points (the items to inspect within a template)
export const inspectionTemplatePoints = pgTable("inspection_template_points", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  templateId: varchar("template_id").notNull(),
  categoryId: varchar("category_id"), // Link to inspection_categories
  name: varchar("name").notNull(), // e.g., "Kitchen Sink", "Living Room Walls"
  description: text("description"),
  dataType: inspectionPointDataTypeEnum("data_type").notNull().default("text"),
  requiresConditionRating: boolean("requires_condition_rating").default(true),
  requiresCleanlinessRating: boolean("requires_cleanliness_rating").default(true),
  requiresPhoto: boolean("requires_photo").default(false),
  sortOrder: integer("sort_order").default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertInspectionTemplatePointSchema = createInsertSchema(inspectionTemplatePoints).omit({
  id: true,
  createdAt: true,
});
export type InspectionTemplatePoint = typeof inspectionTemplatePoints.$inferSelect;
export type InsertInspectionTemplatePoint = z.infer<typeof insertInspectionTemplatePointSchema>;

export type CompletionChecklistPhotoEvidence = "none" | "optional" | "required";

export type CompletionChecklistItem = {
  id: string;
  label: string;
  type: "checkbox" | "text" | "photo";
  required?: boolean;
  helpText?: string;
  /** Photo proof on checkbox/text steps. Ignored for type "photo". */
  photoEvidence?: CompletionChecklistPhotoEvidence;
};

export type CompletionChecklistSnapshot = {
  id: string;
  name: string;
  version: number;
  items: CompletionChecklistItem[];
};

/** Org-level completion checklist masters (attached to inspection templates). */
export const completionChecklists = pgTable("completion_checklists", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  name: varchar("name").notNull(),
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
  version: integer("version").notNull().default(1),
  itemsJson: jsonb("items_json").$type<CompletionChecklistItem[]>().notNull().default([]),
  createdBy: varchar("created_by").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("completion_checklists_organization_id_idx").on(table.organizationId),
]);

export const insertCompletionChecklistSchema = createInsertSchema(completionChecklists).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type CompletionChecklist = typeof completionChecklists.$inferSelect;
export type InsertCompletionChecklist = z.infer<typeof insertCompletionChecklistSchema>;

/** Per-inspection answers for snapshotted checklist items. */
export const completionChecklistResponses = pgTable("completion_checklist_responses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  inspectionId: varchar("inspection_id").notNull(),
  itemId: varchar("item_id").notNull(),
  valueJson: jsonb("value_json"),
  photoUrls: text("photo_urls").array().default([]),
  updatedBy: varchar("updated_by"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("completion_checklist_responses_inspection_id_idx").on(table.inspectionId),
  uniqueIndex("completion_checklist_responses_insp_item_uidx").on(table.inspectionId, table.itemId),
]);

export const insertCompletionChecklistResponseSchema = createInsertSchema(completionChecklistResponses).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type CompletionChecklistResponse = typeof completionChecklistResponses.$inferSelect;
export type InsertCompletionChecklistResponse = z.infer<typeof insertCompletionChecklistResponseSchema>;

// Inspections (can be on blocks OR properties)
export const inspections = pgTable("inspections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  templateId: varchar("template_id"), // Link to inspection template (optional for backward compatibility)
  templateVersion: integer("template_version"), // Snapshot of template version used
  templateSnapshotJson: jsonb("template_snapshot_json"), // Copy of template structure at inspection start
  inventorySnapshotJson: jsonb("inventory_snapshot_json"), // Copy of inventory layout at inspection start
  /** Snapshot of property room counts at create time (new inspections only; never rewritten). */
  propertyRoomCountsSnapshot: jsonb("property_room_counts_snapshot"),
  // Inspection can be on either a block or a property (at least one must be set)
  blockId: varchar("block_id"),
  propertyId: varchar("property_id"),
  /** Tenant user id selected at create (optional; scopes General Info Tenant Name). */
  tenantId: varchar("tenant_id"),
  /** Nullable so hard-deleted team members can be unassigned from past inspections. */
  inspectorId: varchar("inspector_id"),
  type: inspectionTypeEnum("type").notNull(),
  status: inspectionStatusEnum("status").notNull().default("scheduled"),
  scheduledDate: timestamp("scheduled_date"),
  startedAt: timestamp("started_at"), // When inspector begins capture
  completedDate: timestamp("completed_date"),
  submittedAt: timestamp("submitted_at"), // When inspector submits
  notes: text("notes"),
  // AI Analysis tracking for full-report analysis
  aiAnalysisStatus: varchar("ai_analysis_status").default("idle"), // idle, processing, completed, failed
  aiAnalysisProgress: integer("ai_analysis_progress").default(0), // Number of fields processed
  aiAnalysisTotalFields: integer("ai_analysis_total_fields").default(0), // Total fields with photos
  aiAnalysisError: text("ai_analysis_error"), // Error message if failed
  aiAnalysisDonePoints: text("ai_analysis_done_points").array(), // Points an interrupted analysis does not repeat
  aiPendingNotes: text("ai_pending_notes").array(), // AI text for one point, until it is saved into that point's note
  // Tenant approval tracking (for check-in inspections)
  tenantApprovalStatus: varchar("tenant_approval_status"), // null, pending, signed (legacy: approved, disputed, expired)
  tenantApprovalDeadline: timestamp("tenant_approval_deadline"), // Legacy deadline; unused for sign-to-complete flow
  tenantApprovedAt: timestamp("tenant_approved_at"), // When tenant signed/approved
  tenantApprovedBy: varchar("tenant_approved_by"), // Tenant user ID who signed/approved
  tenantComments: text("tenant_comments"), // Tenant comments
  // Credit tracking
  creditsConsumed: integer("credits_consumed"), // Total credits consumed for this inspection
  imagesCount: integer("images_count"), // Total images in inspection (for audit)
  extensiveInspectionTypeId: varchar("extensive_inspection_type_id"), // Link to extensive_inspection_config if this is an extensive inspection
  /** Master checklist id at create time (optional). */
  completionChecklistId: varchar("completion_checklist_id"),
  /** Frozen checklist copy so master edits do not change filled jobs. */
  completionChecklistSnapshotJson: jsonb("completion_checklist_snapshot_json").$type<{
    id: string;
    name: string;
    version: number;
    items: Array<{
      id: string;
      label: string;
      type: "checkbox" | "text" | "photo";
      required?: boolean;
      helpText?: string;
      photoEvidence?: "none" | "optional" | "required";
    }>;
  }>(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("inspections_organization_id_idx").on(table.organizationId),
  index("inspections_tenant_id_idx").on(table.tenantId),
]);

export const insertInspectionSchema = createInsertSchema(inspections).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}).refine(
  (data) => data.blockId || data.propertyId,
  { message: "Either blockId or propertyId must be provided" }
);
export type Inspection = typeof inspections.$inferSelect;
export type InsertInspection = z.infer<typeof insertInspectionSchema>;

// Inspection Items (Photos and condition ratings)
export const inspectionItems = pgTable("inspection_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  inspectionId: varchar("inspection_id").notNull(),
  categoryId: varchar("category_id"), // Optional: reference to inspection_categories
  category: varchar("category").notNull(), // e.g., "Kitchen", "Bathroom", "Living Room" (for backward compat)
  itemName: varchar("item_name").notNull(), // e.g., "Walls", "Floors", "Appliances"
  photoUrl: text("photo_url"),
  conditionRating: integer("condition_rating"), // 1-5 slider
  notes: text("notes"),
  aiAnalysis: text("ai_analysis"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertInspectionItemSchema = createInsertSchema(inspectionItems).omit({
  id: true,
  createdAt: true,
});
export type InspectionItem = typeof inspectionItems.$inferSelect;
export type InsertInspectionItem = z.infer<typeof insertInspectionItemSchema>;

// Inspection Responses (for template-based inspections)
export const inspectionResponses = pgTable("inspection_responses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  inspectionId: varchar("inspection_id").notNull(),
  templatePointId: varchar("template_point_id").notNull(), // Links to inspection_template_points
  assetInventoryId: varchar("asset_inventory_id"), // Optional: link to asset being inspected
  conditionRating: conditionRatingEnum("condition_rating"),
  cleanlinessRating: cleanlinessRatingEnum("cleanliness_rating"),
  textValue: text("text_value"), // For text data type
  numberValue: integer("number_value"), // For number data type
  checkboxValue: boolean("checkbox_value"), // For checkbox data type
  photoUrl: text("photo_url"), // For photo data type
  notes: text("notes"),
  aiAnalysis: text("ai_analysis"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertInspectionResponseSchema = createInsertSchema(inspectionResponses).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InspectionResponse = typeof inspectionResponses.$inferSelect;
export type InsertInspectionResponse = z.infer<typeof insertInspectionResponseSchema>;

// Inspection Entries (new flexible JSON-based system for template inspections)
export const inspectionEntries = pgTable("inspection_entries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  inspectionId: varchar("inspection_id").notNull(),
  sectionRef: text("section_ref").notNull(), // Path to section in template (e.g., "Bedrooms/Bedroom 1")
  itemRef: text("item_ref"), // Path to item if inventory-based (e.g., "Bedrooms/Bedroom 1/Wardrobe")
  fieldKey: varchar("field_key").notNull(), // Field identifier from template
  fieldType: fieldTypeEnum("field_type").notNull(),
  valueJson: jsonb("value_json"), // Flexible value storage (text, number, boolean, array, etc.)
  note: text("note"),
  photos: text("photos").array(), // Array of photo URLs
  videos: text("videos").array(), // Array of video URLs
  maintenanceFlag: boolean("maintenance_flag").default(false),
  markedForReview: boolean("marked_for_review").default(false), // For comparison report generation
  assetInventoryId: varchar("asset_inventory_id"), // Link to asset for depreciation calculation
  defectsJson: jsonb("defects_json"), // Array of defect tags/types
  offlineId: varchar("offline_id").unique(), // For offline sync reconciliation (unique for idempotency)
  aiNoteStatus: varchar("ai_note_status", { length: 16 }).$type<"unreviewed" | "reviewed">(), // Set by the server when the note holds AI text
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("inspection_entries_inspection_id_idx").on(table.inspectionId),
  index("inspection_entries_offline_id_idx").on(table.offlineId),
]);

export const insertInspectionEntrySchema = createInsertSchema(inspectionEntries).omit({
  id: true,
  aiNoteStatus: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  fieldType: z.enum(["short_text", "long_text", "number", "select", "multiselect", "boolean", "rating", "date", "time", "datetime", "photo", "photo_array", "video", "gps", "signature", "auto_inspection_date", "auto_inspector", "auto_address", "auto_tenant_names", "auto_bedroom_count", "auto_bathroom_count"]),
});
export type InspectionEntry = typeof inspectionEntries.$inferSelect;
export type InsertInspectionEntry = z.infer<typeof insertInspectionEntrySchema>;

/** Per-inspection image gallery (source of truth for media; assignments sync into entry.photos). */
export const inspectionGalleryImages = pgTable("inspection_gallery_images", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  inspectionId: varchar("inspection_id").notNull(),
  objectUrl: text("object_url").notNull(),
  fileName: varchar("file_name", { length: 512 }),
  mimeType: varchar("mime_type", { length: 128 }),
  byteSize: integer("byte_size"),
  width: integer("width"),
  height: integer("height"),
  uploadedByUserId: varchar("uploaded_by_user_id"),
  /** Device GPS at capture/upload time. */
  captureLatitude: doublePrecision("capture_latitude"),
  captureLongitude: doublePrecision("capture_longitude"),
  /** matched | mismatched | unavailable — vs geocoded property address. */
  addressMatchStatus: varchar("address_match_status", { length: 32 }),
  deletedAt: timestamp("deleted_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("inspection_gallery_images_inspection_id_idx").on(table.inspectionId),
  index("inspection_gallery_images_org_id_idx").on(table.organizationId),
  uniqueIndex("inspection_gallery_images_insp_url_uidx").on(table.inspectionId, table.objectUrl),
]);

export const insertInspectionGalleryImageSchema = createInsertSchema(inspectionGalleryImages).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InspectionGalleryImage = typeof inspectionGalleryImages.$inferSelect;
export type InsertInspectionGalleryImage = z.infer<typeof insertInspectionGalleryImageSchema>;

/** Links a gallery image to a template destination (sectionRef + fieldKey). */
export const inspectionGalleryAssignments = pgTable("inspection_gallery_assignments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  galleryImageId: varchar("gallery_image_id").notNull(),
  inspectionId: varchar("inspection_id").notNull(),
  sectionRef: text("section_ref").notNull(),
  fieldKey: varchar("field_key").notNull(),
  createdByUserId: varchar("created_by_user_id"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("inspection_gallery_assignments_inspection_id_idx").on(table.inspectionId),
  index("inspection_gallery_assignments_image_id_idx").on(table.galleryImageId),
  index("inspection_gallery_assignments_dest_idx").on(table.inspectionId, table.sectionRef, table.fieldKey),
  uniqueIndex("inspection_gallery_assignments_unique_uidx").on(
    table.galleryImageId,
    table.sectionRef,
    table.fieldKey,
  ),
]);

export const insertInspectionGalleryAssignmentSchema = createInsertSchema(inspectionGalleryAssignments).omit({
  id: true,
  createdAt: true,
});
export type InspectionGalleryAssignment = typeof inspectionGalleryAssignments.$inferSelect;
export type InsertInspectionGalleryAssignment = z.infer<typeof insertInspectionGalleryAssignmentSchema>;

// AI Image Analyses (results from OpenAI Vision API)
export const aiImageAnalyses = pgTable("ai_image_analyses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  inspectionEntryId: varchar("inspection_entry_id"), // Link to entry if from inspection
  inspectionId: varchar("inspection_id"), // Direct link to inspection for easier queries
  mediaUrl: text("media_url").notNull(),
  mediaType: varchar("media_type").notNull().default("photo"), // "photo" or "video"
  model: varchar("model").notNull().default("gpt-4o"), // AI model used
  resultJson: jsonb("result_json"), // Full AI response
  confidence: integer("confidence"), // 0-100 confidence score
  detectionsJson: jsonb("detections_json"), // Detected issues (mold, cracks, etc.) with bboxes
  annotationsUrl: text("annotations_url"), // URL to annotated image if generated
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("ai_image_analyses_entry_id_idx").on(table.inspectionEntryId),
  index("ai_image_analyses_inspection_id_idx").on(table.inspectionId),
]);

export const insertAiImageAnalysisSchema = createInsertSchema(aiImageAnalyses).omit({
  id: true,
  createdAt: true,
});
export type AiImageAnalysis = typeof aiImageAnalyses.$inferSelect;
export type InsertAiImageAnalysis = z.infer<typeof insertAiImageAnalysisSchema>;

// Compliance Documents
export const complianceDocuments = pgTable("compliance_documents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  propertyId: varchar("property_id"),
  blockId: varchar("block_id"),
  documentType: varchar("document_type").notNull(), // e.g., "Fire Safety", "Insurance", "License"
  documentUrl: text("document_url").notNull(),
  /** Date the document starts counting as active compliance evidence. */
  validFrom: timestamp("valid_from"),
  expiryDate: timestamp("expiry_date"),
  status: complianceStatusEnum("status").notNull().default("current"),
  uploadedBy: varchar("uploaded_by").notNull(),
  sourceWorkOrderId: varchar("source_work_order_id"),
  /** Certificate / report issuer for evidence review. */
  issuer: varchar("issuer"),
  evidenceScope: text("evidence_scope"),
  evidenceOutcome: varchar("evidence_outcome"),
  /** none | pending | approved | rejected */
  evidenceReviewStatus: varchar("evidence_review_status").notNull().default("none"),
  reviewedAt: timestamp("reviewed_at"),
  reviewedBy: varchar("reviewed_by"),
  reviewNotes: text("review_notes"),
  /** Set when evidence is approved — drives verified-critical KPIs. */
  verifiedAt: timestamp("verified_at"),
  /** Who gets the expiry reminders. Empty means every owner and compliance user. */
  responsibleUserId: varchar("responsible_user_id"),
  /** The company or engineer that issued the certificate. They are asked to renew it before it expires. */
  providerName: varchar("provider_name"),
  providerEmail: varchar("provider_email"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

/** Expiry reminders each person has had. Stage is 60, 30 or 7 days before, or 0 once expired. */
export const complianceReminders = pgTable("compliance_reminders", {
  documentId: varchar("document_id").notNull(),
  userId: varchar("user_id").notNull(),
  stage: integer("stage").notNull(),
  expiryDate: varchar("expiry_date", { length: 10 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  emailedAt: timestamp("emailed_at", { withTimezone: true }),
}, (table) => [
  primaryKey({ columns: [table.documentId, table.userId, table.stage, table.expiryDate] }),
  index("compliance_reminders_user_id_idx").on(table.userId),
]);

export const insertComplianceDocumentSchema = createInsertSchema(complianceDocuments).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  validFrom: z.coerce.date().nullable().optional(),
  expiryDate: z.coerce.date().nullable().optional(),
  providerName: z.string().trim().max(160).nullish().transform((value) => value || null),
  providerEmail: z
    .union([z.literal(""), z.string().trim().toLowerCase().email("Enter a valid provider email").max(254)])
    .nullish()
    .transform((value) => value || null),
});
export type ComplianceDocument = typeof complianceDocuments.$inferSelect;
export type InsertComplianceDocument = z.infer<typeof insertComplianceDocumentSchema>;

// Custom Compliance Document Types (user-defined document types)
export const complianceDocumentTypes = pgTable("compliance_document_types", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  name: varchar("name").notNull(),
  description: text("description"),
  sortOrder: integer("sort_order").default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("compliance_document_types_organization_id_idx").on(table.organizationId),
]);

export const insertComplianceDocumentTypeSchema = createInsertSchema(complianceDocumentTypes).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type ComplianceDocumentType = typeof complianceDocumentTypes.$inferSelect;
export type InsertComplianceDocumentType = z.infer<typeof insertComplianceDocumentTypeSchema>;

/** Per-property / per-block exceptions: absence of a row means the type is applicable. */
export const complianceTypeApplicability = pgTable("compliance_type_applicability", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  entityType: varchar("entity_type").notNull(), // "property" | "block"
  entityId: varchar("entity_id").notNull(),
  documentType: varchar("document_type").notNull(),
  /** Stored as false for not-applicable exceptions only. */
  applicable: boolean("applicable").notNull().default(false),
  /** Documented basis required when marking not applicable. */
  reason: text("reason"),
  /** Scheduled recheck date for not-applicable exceptions. */
  recheckAt: timestamp("recheck_at"),
  setBy: varchar("set_by"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("compliance_type_applicability_org_entity_idx").on(
    table.organizationId,
    table.entityType,
    table.entityId,
  ),
  uniqueIndex("compliance_type_applicability_unique_idx").on(
    table.organizationId,
    table.entityType,
    table.entityId,
    table.documentType,
  ),
]);

export const insertComplianceTypeApplicabilitySchema = createInsertSchema(complianceTypeApplicability).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type ComplianceTypeApplicability = typeof complianceTypeApplicability.$inferSelect;
export type InsertComplianceTypeApplicability = z.infer<typeof insertComplianceTypeApplicabilitySchema>;

// Maintenance Requests (Internal tracking)
export const maintenanceRequests = pgTable("maintenance_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  propertyId: varchar("property_id"), // Optional - can be null for block-level requests
  blockId: varchar("block_id"), // Optional - for block-level maintenance requests
  reportedBy: varchar("reported_by").notNull(),
  assignedTo: varchar("assigned_to"),
  title: varchar("title").notNull(),
  description: text("description"),
  status: maintenanceStatusEnum("status").notNull().default("open"),
  priority: varchar("priority").notNull().default("medium"), // low, medium, high, urgent
  category: varchar("category"), // Repair type, matched to the team that handles it
  photoUrls: text("photo_urls").array(), // Multiple photo support for maintenance teams
  aiSuggestedFixes: text("ai_suggested_fixes"), // AI-generated fix suggestions for tenant portal
  aiAnalysisJson: jsonb("ai_analysis_json"), // Full AI analysis data
  source: maintenanceSourceEnum("source").notNull().default("manual"), // Track origin
  inspectionId: varchar("inspection_id"), // Link to source inspection if auto-created
  inspectionEntryId: varchar("inspection_entry_id"), // Link to specific entry that flagged it
  fixfloIssueId: varchar("fixflo_issue_id"), // Fixflo external issue ID
  fixfloJobId: varchar("fixflo_job_id"), // Fixflo job ID if escalated to job
  fixfloStatus: varchar("fixflo_status"), // Last known Fixflo status
  fixfloContractorName: varchar("fixflo_contractor_name"), // Assigned contractor from Fixflo
  fixfloSyncedAt: timestamp("fixflo_synced_at"), // Last successful sync timestamp
  dueDate: timestamp("due_date"), // Optional due date for the maintenance request
  /** none | awaiting_verification | verified | rejected — used for HMO-sourced MRs */
  verificationStatus: varchar("verification_status", { length: 64 }).default("none"),
  verifiedAt: timestamp("verified_at"),
  verifiedBy: varchar("verified_by"),
  verificationNotes: text("verification_notes"),
  /** Optional BM plant / common-area links for jobs board filters */
  assetId: varchar("asset_id"),
  locationId: varchar("location_id"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertMaintenanceRequestSchema = createInsertSchema(maintenanceRequests).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type MaintenanceRequest = typeof maintenanceRequests.$inferSelect;
export type InsertMaintenanceRequest = z.infer<typeof insertMaintenanceRequestSchema>;

/** Staff–tenant discussion thread on a maintenance request. */
export const maintenanceRequestMessages = pgTable(
  "maintenance_request_messages",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    maintenanceRequestId: varchar("maintenance_request_id").notNull(),
    authorUserId: varchar("author_user_id").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    index("maintenance_request_messages_request_idx").on(
      table.maintenanceRequestId,
      table.createdAt,
    ),
    index("maintenance_request_messages_org_idx").on(table.organizationId),
  ],
);

export const insertMaintenanceRequestMessageSchema = createInsertSchema(
  maintenanceRequestMessages,
).omit({
  id: true,
  createdAt: true,
});
export type MaintenanceRequestMessage = typeof maintenanceRequestMessages.$inferSelect;
export type InsertMaintenanceRequestMessage = z.infer<
  typeof insertMaintenanceRequestMessageSchema
>;

/** Org-scoped catalog of reusable quotation line templates. */
export const maintenancePriceBookItems = pgTable(
  "maintenance_price_book_items",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    name: varchar("name").notNull(),
    sku: varchar("sku"),
    description: text("description"),
    unit: varchar("unit").notNull().default("hour"),
    defaultUnitPriceMinor: integer("default_unit_price_minor").notNull(),
    currency: currencyEnum("currency").notNull().default("GBP"),
    vatRate: varchar("vat_rate").notNull().default("standard_20"),
    category: varchar("category").notNull().default("labour"),
    costRateMinor: integer("cost_rate_minor"),
    environmentTags: text("environment_tags").array().default(sql`'{}'::text[]`),
    productivityRate: numeric("productivity_rate"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [
    index("maintenance_price_book_items_org_idx").on(table.organizationId),
    index("maintenance_price_book_items_org_active_idx").on(table.organizationId, table.active),
    uniqueIndex("maintenance_price_book_items_org_sku_uidx")
      .on(table.organizationId, table.sku)
      .where(sql`sku IS NOT NULL AND length(trim(sku)) > 0`),
  ],
);

export const insertMaintenancePriceBookItemSchema = createInsertSchema(maintenancePriceBookItems).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type MaintenancePriceBookItem = typeof maintenancePriceBookItems.$inferSelect;
export type InsertMaintenancePriceBookItem = z.infer<typeof insertMaintenancePriceBookItemSchema>;

/** Per-org yearly counters for quote / invoice / credit note numbers. */
export const maintenanceDocumentSequences = pgTable(
  "maintenance_document_sequences",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    documentType: varchar("document_type").notNull(),
    year: integer("year").notNull(),
    nextValue: integer("next_value").notNull().default(1),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [
    uniqueIndex("maintenance_document_sequences_org_type_year_uidx").on(
      table.organizationId,
      table.documentType,
      table.year,
    ),
  ],
);

export type MaintenanceDocumentSequence = typeof maintenanceDocumentSequences.$inferSelect;

/** Work-order quotations (draft → owner approval → customer → convert). */
export const maintenanceQuotes = pgTable(
  "maintenance_quotes",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    workOrderId: varchar("work_order_id").notNull(),
    /** Snapshot from WO→MR at create (site = property). */
    propertyId: varchar("property_id"),
    /** Snapshot from WO→MR / property.block at create. */
    blockId: varchar("block_id"),
    status: varchar("status").notNull().default("draft"),
    quoteNumber: integer("quote_number").notNull(),
    quoteReference: varchar("quote_reference").notNull(),
    versionNumber: integer("version_number").notNull().default(1),
    quoteType: varchar("quote_type").notNull().default("original"),
    currency: currencyEnum("currency").notNull().default("GBP"),
    recipientContactId: varchar("recipient_contact_id"),
    /** Org user selected as quote customer (owners / maintenance admins). */
    recipientUserId: varchar("recipient_user_id"),
    recipientName: varchar("recipient_name"),
    recipientEmail: varchar("recipient_email"),
    recipientPhone: varchar("recipient_phone"),
    recipientAddress: text("recipient_address"),
    scopeDescription: text("scope_description"),
    engineerNotes: text("engineer_notes"),
    validUntil: timestamp("valid_until"),
    subtotalMinor: integer("subtotal_minor").notNull().default(0),
    taxMinor: integer("tax_minor").notNull().default(0),
    totalMinor: integer("total_minor").notNull().default(0),
    preparedByUserId: varchar("prepared_by_user_id").notNull(),
    submittedAt: timestamp("submitted_at"),
    submittedByUserId: varchar("submitted_by_user_id"),
    ownerDecidedAt: timestamp("owner_decided_at"),
    ownerDecidedByUserId: varchar("owner_decided_by_user_id"),
    ownerDecision: varchar("owner_decision"),
    ownerDecisionReason: text("owner_decision_reason"),
    customerDecidedAt: timestamp("customer_decided_at"),
    customerDecision: varchar("customer_decision"),
    customerDecisionReason: text("customer_decision_reason"),
    sentAt: timestamp("sent_at"),
    convertedAt: timestamp("converted_at"),
    expiresAt: timestamp("expires_at"),
    parentQuoteId: varchar("parent_quote_id"),
    supersededByQuoteId: varchar("superseded_by_quote_id"),
    variationOfQuoteId: varchar("variation_of_quote_id"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [
    index("maintenance_quotes_org_idx").on(table.organizationId),
    index("maintenance_quotes_work_order_idx").on(table.workOrderId),
    index("maintenance_quotes_org_status_idx").on(table.organizationId, table.status),
    index("maintenance_quotes_org_property_idx").on(table.organizationId, table.propertyId),
    index("maintenance_quotes_org_block_idx").on(table.organizationId, table.blockId),
    uniqueIndex("maintenance_quotes_org_number_version_uidx").on(
      table.organizationId,
      table.quoteNumber,
      table.versionNumber,
    ),
  ],
);

export const insertMaintenanceQuoteSchema = createInsertSchema(maintenanceQuotes).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type MaintenanceQuote = typeof maintenanceQuotes.$inferSelect;
export type InsertMaintenanceQuote = z.infer<typeof insertMaintenanceQuoteSchema>;

export const maintenanceQuoteLines = pgTable(
  "maintenance_quote_lines",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    quoteId: varchar("quote_id").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    name: varchar("name").notNull().default(""),
    description: text("description"),
    sku: varchar("sku"),
    category: varchar("category").notNull().default("labour"),
    unit: varchar("unit").notNull().default("hour"),
    quantity: numeric("quantity").notNull().default("1"),
    unitPriceMinor: integer("unit_price_minor").notNull().default(0),
    vatRate: varchar("vat_rate").notNull().default("standard_20"),
    lineNetMinor: integer("line_net_minor").notNull().default(0),
    lineTaxMinor: integer("line_tax_minor").notNull().default(0),
    lineTotalMinor: integer("line_total_minor").notNull().default(0),
    priceBookItemId: varchar("price_book_item_id"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [index("maintenance_quote_lines_quote_idx").on(table.quoteId)],
);

export const insertMaintenanceQuoteLineSchema = createInsertSchema(maintenanceQuoteLines).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type MaintenanceQuoteLine = typeof maintenanceQuoteLines.$inferSelect;
export type InsertMaintenanceQuoteLine = z.infer<typeof insertMaintenanceQuoteLineSchema>;

export const maintenanceQuoteShareTokens = pgTable(
  "maintenance_quote_share_tokens",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    quoteId: varchar("quote_id").notNull(),
    organizationId: varchar("organization_id").notNull(),
    tokenHash: varchar("token_hash").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    revokedAt: timestamp("revoked_at"),
    viewedAt: timestamp("viewed_at"),
    createdByUserId: varchar("created_by_user_id").notNull(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    index("maintenance_quote_share_tokens_quote_idx").on(table.quoteId),
    uniqueIndex("maintenance_quote_share_tokens_hash_uidx").on(table.tokenHash),
  ],
);

export type MaintenanceQuoteShareToken = typeof maintenanceQuoteShareTokens.$inferSelect;

export const workOrderEvents = pgTable(
  "work_order_events",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    workOrderId: varchar("work_order_id").notNull(),
    eventType: varchar("event_type").notNull(),
    actorUserId: varchar("actor_user_id"),
    payloadJson: jsonb("payload_json"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [index("work_order_events_wo_idx").on(table.workOrderId)],
);

export type WorkOrderEvent = typeof workOrderEvents.$inferSelect;

/** Per-member tokens for team auto-assign / first-come accept of a work order. */
export const workOrderAcceptTokens = pgTable(
  "work_order_accept_tokens",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    workOrderId: varchar("work_order_id").notNull(),
    teamMemberId: varchar("team_member_id").notNull(),
    userId: varchar("user_id"),
    contactId: varchar("contact_id"),
    tokenHash: varchar("token_hash").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    revokedAt: timestamp("revoked_at"),
    acceptedAt: timestamp("accepted_at"),
    emailSentAt: timestamp("email_sent_at"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    index("work_order_accept_tokens_wo_idx").on(table.workOrderId),
    uniqueIndex("work_order_accept_tokens_hash_uidx").on(table.tokenHash),
  ],
);

export type WorkOrderAcceptToken = typeof workOrderAcceptTokens.$inferSelect;

export const maintenanceInvoices = pgTable(
  "maintenance_invoices",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    workOrderId: varchar("work_order_id").notNull(),
    quoteId: varchar("quote_id"),
    /** Snapshot from WO→MR or copied from quote on convert (site = property). */
    propertyId: varchar("property_id"),
    /** Snapshot from WO→MR / property.block or copied from quote. */
    blockId: varchar("block_id"),
    status: varchar("status").notNull().default("draft"),
    invoiceNumber: integer("invoice_number").notNull(),
    invoiceReference: varchar("invoice_reference").notNull(),
    currency: currencyEnum("currency").notNull().default("GBP"),
    recipientContactId: varchar("recipient_contact_id"),
    /** Org user selected as invoice customer (owners / maintenance admins). */
    recipientUserId: varchar("recipient_user_id"),
    recipientName: varchar("recipient_name"),
    recipientEmail: varchar("recipient_email"),
    recipientPhone: varchar("recipient_phone"),
    recipientAddress: text("recipient_address"),
    notes: text("notes"),
    dueAt: timestamp("due_at"),
    subtotalMinor: integer("subtotal_minor").notNull().default(0),
    taxMinor: integer("tax_minor").notNull().default(0),
    totalMinor: integer("total_minor").notNull().default(0),
    paidMinor: integer("paid_minor").notNull().default(0),
    paymentStatus: varchar("payment_status").notNull().default("unpaid"),
    sentAt: timestamp("sent_at"),
    voidedAt: timestamp("voided_at"),
    voidReason: text("void_reason"),
    preparedByUserId: varchar("prepared_by_user_id").notNull(),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [
    index("maintenance_invoices_org_idx").on(table.organizationId),
    index("maintenance_invoices_work_order_idx").on(table.workOrderId),
    index("maintenance_invoices_org_property_idx").on(table.organizationId, table.propertyId),
    index("maintenance_invoices_org_block_idx").on(table.organizationId, table.blockId),
    uniqueIndex("maintenance_invoices_org_number_uidx").on(
      table.organizationId,
      table.invoiceNumber,
    ),
  ],
);

export type MaintenanceInvoice = typeof maintenanceInvoices.$inferSelect;

export const maintenanceInvoiceLines = pgTable(
  "maintenance_invoice_lines",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    invoiceId: varchar("invoice_id").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    name: varchar("name").notNull().default(""),
    description: text("description"),
    sku: varchar("sku"),
    category: varchar("category").notNull().default("labour"),
    unit: varchar("unit").notNull().default("hour"),
    quantity: numeric("quantity").notNull().default("1"),
    unitPriceMinor: integer("unit_price_minor").notNull().default(0),
    vatRate: varchar("vat_rate").notNull().default("standard_20"),
    lineNetMinor: integer("line_net_minor").notNull().default(0),
    lineTaxMinor: integer("line_tax_minor").notNull().default(0),
    lineTotalMinor: integer("line_total_minor").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [index("maintenance_invoice_lines_invoice_idx").on(table.invoiceId)],
);

export type MaintenanceInvoiceLine = typeof maintenanceInvoiceLines.$inferSelect;

export const maintenanceInvoiceShareTokens = pgTable(
  "maintenance_invoice_share_tokens",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    invoiceId: varchar("invoice_id").notNull(),
    organizationId: varchar("organization_id").notNull(),
    tokenHash: varchar("token_hash").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    revokedAt: timestamp("revoked_at"),
    viewedAt: timestamp("viewed_at"),
    createdByUserId: varchar("created_by_user_id").notNull(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    uniqueIndex("maintenance_invoice_share_tokens_hash_uidx").on(table.tokenHash),
  ],
);

export type MaintenanceInvoiceShareToken = typeof maintenanceInvoiceShareTokens.$inferSelect;

export const maintenanceInvoicePayments = pgTable(
  "maintenance_invoice_payments",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    invoiceId: varchar("invoice_id").notNull(),
    organizationId: varchar("organization_id").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    paidAt: timestamp("paid_at").notNull(),
    method: varchar("method").notNull(),
    reference: varchar("reference"),
    notes: text("notes"),
    recordedByUserId: varchar("recorded_by_user_id").notNull(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [index("maintenance_invoice_payments_invoice_idx").on(table.invoiceId)],
);

export type MaintenanceInvoicePayment = typeof maintenanceInvoicePayments.$inferSelect;

/** File attachments for quotes/invoices (shared storage keys across convert). */
export const maintenanceDocumentAttachments = pgTable(
  "maintenance_document_attachments",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    quoteId: varchar("quote_id"),
    invoiceId: varchar("invoice_id"),
    storageKey: text("storage_key").notNull(),
    fileName: varchar("file_name").notNull(),
    mimeType: varchar("mime_type"),
    fileSizeBytes: integer("file_size_bytes"),
    uploadedByUserId: varchar("uploaded_by_user_id").notNull(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    index("maintenance_doc_attachments_org_idx").on(table.organizationId),
    index("maintenance_doc_attachments_quote_idx").on(table.quoteId),
    index("maintenance_doc_attachments_invoice_idx").on(table.invoiceId),
    index("maintenance_doc_attachments_storage_idx").on(table.storageKey),
  ],
);

export type MaintenanceDocumentAttachment =
  typeof maintenanceDocumentAttachments.$inferSelect;

// Tenant Maintenance Chat Conversations (AI Chatbot for preventative maintenance)
export const tenantMaintenanceChats = pgTable("tenant_maintenance_chats", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  tenantId: varchar("tenant_id").notNull(), // References users.id where role='tenant'
  propertyId: varchar("property_id").notNull(),
  maintenanceRequestId: varchar("maintenance_request_id"), // Linked if tenant creates request after chat
  title: varchar("title").notNull(), // Auto-generated from first message
  status: varchar("status").notNull().default("active"), // active, resolved, escalated
  draftJson: jsonb("draft_json"),
  confirmedAt: timestamp("confirmed_at"),
  clientSubmitId: varchar("client_submit_id"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertTenantMaintenanceChatSchema = createInsertSchema(tenantMaintenanceChats).omit({
  id: true,
  organizationId: true,
  createdAt: true,
  updatedAt: true,
});
export type TenantMaintenanceChat = typeof tenantMaintenanceChats.$inferSelect;
export type InsertTenantMaintenanceChat = z.infer<typeof insertTenantMaintenanceChatSchema>;

// Chat Messages
export const tenantMaintenanceChatMessages = pgTable("tenant_maintenance_chat_messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  chatId: varchar("chat_id").notNull(),
  role: varchar("role").notNull(), // 'user' or 'assistant'
  content: text("content").notNull(),
  imageUrl: varchar("image_url"), // If user uploaded image
  aiSuggestedFixes: text("ai_suggested_fixes"), // If AI provided fixes
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertTenantMaintenanceChatMessageSchema = createInsertSchema(tenantMaintenanceChatMessages).omit({
  id: true,
  createdAt: true,
});
export type TenantMaintenanceChatMessage = typeof tenantMaintenanceChatMessages.$inferSelect;
export type InsertTenantMaintenanceChatMessage = z.infer<typeof insertTenantMaintenanceChatMessageSchema>;

// Quick-add maintenance schema for in-inspection workflow (minimal fields)
export const quickAddMaintenanceSchema = z.object({
  title: z.string().min(1, "Title is required"),
  description: z.string().optional(),
  propertyId: z.string().optional(), // Optional - can use blockId instead
  blockId: z.string().optional(), // Optional - can use propertyId instead
  priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
  photoUrls: z.array(z.string()).optional(),
  inspectionId: z.string().optional(), // Auto-populated from inspection context
  inspectionEntryId: z.string().optional(), // Optional specific entry link
  source: z.enum(["manual", "inspection", "tenant_portal", "routine"]).default("inspection"),
}).refine(
  (data) => data.propertyId || data.blockId,
  { message: "Either propertyId or blockId is required", path: ["propertyId"] }
);
export type QuickAddMaintenance = z.infer<typeof quickAddMaintenanceSchema>;

// Comparison Reports (Check-in vs Check-out collaborative liability assessment)
export const comparisonReports = pgTable("comparison_reports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  propertyId: varchar("property_id").notNull(),
  checkInInspectionId: varchar("check_in_inspection_id").notNull(),
  checkOutInspectionId: varchar("check_out_inspection_id").notNull(),
  tenantId: varchar("tenant_id"), // Optional: Tenant assigned to property (null for vacant units during turnover)
  /** Only these tenants can see the report, and only once staff have shared it. */
  sharedTenantIds: text("shared_tenant_ids").array(),
  sharedWithTenantAt: timestamp("shared_with_tenant_at"),
  sharedByUserId: varchar("shared_by_user_id"),
  status: comparisonReportStatusEnum("status").notNull().default("draft"),
  totalEstimatedCost: numeric("total_estimated_cost", { precision: 10, scale: 2 }).default("0"),
  aiAnalysisJson: jsonb("ai_analysis_json"), // AI comparison results
  itemComparisons: jsonb("item_comparisons"), // Array of item-by-item comparisons (backward compatibility)
  generatedBy: varchar("generated_by").notNull(), // User who triggered report generation
  generatedAt: timestamp("generated_at").defaultNow(),
  operatorSignature: varchar("operator_signature"), // Typed name
  operatorSignedAt: timestamp("operator_signed_at"),
  operatorIpAddress: varchar("operator_ip_address"),
  tenantSignature: varchar("tenant_signature"), // Typed name
  tenantSignedAt: timestamp("tenant_signed_at"),
  tenantIpAddress: varchar("tenant_ip_address"),
  filedAt: timestamp("filed_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("comparison_reports_organization_id_idx").on(table.organizationId),
  index("comparison_reports_property_id_idx").on(table.propertyId),
  index("comparison_reports_check_out_inspection_id_idx").on(table.checkOutInspectionId),
]);

export const insertComparisonReportSchema = createInsertSchema(comparisonReports).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type ComparisonReport = typeof comparisonReports.$inferSelect;
export type InsertComparisonReport = z.infer<typeof insertComparisonReportSchema>;

// Comparison Report Items (Individual inspection entries marked for review)
export const comparisonReportItems = pgTable("comparison_report_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  comparisonReportId: varchar("comparison_report_id").notNull(),
  checkInEntryId: varchar("check_in_entry_id"), // May not exist if new item in check-out
  checkOutEntryId: varchar("check_out_entry_id").notNull(),
  sectionRef: text("section_ref").notNull(),
  itemRef: text("item_ref"),
  fieldKey: varchar("field_key").notNull(),
  aiComparisonJson: jsonb("ai_comparison_json"), // AI analysis for this specific item (includes ~100 word report)
  aiSummary: text("ai_summary"), // Concise AI-generated summary (~100 words)
  estimatedCost: numeric("estimated_cost", { precision: 10, scale: 2 }),
  depreciation: numeric("depreciation", { precision: 10, scale: 2 }),
  finalCost: numeric("final_cost", { precision: 10, scale: 2 }), // After depreciation
  liabilityDecision: varchar("liability_decision"), // "tenant", "landlord", "shared", "waived"
  liabilityNotes: text("liability_notes"),
  status: comparisonItemStatusEnum("status").notNull().default("pending"), // Item review status
  // Dispute-related fields
  disputeReason: text("dispute_reason"), // Tenant's reason for disputing
  disputedAt: timestamp("disputed_at"), // When the dispute was raised
  aiCostCalculationNotes: text("ai_cost_calculation_notes"), // AI-generated notes about cost calculation
  costCalculationMethod: varchar("cost_calculation_method"), // "depreciation" or "local_market_search"
  assetInventoryId: varchar("asset_inventory_id"), // Link to asset if this is an inventory item
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("comparison_report_items_report_id_idx").on(table.comparisonReportId),
]);

export const insertComparisonReportItemSchema = createInsertSchema(comparisonReportItems).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type ComparisonReportItem = typeof comparisonReportItems.$inferSelect;
export type InsertComparisonReportItem = z.infer<typeof insertComparisonReportItemSchema>;

// Comparison Comments (Async discussion thread for liability negotiation)
export const comparisonComments = pgTable("comparison_comments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  comparisonReportId: varchar("comparison_report_id").notNull(),
  comparisonReportItemId: varchar("comparison_report_item_id"), // Optional: comment on specific item
  userId: varchar("user_id").notNull(),
  authorName: varchar("author_name"), // Display name at time of comment
  authorRole: varchar("author_role"), // "tenant", "operator" - role at time of comment for display
  content: text("content").notNull(),
  attachments: text("attachments").array(), // Optional file attachments
  isInternal: boolean("is_internal").default(false), // Internal notes not visible to tenant
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("comparison_comments_report_id_idx").on(table.comparisonReportId),
  index("comparison_comments_item_id_idx").on(table.comparisonReportItemId),
]);

export const insertComparisonCommentSchema = createInsertSchema(comparisonComments).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type ComparisonComment = typeof comparisonComments.$inferSelect;
export type InsertComparisonComment = z.infer<typeof insertComparisonCommentSchema>;

// Credit Transactions (Track credit usage)
export const creditTransactions = pgTable("credit_transactions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  amount: integer("amount").notNull(), // Positive for addition, negative for usage
  type: varchar("type").notNull(), // "purchase", "inspection", "comparison", "refund"
  description: text("description"),
  relatedId: varchar("related_id"), // ID of related inspection/comparison
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertCreditTransactionSchema = createInsertSchema(creditTransactions).omit({
  id: true,
  createdAt: true,
});
export type CreditTransaction = typeof creditTransactions.$inferSelect;
export type InsertCreditTransaction = z.infer<typeof insertCreditTransactionSchema>;

// Inventory Templates (Predefined room/item structures)
export const inventoryTemplates = pgTable("inventory_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  name: varchar("name").notNull(), // e.g., "Studio", "1-bed", "2-bed"
  description: text("description"),
  schema: jsonb("schema").notNull(), // JSON structure defining rooms and items
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertInventoryTemplateSchema = createInsertSchema(inventoryTemplates).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InventoryTemplate = typeof inventoryTemplates.$inferSelect;
export type InsertInventoryTemplate = z.infer<typeof insertInventoryTemplateSchema>;

// Inventories (Active inventory instances for properties)
export const inventories = pgTable("inventories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  propertyId: varchar("property_id").notNull(),
  templateId: varchar("template_id"),
  version: integer("version").default(1),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertInventorySchema = createInsertSchema(inventories).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type Inventory = typeof inventories.$inferSelect;
export type InsertInventory = z.infer<typeof insertInventorySchema>;

// Inventory Items (Individual items within an inventory)
export const inventoryItems = pgTable("inventory_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  inventoryId: varchar("inventory_id").notNull(),
  path: text("path").notNull(), // e.g., "Kitchen > Appliances > Refrigerator"
  itemName: varchar("item_name").notNull(),
  baselineCondition: integer("baseline_condition"), // 1-5 rating
  baselineCleanliness: integer("baseline_cleanliness"), // 1-5 rating
  baselinePhotos: text("baseline_photos").array(), // Array of photo URLs
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertInventoryItemSchema = createInsertSchema(inventoryItems).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InventoryItem = typeof inventoryItems.$inferSelect;
export type InsertInventoryItem = z.infer<typeof insertInventoryItemSchema>;

// Work Orders (Contractor assignments linked to maintenance requests)
export const workOrders = pgTable("work_orders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  maintenanceRequestId: varchar("maintenance_request_id").notNull(),
  teamId: varchar("team_id"), // Assigned team for work order
  contractorId: varchar("contractor_id"), // Specific contractor assigned (if any)
  assignedToId: varchar("assigned_to_id"), // Specific team member assigned
  status: workOrderStatusEnum("status").notNull().default("assigned"),
  slaDue: timestamp("sla_due"), // Service Level Agreement deadline
  /** Visit / job schedule (technician-set after quote accepted). Distinct from slaDue. */
  scheduledAt: timestamp("scheduled_at"),
  /** Technician ack that they have reached the property. */
  arrivedAt: timestamp("arrived_at"),
  costEstimate: integer("cost_estimate"), // In cents
  costActual: integer("cost_actual"), // In cents
  variationNotes: text("variation_notes"), // Notes on cost variations
  completedAt: timestamp("completed_at"),
  /** Master completion checklist id at assign time (optional). */
  completionChecklistId: varchar("completion_checklist_id"),
  /** Frozen checklist copy so master edits do not change filled jobs. */
  completionChecklistSnapshotJson: jsonb("completion_checklist_snapshot_json").$type<CompletionChecklistSnapshot>(),
  /** On-device customer signature captured when completing the work order. */
  customerSignatureJson: jsonb("customer_signature_json").$type<{
    image: string;
    signedByName?: string;
    signedAt?: string;
  }>(),
  customerSignedAt: timestamp("customer_signed_at"),
  /** OD-06: existing rows not_required; new inserts quote_required. */
  authorisationStatus: varchar("authorisation_status").notNull().default("not_required"),
  approvedQuoteId: varchar("approved_quote_id"),
  authorisedTotalMinor: integer("authorised_total_minor"),
  /** User who created the work order (nullable for legacy rows). */
  createdBy: varchar("created_by"),
  /** Set once managers have been told that nobody accepted the job. */
  offerAlertSentAt: timestamp("offer_alert_sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertWorkOrderSchema = createInsertSchema(workOrders, {
  slaDue: z.union([z.date(), z.string().transform((s) => s ? new Date(s) : undefined)]).optional(),
  scheduledAt: z.union([z.date(), z.string().transform((s) => s ? new Date(s) : undefined)]).optional(),
  arrivedAt: z.union([z.date(), z.string().transform((s) => s ? new Date(s) : undefined)]).optional(),
}).omit({
  id: true,
  organizationId: true,
  createdBy: true,
  offerAlertSentAt: true,
  createdAt: true,
  updatedAt: true,
});
export type WorkOrder = typeof workOrders.$inferSelect;
export type InsertWorkOrder = z.infer<typeof insertWorkOrderSchema>;

/** Per-work-order answers for snapshotted checklist items. */
export const workOrderCompletionChecklistResponses = pgTable("work_order_completion_checklist_responses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  workOrderId: varchar("work_order_id").notNull(),
  itemId: varchar("item_id").notNull(),
  valueJson: jsonb("value_json"),
  photoUrls: text("photo_urls").array().default([]),
  updatedBy: varchar("updated_by"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("wo_completion_checklist_responses_wo_id_idx").on(table.workOrderId),
  uniqueIndex("wo_completion_checklist_responses_wo_item_uidx").on(table.workOrderId, table.itemId),
]);

export const insertWorkOrderCompletionChecklistResponseSchema = createInsertSchema(
  workOrderCompletionChecklistResponses,
).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type WorkOrderCompletionChecklistResponse =
  typeof workOrderCompletionChecklistResponses.$inferSelect;
export type InsertWorkOrderCompletionChecklistResponse = z.infer<
  typeof insertWorkOrderCompletionChecklistResponseSchema
>;

/** Tenant CSAT invite + submission after a work order is marked completed. */
export const maintenanceJobFeedback = pgTable(
  "maintenance_job_feedback",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    workOrderId: varchar("work_order_id").notNull(),
    token: varchar("token").notNull(),
    rating: integer("rating"),
    improvementNotes: text("improvement_notes"),
    submittedAt: timestamp("submitted_at"),
    submittedByEmail: varchar("submitted_by_email"),
    tenantUserId: varchar("tenant_user_id"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    uniqueIndex("maintenance_job_feedback_token_uidx").on(table.token),
    uniqueIndex("maintenance_job_feedback_wo_uidx").on(table.workOrderId),
    index("maintenance_job_feedback_org_idx").on(table.organizationId),
  ],
);

export const insertMaintenanceJobFeedbackSchema = createInsertSchema(maintenanceJobFeedback).omit({
  id: true,
  createdAt: true,
});
export type MaintenanceJobFeedback = typeof maintenanceJobFeedback.$inferSelect;
export type InsertMaintenanceJobFeedback = z.infer<typeof insertMaintenanceJobFeedbackSchema>;

// Certificates uploaded against work orders → optional Compliance documents
export const workOrderCertificates = pgTable("work_order_certificates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  workOrderId: varchar("work_order_id").notNull(),
  propertyId: varchar("property_id"),
  documentUrl: text("document_url").notNull(),
  fileName: varchar("file_name", { length: 512 }),
  mimeType: varchar("mime_type", { length: 128 }),
  extractionStatus: workOrderCertificateExtractionStatusEnum("extraction_status").notNull().default("uploaded"),
  certificateType: varchar("certificate_type", { length: 255 }),
  expiryDate: timestamp("expiry_date"),
  extractionConfidence: integer("extraction_confidence"), // 0–100
  extractionRaw: jsonb("extraction_raw"),
  processingError: text("processing_error"),
  complianceDocumentId: varchar("compliance_document_id"),
  createdBy: varchar("created_by").notNull(),
  confirmedBy: varchar("confirmed_by"),
  confirmedAt: timestamp("confirmed_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("work_order_certificates_work_order_id_idx").on(table.workOrderId),
  index("work_order_certificates_organization_id_idx").on(table.organizationId),
]);

export const insertWorkOrderCertificateSchema = createInsertSchema(workOrderCertificates).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type WorkOrderCertificate = typeof workOrderCertificates.$inferSelect;
export type InsertWorkOrderCertificate = z.infer<typeof insertWorkOrderCertificateSchema>;

// Work Logs (Activity logs for work orders)
export const workLogs = pgTable("work_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  workOrderId: varchar("work_order_id").notNull(),
  note: text("note").notNull(),
  photos: text("photos").array(), // Array of photo URLs
  timeSpentMinutes: integer("time_spent_minutes"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertWorkLogSchema = createInsertSchema(workLogs).omit({
  id: true,
  createdAt: true,
});
export type WorkLog = typeof workLogs.$inferSelect;
export type InsertWorkLog = z.infer<typeof insertWorkLogSchema>;

// Asset Inventory (Physical assets/equipment for properties and blocks)
export const assetInventory = pgTable("asset_inventory", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  propertyId: varchar("property_id"),
  blockId: varchar("block_id"),
  /** Optional link to block_locations (common areas / plant). */
  locationId: varchar("location_id"),
  /** Opaque staff QR token for asset scan (unique when set). */
  qrToken: varchar("qr_token"),
  /** When the current QR was last rotated (previous token revoked). */
  qrRotatedAt: timestamp("qr_rotated_at"),
  /** Org-unique plant/asset reference (e.g. PMP-001). */
  assetRef: varchar("asset_ref"),
  /** active | retired — retired assets remain searchable. */
  assetStatus: varchar("asset_status").notNull().default("active"),
  retirementReason: text("retirement_reason"),
  retiredAt: timestamp("retired_at"),
  /** low | medium | high | critical */
  riskLevel: varchar("risk_level"),
  /** reactive | ppm_monthly | ppm_quarterly | ppm_annual | statutory | other */
  serviceRegime: varchar("service_regime"),
  /** Free-text owner / dutyholder label for BM register. */
  assetOwner: varchar("asset_owner"),
  manufacturer: varchar("manufacturer"),
  installationDate: timestamp("installation_date"),
  name: varchar("name").notNull(),
  category: varchar("category"), // e.g., "HVAC", "Appliances", "Furniture", "Plumbing", "Electrical"
  description: text("description"),
  location: varchar("location"), // Specific room/area: "Unit 101 - Kitchen", "Common Area - Lobby"
  supplier: varchar("supplier"),
  supplierContact: varchar("supplier_contact"), // Phone or email
  serialNumber: varchar("serial_number"),
  modelNumber: varchar("model_number"),
  datePurchased: timestamp("date_purchased"),
  purchasePrice: numeric("purchase_price", { precision: 10, scale: 2 }),
  warrantyExpiryDate: timestamp("warranty_expiry_date"),
  condition: assetConditionEnum("condition").notNull(),
  cleanliness: cleanlinessRatingEnum("cleanliness"),
  expectedLifespanYears: integer("expected_lifespan_years"),
  depreciationPerYear: numeric("depreciation_per_year", { precision: 10, scale: 2 }), // Auto-calculated or manual
  currentValue: numeric("current_value", { precision: 10, scale: 2 }), // Purchase price - accumulated depreciation
  lastMaintenanceDate: timestamp("last_maintenance_date"),
  nextMaintenanceDate: timestamp("next_maintenance_date"),
  maintenanceNotes: text("maintenance_notes"),
  photos: text("photos").array(), // Array of photo URLs
  documents: text("documents").array(), // Array of document URLs (manuals, warranties)
  inspectionId: varchar("inspection_id"), // Link to source inspection for audit trail
  inspectionEntryId: varchar("inspection_entry_id"), // Link to specific inspection entry if relevant
  /** Lifecycle / replacement forecast (not a valuation). */
  replacementYear: integer("replacement_year"),
  replacementEstimate: numeric("replacement_estimate", { precision: 14, scale: 2 }),
  replacementCurrency: varchar("replacement_currency").default("GBP"),
  replacementEstimateDate: timestamp("replacement_estimate_date"),
  replacementEstimateSource: text("replacement_estimate_source"),
  /** low | medium | high */
  replacementConfidence: varchar("replacement_confidence"),
  replacementConditionBasis: text("replacement_condition_basis"),
  /** none | draft | submitted | approved | rejected | converted */
  fundingProposalStatus: varchar("funding_proposal_status").default("none"),
  fundingProposalNotes: text("funding_proposal_notes"),
  fundingProposalReviewerUserId: varchar("funding_proposal_reviewer_user_id"),
  fundingProposalReviewedAt: timestamp("funding_proposal_reviewed_at"),
  /** CAPEX bm_projects row created from an approved funding proposal. */
  capexProjectId: varchar("capex_project_id"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  uniqueIndex("uq_asset_inventory_org_ref")
    .on(table.organizationId, table.assetRef)
    .where(sql`${table.assetRef} IS NOT NULL`),
  index("idx_asset_inventory_org_status").on(table.organizationId, table.assetStatus),
  index("idx_asset_inventory_location").on(table.locationId),
]);

export const insertAssetInventorySchema = createInsertSchema(assetInventory).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  datePurchased: z.coerce.date().nullable().optional(),
  warrantyExpiryDate: z.coerce.date().nullable().optional(),
  lastMaintenanceDate: z.coerce.date().nullable().optional(),
  nextMaintenanceDate: z.coerce.date().nullable().optional(),
  installationDate: z.coerce.date().nullable().optional(),
  retiredAt: z.coerce.date().nullable().optional(),
  replacementEstimateDate: z.coerce.date().nullable().optional(),
  fundingProposalReviewedAt: z.coerce.date().nullable().optional(),
  qrRotatedAt: z.coerce.date().nullable().optional(),
});
export type AssetInventory = typeof assetInventory.$inferSelect;
export type InsertAssetInventory = z.infer<typeof insertAssetInventorySchema>;

// Quick-add asset schema for in-inspection workflow (minimal fields)
export const quickAddAssetSchema = z.object({
  name: z.string().min(1, "Asset name is required"),
  category: z.string().optional(),
  condition: z.enum(["excellent", "good", "fair", "poor", "needs_replacement"]),
  cleanliness: z.enum(["very_clean", "clean", "acceptable", "needs_cleaning", "not_applicable"]).optional(),
  location: z.string().optional(),
  description: z.string().optional(),
  propertyId: z.string().optional(), // Auto-populated from inspection context
  blockId: z.string().optional(), // Auto-populated if block-level inspection
  photos: z.array(z.string()).optional(),
  inspectionId: z.string().optional(), // Auto-populated from inspection context
  inspectionEntryId: z.string().optional(), // Optional specific entry link
});
export type QuickAddAsset = z.infer<typeof quickAddAssetSchema>;

// Quick-update asset schema for in-inspection workflow (update existing assets)
export const quickUpdateAssetSchema = z.object({
  condition: z.enum(["excellent", "good", "fair", "poor", "needs_replacement"]).optional(),
  cleanliness: z.enum(["very_clean", "clean", "acceptable", "needs_cleaning", "not_applicable"]).optional(),
  location: z.string().optional(),
  notes: z.string().optional(),
  photos: z.array(z.string()).optional(),
  inspectionId: z.string().optional(), // Link update to current inspection
  inspectionEntryId: z.string().optional(), // Optional specific entry link
  offlineId: z.string().optional(), // For offline deduplication
});
export type QuickUpdateAsset = z.infer<typeof quickUpdateAssetSchema>;

// Fixflo Integration Configuration (per organization)
export const fixfloConfig = pgTable("fixflo_config", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull().unique(),
  baseUrl: varchar("base_url").notNull().default("https://api-sandbox.fixflo.com/api/v2"),
  bearerToken: varchar("bearer_token"), // Encrypted token for Fixflo API
  webhookVerifyToken: varchar("webhook_verify_token"), // Token for webhook signature verification
  isEnabled: boolean("is_enabled").notNull().default(false),
  lastHealthCheck: timestamp("last_health_check"),
  healthCheckStatus: varchar("health_check_status"), // "healthy", "degraded", "error"
  lastError: text("last_error"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertFixfloConfigSchema = createInsertSchema(fixfloConfig).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type FixfloConfig = typeof fixfloConfig.$inferSelect;
export type InsertFixfloConfig = z.infer<typeof insertFixfloConfigSchema>;

// Fixflo Webhook Logs (for debugging and audit trail)
export const fixfloWebhookLogs = pgTable("fixflo_webhook_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  eventType: varchar("event_type").notNull(), // "IssueCreated", "IssueUpdated", "JobCompleted", etc.
  fixfloIssueId: varchar("fixflo_issue_id"),
  fixfloJobId: varchar("fixflo_job_id"),
  payloadJson: jsonb("payload_json").notNull(),
  processingStatus: varchar("processing_status").notNull().default("pending"), // "pending", "processed", "error", "retrying"
  errorMessage: text("error_message"),
  retryCount: integer("retry_count").notNull().default(0),
  processedAt: timestamp("processed_at"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("fixflo_webhook_logs_organization_id_idx").on(table.organizationId),
  index("fixflo_webhook_logs_event_type_idx").on(table.eventType),
  index("fixflo_webhook_logs_processing_status_idx").on(table.processingStatus),
]);

export const insertFixfloWebhookLogSchema = createInsertSchema(fixfloWebhookLogs).omit({
  id: true,
  createdAt: true,
});
export type FixfloWebhookLog = typeof fixfloWebhookLogs.$inferSelect;
export type InsertFixfloWebhookLog = z.infer<typeof insertFixfloWebhookLogSchema>;

// Fixflo Sync State (tracks last successful sync for different entity types)
export const fixfloSyncState = pgTable("fixflo_sync_state", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  entityType: varchar("entity_type").notNull(), // "issues", "properties", "contractors", "invoices"
  lastSyncAt: timestamp("last_sync_at"),
  lastSuccessfulSyncAt: timestamp("last_successful_sync_at"),
  syncStatus: varchar("sync_status").notNull().default("idle"), // "idle", "syncing", "error"
  errorMessage: text("error_message"),
  recordsSynced: integer("records_synced").notNull().default(0),
  recordsFailed: integer("records_failed").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => ({
  organizationIdIdx: index("fixflo_sync_state_organization_id_idx").on(table.organizationId),
}));

export const insertFixfloSyncStateSchema = createInsertSchema(fixfloSyncState).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type FixfloSyncState = typeof fixfloSyncState.$inferSelect;
export type InsertFixfloSyncState = z.infer<typeof insertFixfloSyncStateSchema>;

export const reapitConnections = pgTable("reapit_connections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull().unique(),
  reapitCustomerId: varchar("reapit_customer_id"),
  status: varchar("status").notNull().default("disconnected"),
  encryptedTokens: text("encrypted_tokens"),
  lastError: text("last_error"),
  connectedAt: timestamp("connected_at"),
  disconnectedAt: timestamp("disconnected_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("reapit_connections_customer_id_idx").on(table.reapitCustomerId),
]);

export const reapitEntityMappings = pgTable("reapit_entity_mappings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  entityType: varchar("entity_type").notNull(),
  reapitId: varchar("reapit_id").notNull(),
  inspect360Table: varchar("inspect360_table").notNull(),
  inspect360Id: varchar("inspect360_id").notNull(),
  lastSyncedAt: timestamp("last_synced_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  uniqueIndex("reapit_entity_mappings_reapit_uidx").on(table.organizationId, table.entityType, table.reapitId),
  uniqueIndex("reapit_entity_mappings_local_uidx").on(
    table.organizationId,
    table.inspect360Table,
    table.inspect360Id,
    table.entityType,
  ),
  index("reapit_entity_mappings_org_idx").on(table.organizationId),
]);

export const reapitSyncRuns = pgTable("reapit_sync_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  type: varchar("type").notNull(),
  status: varchar("status").notNull().default("queued"),
  countersJson: jsonb("counters_json").$type<Record<string, number>>().default({}),
  errorMessage: text("error_message"),
  startedAt: timestamp("started_at"),
  finishedAt: timestamp("finished_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("reapit_sync_runs_org_idx").on(table.organizationId),
]);

export const reapitWebhookEvents = pgTable("reapit_webhook_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id"),
  eventId: varchar("event_id").notNull().unique(),
  topicId: varchar("topic_id").notNull(),
  reapitEntityId: varchar("reapit_entity_id"),
  reapitCustomerId: varchar("reapit_customer_id"),
  status: varchar("status").notNull().default("pending"),
  payloadJson: jsonb("payload_json"),
  errorMessage: text("error_message"),
  processedAt: timestamp("processed_at"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("reapit_webhook_events_org_idx").on(table.organizationId),
  index("reapit_webhook_events_status_idx").on(table.status),
]);

/** Background work in progress. A quiet heartbeat means it was cut off. See server/backgroundWork.ts. */
export const backgroundWork = pgTable("background_work", {
  kind: varchar("kind", { length: 32 }).notNull(),
  workId: varchar("work_id").notNull(),
  heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.kind, table.workId] })]);

export const reapitJobs = pgTable("reapit_jobs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id"),
  kind: varchar("kind").notNull(),
  status: varchar("status").notNull().default("queued"),
  runAfter: timestamp("run_after").defaultNow(),
  attempts: integer("attempts").notNull().default(0),
  payloadJson: jsonb("payload_json").$type<Record<string, unknown>>().default({}),
  errorMessage: text("error_message"),
  lockedAt: timestamp("locked_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("reapit_jobs_status_run_after_idx").on(table.status, table.runAfter),
]);

export type ReapitConnection = typeof reapitConnections.$inferSelect;
export type ReapitEntityMapping = typeof reapitEntityMappings.$inferSelect;
export type ReapitSyncRun = typeof reapitSyncRuns.$inferSelect;
export type ReapitWebhookEvent = typeof reapitWebhookEvents.$inferSelect;
export type ReapitJob = typeof reapitJobs.$inferSelect;

// Teams (Work order distribution lists for BTR operators)
export const teams = pgTable("teams", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  name: varchar("name").notNull(), // e.g., "Electrical Team", "Plumbing Team", "General Maintenance"
  description: text("description"),
  email: varchar("email"), // Distribution list email (e.g., team@company.com)
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("teams_organization_id_idx").on(table.organizationId),
]);

export const insertTeamSchema = createInsertSchema(teams).omit({
  id: true,
  organizationId: true,
  createdAt: true,
  updatedAt: true,
});
export type Team = typeof teams.$inferSelect;
export type InsertTeam = z.infer<typeof insertTeamSchema>;

// Team Members (Links admins and contractors to teams)
export const teamMembers = pgTable("team_members", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  teamId: varchar("team_id").notNull(),
  userId: varchar("user_id"), // For admins/internal users
  contactId: varchar("contact_id"), // For contractors in contacts list
  role: varchar("role").default("member"), // "lead", "member"
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("team_members_team_id_idx").on(table.teamId),
  index("team_members_user_id_idx").on(table.userId),
  index("team_members_contact_id_idx").on(table.contactId),
]);

export const insertTeamMemberSchema = createInsertSchema(teamMembers).omit({
  id: true,
  createdAt: true,
});
export type TeamMember = typeof teamMembers.$inferSelect;
export type InsertTeamMember = z.infer<typeof insertTeamMemberSchema>;

// Team Categories (Assigns maintenance categories to teams)
export const teamCategories = pgTable("team_categories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  teamId: varchar("team_id").notNull(),
  category: varchar("category").notNull(), // Maintenance category (e.g., "plumbing", "electrical", "hvac")
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("team_categories_team_id_idx").on(table.teamId),
]);

export const insertTeamCategorySchema = createInsertSchema(teamCategories).omit({
  id: true,
  createdAt: true,
});
export type TeamCategory = typeof teamCategories.$inferSelect;
export type InsertTeamCategory = z.infer<typeof insertTeamCategorySchema>;

/** Weekly working hours for a maintenance team member. Membership alone is not availability. */
export const teamMemberAvailability = pgTable("team_member_availability", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  teamMemberId: varchar("team_member_id").notNull(),
  weekday: integer("weekday").notNull(), // 0 = Sunday … 6 = Saturday
  startTime: varchar("start_time", { length: 8 }).notNull(), // HH:MM
  endTime: varchar("end_time", { length: 8 }).notNull(),
  isAvailable: boolean("is_available").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("team_member_availability_member_idx").on(table.teamMemberId),
  index("team_member_availability_org_idx").on(table.organizationId),
  uniqueIndex("team_member_availability_member_weekday_uidx").on(table.teamMemberId, table.weekday),
]);

export const insertTeamMemberAvailabilitySchema = createInsertSchema(teamMemberAvailability).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type TeamMemberAvailability = typeof teamMemberAvailability.$inferSelect;
export type InsertTeamMemberAvailability = z.infer<typeof insertTeamMemberAvailabilitySchema>;

/** Temporary leave or recurring exception that blocks assignment offers. */
export const teamMemberUnavailability = pgTable("team_member_unavailability", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  teamMemberId: varchar("team_member_id").notNull(),
  startsAt: timestamp("starts_at").notNull(),
  endsAt: timestamp("ends_at").notNull(),
  fullDay: boolean("full_day").notNull().default(false),
  reason: text("reason"),
  kind: varchar("kind", { length: 32 }).notNull().default("temporary"), // temporary | recurring
  weekday: integer("weekday"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("team_member_unavailability_member_idx").on(table.teamMemberId),
  index("team_member_unavailability_org_idx").on(table.organizationId),
]);

export const insertTeamMemberUnavailabilitySchema = createInsertSchema(teamMemberUnavailability).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type TeamMemberUnavailability = typeof teamMemberUnavailability.$inferSelect;
export type InsertTeamMemberUnavailability = z.infer<typeof insertTeamMemberUnavailabilitySchema>;

/** Idempotent tenant confirm of a collected maintenance chat. */
export const tenantMaintenanceConfirmations = pgTable("tenant_maintenance_confirmations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  chatId: varchar("chat_id").notNull(),
  submitId: varchar("submit_id").notNull(),
  maintenanceRequestId: varchar("maintenance_request_id").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  uniqueIndex("tenant_maintenance_confirmations_chat_uidx").on(table.chatId),
  uniqueIndex("tenant_maintenance_confirmations_submit_uidx").on(table.organizationId, table.submitId),
]);

export type TenantMaintenanceConfirmation = typeof tenantMaintenanceConfirmations.$inferSelect;

/** Single-member assignment offers and reject/reassign history. */
export const workOrderAssignmentAttempts = pgTable("work_order_assignment_attempts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  workOrderId: varchar("work_order_id").notNull(),
  teamMemberId: varchar("team_member_id").notNull(),
  assignedToId: varchar("assigned_to_id"),
  status: varchar("status", { length: 32 }).notNull().default("offered"), // offered | accepted | rejected | expired | undelivered | closed
  /** Why it was rejected, or why it could not be delivered. */
  rejectReason: text("reject_reason"),
  memberName: varchar("member_name"),
  /** one = one person at a time, team = everyone at once. */
  mode: varchar("mode", { length: 8 }).notNull().default("one"),
  /** "Ask again" starts a new round. */
  round: integer("round").notNull().default(1),
  /** Empty on offers made before reply deadlines existed. */
  respondBy: timestamp("respond_by", { withTimezone: true }),
  createdAt: timestamp("created_at").defaultNow(),
  resolvedAt: timestamp("resolved_at"),
}, (table) => [
  index("work_order_assignment_attempts_wo_idx").on(table.workOrderId),
  index("work_order_assignment_attempts_member_idx").on(table.teamMemberId),
]);

export type WorkOrderAssignmentAttempt = typeof workOrderAssignmentAttempts.$inferSelect;

// Relations
export const usersRelations = relations(users, ({ one }) => ({
  organization: one(organizations, {
    fields: [users.organizationId],
    references: [organizations.id],
  }),
}));

export const organizationsRelations = relations(organizations, ({ many }) => ({
  blocks: many(blocks),
  properties: many(properties),
  inspectionCategories: many(inspectionCategories),
  complianceDocuments: many(complianceDocuments),
  creditTransactions: many(creditTransactions),
  inventoryTemplates: many(inventoryTemplates),
  workOrders: many(workOrders),
  assetInventory: many(assetInventory),
}));

export const blocksRelations = relations(blocks, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [blocks.organizationId],
    references: [organizations.id],
  }),
  properties: many(properties),
  assetInventory: many(assetInventory),
}));

export const propertiesRelations = relations(properties, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [properties.organizationId],
    references: [organizations.id],
  }),
  block: one(blocks, {
    fields: [properties.blockId],
    references: [blocks.id],
  }),
  inspections: many(inspections),
  maintenanceRequests: many(maintenanceRequests),
  inventories: many(inventories),
  comparisonReports: many(comparisonReports),
  assetInventory: many(assetInventory),
}));

export const inspectionCategoriesRelations = relations(inspectionCategories, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [inspectionCategories.organizationId],
    references: [organizations.id],
  }),
  items: many(inspectionItems),
}));

export const inspectionsRelations = relations(inspections, ({ one, many }) => ({
  block: one(blocks, {
    fields: [inspections.blockId],
    references: [blocks.id],
  }),
  property: one(properties, {
    fields: [inspections.propertyId],
    references: [properties.id],
  }),
  items: many(inspectionItems),
}));

export const inspectionItemsRelations = relations(inspectionItems, ({ one }) => ({
  inspection: one(inspections, {
    fields: [inspectionItems.inspectionId],
    references: [inspections.id],
  }),
  category: one(inspectionCategories, {
    fields: [inspectionItems.categoryId],
    references: [inspectionCategories.id],
  }),
}));

export const inventoryTemplatesRelations = relations(inventoryTemplates, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [inventoryTemplates.organizationId],
    references: [organizations.id],
  }),
  inventories: many(inventories),
}));

export const inventoriesRelations = relations(inventories, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [inventories.organizationId],
    references: [organizations.id],
  }),
  property: one(properties, {
    fields: [inventories.propertyId],
    references: [properties.id],
  }),
  template: one(inventoryTemplates, {
    fields: [inventories.templateId],
    references: [inventoryTemplates.id],
  }),
  items: many(inventoryItems),
}));

export const inventoryItemsRelations = relations(inventoryItems, ({ one }) => ({
  inventory: one(inventories, {
    fields: [inventoryItems.inventoryId],
    references: [inventories.id],
  }),
}));

export const maintenanceRequestsRelations = relations(maintenanceRequests, ({ one, many }) => ({
  property: one(properties, {
    fields: [maintenanceRequests.propertyId],
    references: [properties.id],
  }),
  workOrders: many(workOrders),
}));

export const workOrdersRelations = relations(workOrders, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [workOrders.organizationId],
    references: [organizations.id],
  }),
  maintenanceRequest: one(maintenanceRequests, {
    fields: [workOrders.maintenanceRequestId],
    references: [maintenanceRequests.id],
  }),
  logs: many(workLogs),
}));

export const workLogsRelations = relations(workLogs, ({ one }) => ({
  workOrder: one(workOrders, {
    fields: [workLogs.workOrderId],
    references: [workOrders.id],
  }),
}));

export const assetInventoryRelations = relations(assetInventory, ({ one }) => ({
  organization: one(organizations, {
    fields: [assetInventory.organizationId],
    references: [organizations.id],
  }),
  property: one(properties, {
    fields: [assetInventory.propertyId],
    references: [properties.id],
  }),
  block: one(blocks, {
    fields: [assetInventory.blockId],
    references: [blocks.id],
  }),
}));

export const contactsRelations = relations(contacts, ({ one }) => ({
  organization: one(organizations, {
    fields: [contacts.organizationId],
    references: [organizations.id],
  }),
  linkedUser: one(users, {
    fields: [contacts.linkedUserId],
    references: [users.id],
  }),
}));

// Tags system
export const tags = pgTable("tags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  name: varchar("name").notNull(),
  color: varchar("color"), // Hex color code for the tag
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Tag join tables
export const blockTags = pgTable("block_tags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  blockId: varchar("block_id").notNull(),
  tagId: varchar("tag_id").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const propertyTags = pgTable("property_tags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  propertyId: varchar("property_id").notNull(),
  tagId: varchar("tag_id").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const userTags = pgTable("user_tags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  tagId: varchar("tag_id").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const complianceDocumentTags = pgTable("compliance_document_tags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  complianceDocumentId: varchar("compliance_document_id").notNull(),
  tagId: varchar("tag_id").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const assetInventoryTags = pgTable("asset_inventory_tags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  assetInventoryId: varchar("asset_inventory_id").notNull(),
  tagId: varchar("tag_id").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const maintenanceRequestTags = pgTable("maintenance_request_tags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  maintenanceRequestId: varchar("maintenance_request_id").notNull(),
  tagId: varchar("tag_id").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const contactTags = pgTable("contact_tags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  contactId: varchar("contact_id").notNull(),
  tagId: varchar("tag_id").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

// Tag schemas
export const insertTagSchema = createInsertSchema(tags).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type Tag = typeof tags.$inferSelect;
export type InsertTag = z.infer<typeof insertTagSchema>;

// Tag relations
export const tagsRelations = relations(tags, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [tags.organizationId],
    references: [organizations.id],
  }),
  blockTags: many(blockTags),
  propertyTags: many(propertyTags),
  userTags: many(userTags),
  complianceDocumentTags: many(complianceDocumentTags),
  assetInventoryTags: many(assetInventoryTags),
  maintenanceRequestTags: many(maintenanceRequestTags),
  contactTags: many(contactTags),
}));

export const blockTagsRelations = relations(blockTags, ({ one }) => ({
  block: one(blocks, {
    fields: [blockTags.blockId],
    references: [blocks.id],
  }),
  tag: one(tags, {
    fields: [blockTags.tagId],
    references: [tags.id],
  }),
}));

export const propertyTagsRelations = relations(propertyTags, ({ one }) => ({
  property: one(properties, {
    fields: [propertyTags.propertyId],
    references: [properties.id],
  }),
  tag: one(tags, {
    fields: [propertyTags.tagId],
    references: [tags.id],
  }),
}));

export const userTagsRelations = relations(userTags, ({ one }) => ({
  user: one(users, {
    fields: [userTags.userId],
    references: [users.id],
  }),
  tag: one(tags, {
    fields: [userTags.tagId],
    references: [tags.id],
  }),
}));

export const complianceDocumentTagsRelations = relations(complianceDocumentTags, ({ one }) => ({
  complianceDocument: one(complianceDocuments, {
    fields: [complianceDocumentTags.complianceDocumentId],
    references: [complianceDocuments.id],
  }),
  tag: one(tags, {
    fields: [complianceDocumentTags.tagId],
    references: [tags.id],
  }),
}));

export const assetInventoryTagsRelations = relations(assetInventoryTags, ({ one }) => ({
  assetInventory: one(assetInventory, {
    fields: [assetInventoryTags.assetInventoryId],
    references: [assetInventory.id],
  }),
  tag: one(tags, {
    fields: [assetInventoryTags.tagId],
    references: [tags.id],
  }),
}));

export const maintenanceRequestTagsRelations = relations(maintenanceRequestTags, ({ one }) => ({
  maintenanceRequest: one(maintenanceRequests, {
    fields: [maintenanceRequestTags.maintenanceRequestId],
    references: [maintenanceRequests.id],
  }),
  tag: one(tags, {
    fields: [maintenanceRequestTags.tagId],
    references: [tags.id],
  }),
}));

export const contactTagsRelations = relations(contactTags, ({ one }) => ({
  contact: one(contacts, {
    fields: [contactTags.contactId],
    references: [contacts.id],
  }),
  tag: one(tags, {
    fields: [contactTags.tagId],
    references: [tags.id],
  }),
}));

// Dashboard Preferences
export const dashboardPreferences = pgTable("dashboard_preferences", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  enabledPanels: jsonb("enabled_panels").notNull().default('["stats", "inspections", "compliance", "maintenance"]'),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertDashboardPreferencesSchema = createInsertSchema(dashboardPreferences).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type DashboardPreferences = typeof dashboardPreferences.$inferSelect;
export type InsertDashboardPreferences = z.infer<typeof insertDashboardPreferencesSchema>;

// ==================== ADDITIONAL VALIDATION SCHEMAS ====================

// Organization validation schemas
export const createOrganizationSchema = z.object({
  name: z.string().min(1, "Organization name is required").max(255),
});

// Team management validation schemas
export const createTeamMemberSchema = z.object({
  email: z.string().email("Invalid email address"),
  firstName: z.string().min(1).max(255).optional(),
  lastName: z.string().min(1).max(255).optional(),
  username: z.string().min(3, "Username must be at least 3 characters").max(100),
  password: z.string().min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`),
  role: z.enum(["owner", "clerk", "compliance", "contractor", "tenant", "maintenance_admin"]), // Include tenant for tenant user creation
  phone: z.string().max(50).optional(),
  address: z.union([
    z.object({
      street: z.string().optional(),
      city: z.string().optional(),
      state: z.string().optional(),
      postalCode: z.string().optional(),
      country: z.string().optional(),
      formatted: z.string().optional(),
    }),
    z.string(),
    z.undefined()
  ]).optional(),
  skills: z.array(z.string()).optional(),
  education: z.string().optional(),
  profileImageUrl: z.union([z.string().url(), z.string().startsWith("/objects/"), z.literal("")]).optional(),
  certificateUrls: z.array(z.union([z.string().url(), z.string().startsWith("/objects/"), z.literal("")])).optional(),
});

export const updateTeamMemberSchema = z.object({
  firstName: z.string().min(1).max(255).optional(),
  lastName: z.string().min(1).max(255).optional(),
  email: z.string().email().optional(),
  username: z.string().min(3, "Username must be at least 3 characters").max(100).optional(),
  password: z.string().min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`).optional(),
  phone: z.string().max(50).optional(),
  address: z.object({
    street: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    postalCode: z.string().optional(),
    country: z.string().optional(),
    formatted: z.string().optional(),
  }).optional(),
  skills: z.array(z.string()).optional(),
  education: z.string().optional(),
  profileImageUrl: z.union([z.string().url(), z.string().startsWith("/objects/"), z.literal("")]).optional(),
  certificateUrls: z.array(z.union([z.string().url(), z.string().startsWith("/objects/"), z.literal("")])).optional(),
  role: z.enum(["owner", "clerk", "compliance", "contractor", "maintenance_admin"]).optional(), // Tenants managed via Contacts
});

export const updateUserRoleSchema = z.object({
  role: z.enum(["owner", "clerk", "compliance", "contractor", "maintenance_admin"]), // Tenants managed via Contacts
});

export const updateUserStatusSchema = z.object({
  isActive: z.boolean(),
});

export const updateSelfProfileSchema = z.object({
  biometricEnabled: z.boolean().optional(),
  firstName: z.string().min(1).max(255).optional(),
  lastName: z.string().min(1).max(255).optional(),
  phone: z.string().max(50).optional(),
  profileImageUrl: z.union([z.string().url(), z.string().startsWith("/objects/"), z.literal("")]).optional(),
  skills: z.array(z.string()).optional(),
  qualifications: z.array(z.string()).optional(),
});

// User document update schema
export const updateUserDocumentSchema = z.object({
  documentName: z.string().min(1).max(255).optional(),
  documentType: z.string().max(100).optional(),
  expiryDate: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});
export type UpdateUserDocument = z.infer<typeof updateUserDocumentSchema>;

// Property update schema
export const updatePropertySchema = z.object({
  name: z.string().min(1).max(255).optional(),
  address: z.string().min(1).optional(),
  propertyType: z.string().nullable().optional(),
  blockId: z.string().nullable().optional(),
  imageUrl: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  bedrooms: roomCountFieldSchema.optional(),
  kitchens: roomCountFieldSchema.optional(),
  bathrooms: roomCountFieldSchema.optional(),
  livingRooms: roomCountFieldSchema.optional(),
  floorPlanUrl: z.string().nullable().optional(),
  floorPlanMimeType: z.string().max(128).nullable().optional(),
  floorPlanFileName: z.string().max(512).nullable().optional(),
  hmoClassification: hmoClassificationSchema,
});

// Compliance update schema
export const updateComplianceDocumentSchema = z.object({
  documentType: z.string().min(1).optional(),
  documentUrl: z.string().url().optional(),
  expiryDate: z.string().datetime().optional().nullable(),
  propertyId: z.string().nullable().optional(),
  blockId: z.string().nullable().optional(),
});

// Maintenance update schema
export const updateMaintenanceRequestSchema = z.object({
  title: z.string().min(1).max(255).optional(),
  description: z.string().optional().nullable(),
  status: z.enum(["open", "in_progress", "completed", "closed"]).optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
  category: z.string().nullable().optional(),
  assignedTo: z.string().nullable().optional(),
  photoUrls: z.array(z.string()).optional(),
  aiSuggestedFixes: z.string().optional().nullable(),
  verificationStatus: z
    .enum(["none", "awaiting_verification", "verified", "rejected"])
    .optional(),
  verificationNotes: z.string().optional().nullable(),
});

// AI operation validation schemas
export const analyzePhotoSchema = z.object({
  itemId: z.string().uuid("Invalid inspection item ID"),
});

export const inspectFieldSchema = z.object({
  inspectionId: z.string().uuid("Invalid inspection ID"),
  fieldKey: z.string().min(1, "Field key is required"),
  fieldLabel: z.string().min(1, "Field label is required"),
  fieldDescription: z.string().optional(),
  sectionName: z.string().optional(),
  photos: z.array(z.string().min(1, "Photo path or URL is required")).min(1, "At least one photo is required"),
});

export const generateComparisonSchema = z.object({
  propertyId: z.string().uuid("Invalid property ID"),
  checkInInspectionId: z.string().uuid("Invalid check-in inspection ID"),
  checkOutInspectionId: z.string().uuid("Invalid check-out inspection ID"),
});

export const analyzeMaintenanceImageSchema = z.object({
  imageUrl: z.string().min(1, "Image URL is required"),
  issueDescription: z.string().optional(),
});

// Contact update schema (for PATCH route)
export const updateContactSchema = z.object({
  type: z.enum(["internal", "contractor", "lead", "company", "partner", "vendor", "tenant", "other"]).optional(),
  firstName: z.string().min(1).max(255).optional(),
  lastName: z.string().min(1).max(255).optional(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  countryCode: z.string().optional(),
  companyName: z.string().optional(),
  jobTitle: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  postalCode: z.string().optional(),
  country: z.string().optional(),
  website: z.string().url().optional(),
  notes: z.string().optional(),
  profileImageUrl: z.string().url().optional(),
  tags: z.array(z.string()).optional(),
  linkedUserId: z.string().optional(),
  vettingStatus: z.enum(["unverified", "pending", "approved", "rejected", "expired"]).optional(),
  insuranceExpiryDate: z.coerce.date().nullable().optional(),
  competencies: z.array(z.string()).optional(),
  skills: z.array(z.string()).optional(),
});

// Tag update schema
export const updateTagSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  color: z.string().regex(/^#[0-9A-F]{6}$/i, "Invalid color hex code").optional(),
});

// Dashboard preferences update schema
export const updateDashboardPreferencesSchema = z.object({
  enabledPanels: z.array(z.string()).min(1, "At least one panel must be enabled"),
});

// Template category update schema
export const updateTemplateCategorySchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().optional(),
  color: z.string().regex(/^#[0-9A-F]{6}$/i, "Invalid color hex code").optional(),
});

// Inspection update schema
export const updateInspectionSchema = z.object({
  status: z.enum(["scheduled", "in_progress", "completed", "reviewed"]).optional(),
  type: z.enum(["check_in", "check_out", "hmo", "routine", "maintenance", "esg_sustainability_inspection", "fire_hazard_assessment", "maintenance_inspection", "damage", "emergency", "safety_compliance", "compliance_regulatory", "pre_purchase", "specialized"]).optional(),
  scheduledDate: z.string().optional(),
  startedAt: z.string().datetime().optional(),
  completedDate: z.string().datetime().optional(),
  submittedAt: z.string().datetime().optional(),
  inspectorId: z.string().optional(),
  notes: z.string().optional(),
});

// Block update schema
export const updateBlockSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  address: z.string().min(1).optional(),
  notes: z.string().optional().nullable(),
  imageUrl: z.string().optional().nullable(),
  managerUserId: z.string().optional().nullable(),
  useType: z.string().max(64).optional().nullable(),
  status: z.string().max(64).optional().nullable(),
  storeys: z.number().int().min(0).max(200).optional().nullable(),
  heightMetres: z
    .union([z.string(), z.number()])
    .optional()
    .nullable()
    .transform((v) => {
      if (v === null || v === undefined || v === "") return null;
      const n = typeof v === "number" ? v : Number.parseFloat(v);
      return Number.isFinite(n) ? String(n) : null;
    }),
  uprn: z.string().max(64).optional().nullable(),
  reference: z.string().max(128).optional().nullable(),
  managementStart: z.preprocess(
    (v) => (v === "" || v === undefined ? null : v),
    z.coerce.date().nullable().optional(),
  ),
  managementEnd: z.preprocess(
    (v) => (v === "" || v === undefined ? null : v),
    z.coerce.date().nullable().optional(),
  ),
  dutyholderNotes: z.string().optional().nullable(),
  emergencyContacts: z
    .array(
      z.object({
        name: z.string().optional(),
        role: z.string().optional(),
        phone: z.string().optional(),
        email: z.string().optional(),
      }),
    )
    .optional()
    .nullable(),
  assessedBuildingClassification: z.string().max(64).optional().nullable(),
});

// Subscription Plans
export const plans = pgTable("plans", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  code: planCodeEnum("code").notNull().unique(),
  name: varchar("name", { length: 100 }).notNull(),
  monthlyPriceGbp: integer("monthly_price_gbp").notNull(), // Price in pence
  annualPriceGbp: integer("annual_price_gbp"), // Price in pence (nullable for plans without annual option)
  monthlyPriceUsd: integer("monthly_price_usd"), // Price in cents
  annualPriceUsd: integer("annual_price_usd"), // Price in cents
  monthlyPriceAed: integer("monthly_price_aed"), // Price in fils
  annualPriceAed: integer("annual_price_aed"), // Price in fils
  includedInspections: integer("included_inspections").notNull().default(0), // Renamed from credits
  includedCredits: integer("included_credits").notNull(), // Kept for backward compatibility
  softCap: integer("soft_cap").default(5000), // Fair usage limit for "unlimited" plans
  topupPricePerInspectionGbp: integer("topup_price_per_inspection_gbp"), // Tier-based top-up price in pence
  topupPricePerInspectionUsd: integer("topup_price_per_inspection_usd"), // Tier-based top-up price in cents
  topupPricePerInspectionAed: integer("topup_price_per_inspection_aed"), // Tier-based top-up price in fils
  stripePriceIdMonthlyGbp: varchar("stripe_price_id_monthly_gbp"),
  stripePriceIdAnnualGbp: varchar("stripe_price_id_annual_gbp"),
  stripePriceIdMonthlyUsd: varchar("stripe_price_id_monthly_usd"),
  stripePriceIdAnnualUsd: varchar("stripe_price_id_annual_usd"),
  stripePriceIdMonthlyAed: varchar("stripe_price_id_monthly_aed"),
  stripePriceIdAnnualAed: varchar("stripe_price_id_annual_aed"),
  isCustom: boolean("is_custom").default(false),
  isActive: boolean("is_active").default(true),
  sortOrder: integer("sort_order").default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertPlanSchema = createInsertSchema(plans).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type Plan = typeof plans.$inferSelect;
export type InsertPlan = z.infer<typeof insertPlanSchema>;

// Country Pricing Overrides
export const countryPricingOverrides = pgTable("country_pricing_overrides", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  countryCode: varchar("country_code", { length: 2 }).notNull(), // ISO 3166-1 alpha-2
  planId: varchar("plan_id").notNull(),
  currency: currencyEnum("currency").notNull(),
  monthlyPriceMinorUnits: integer("monthly_price_minor_units").notNull(), // Price in smallest currency unit (pence, cents, fils)
  includedCreditsOverride: integer("included_credits_override"),
  topupPricePerCreditMinorUnits: integer("topup_price_per_credit_minor_units"), // Per-credit price for top-ups
  activeFrom: timestamp("active_from").notNull().defaultNow(),
  activeTo: timestamp("active_to"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_country_pricing_country_plan").on(table.countryCode, table.planId),
]);

export const insertCountryPricingOverrideSchema = createInsertSchema(countryPricingOverrides).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type CountryPricingOverride = typeof countryPricingOverrides.$inferSelect;
export type InsertCountryPricingOverride = z.infer<typeof insertCountryPricingOverrideSchema>;

// Credit Bundles (Add-on Packages)
export const creditBundles = pgTable("credit_bundles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name", { length: 100 }).notNull(),
  credits: integer("credits").notNull(), // Number of inspections in bundle (100, 500, 1000)
  priceGbp: integer("price_gbp").notNull(), // Base price in pence (for freelancer tier)
  priceUsd: integer("price_usd").notNull(), // Base price in cents (for freelancer tier)
  priceAed: integer("price_aed").notNull(), // Base price in fils (for freelancer tier)
  sortOrder: integer("sort_order").default(0),
  isPopular: boolean("is_popular").default(false),
  discountLabel: varchar("discount_label", { length: 50 }),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const bundleTierPricing = pgTable("bundle_tier_pricing", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  bundleId: varchar("bundle_id").notNull(),
  planCode: planCodeEnum("plan_code").notNull(), // Which plan tier this price applies to
  priceGbp: integer("price_gbp").notNull(), // Price in pence for this tier
  priceUsd: integer("price_usd").notNull(), // Price in cents for this tier
  priceAed: integer("price_aed").notNull(), // Price in fils for this tier
  stripePriceIdGbp: varchar("stripe_price_id_gbp"),
  stripePriceIdUsd: varchar("stripe_price_id_usd"),
  stripePriceIdAed: varchar("stripe_price_id_aed"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_bundle_tier_pricing_bundle").on(table.bundleId),
  index("idx_bundle_tier_pricing_plan").on(table.planCode),
]);

export const insertCreditBundleSchema = createInsertSchema(creditBundles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type CreditBundle = typeof creditBundles.$inferSelect;
export type InsertCreditBundle = z.infer<typeof insertCreditBundleSchema>;

export const insertBundleTierPricingSchema = createInsertSchema(bundleTierPricing).omit({
  id: true,
  createdAt: true,
});
export type BundleTierPricing = typeof bundleTierPricing.$inferSelect;
export type InsertBundleTierPricing = z.infer<typeof insertBundleTierPricingSchema>;


// Cancellation reason for subscriptions
export const cancellationReasonEnum = pgEnum("cancellation_reason", [
  "too_expensive",
  "missing_features",
  "not_using_enough",
  "switching_provider",
  "support_issues",
  "other"
]);

// Subscriptions
export const subscriptions = pgTable("subscriptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  planSnapshotJson: jsonb("plan_snapshot_json").$type<{
    planId: string;
    planCode: string;
    planName: string;
    monthlyPrice: number;
    annualPrice?: number;
    includedCredits: number;
    includedInspections: number;
    currency: string;
  }>().notNull(),
  stripeSubscriptionId: varchar("stripe_subscription_id").unique(),
  stripeCustomerId: varchar("stripe_customer_id"),
  billingInterval: billingIntervalEnum("billing_interval").notNull().default("monthly"),
  billingCycleAnchor: timestamp("billing_cycle_anchor").notNull(),
  currentPeriodStart: timestamp("current_period_start").notNull(),
  currentPeriodEnd: timestamp("current_period_end").notNull(),
  status: subscriptionStatusEnum("status").notNull().default("active"),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").default(false),
  cancellationReason: cancellationReasonEnum("cancellation_reason"),
  cancellationReasonText: text("cancellation_reason_text"),
  cancelledAt: timestamp("cancelled_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_subscriptions_org").on(table.organizationId),
  index("idx_subscriptions_period_end").on(table.currentPeriodEnd),
]);

export const insertSubscriptionSchema = createInsertSchema(subscriptions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type Subscription = typeof subscriptions.$inferSelect;
export type InsertSubscription = z.infer<typeof insertSubscriptionSchema>;

// Credit Batches (for FIFO consumption and rollover tracking)
export const creditBatches = pgTable("credit_batches", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  grantedQuantity: integer("granted_quantity").notNull(),
  remainingQuantity: integer("remaining_quantity").notNull(),
  grantSource: creditSourceEnum("grant_source").notNull(), // plan_inclusion, topup, admin_grant
  grantedAt: timestamp("granted_at").notNull().defaultNow(),
  expiresAt: timestamp("expires_at"), // null for non-expiring batches
  unitCostMinorUnits: integer("unit_cost_minor_units"), // For valuation
  rolled: boolean("rolled").default(false), // Indicates if this batch came from a rollover
  /** Nov 2026: inspection | sms (defaults inspection for legacy rows) */
  creditKind: varchar("credit_kind", { length: 32 }).notNull().default("inspection"),
  /** Unique per organisation and kind: the same grant can never be issued twice. */
  grantKey: varchar("grant_key", { length: 255 }),
  metadataJson: jsonb("metadata_json").$type<{
    subscriptionId?: string;
    topupOrderId?: string;
    adminNotes?: string;
    /** signup_bonus credits do not count as paid entitlement */
    kind?: string;
    creditKind?: string;
    [key: string]: unknown;
  }>(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_credit_batches_org_expires").on(table.organizationId, table.expiresAt),
  index("idx_credit_batches_org_granted").on(table.organizationId, table.grantedAt),
  index("idx_credit_batches_org_kind_expires").on(table.organizationId, table.creditKind, table.expiresAt),
  uniqueIndex("uidx_credit_batches_grant_key").on(table.organizationId, table.creditKind, table.grantKey),
]);

export const insertCreditBatchSchema = createInsertSchema(creditBatches).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type CreditBatch = typeof creditBatches.$inferSelect;
export type InsertCreditBatch = z.infer<typeof insertCreditBatchSchema>;

// Credit Ledger (transaction log for all credit movements)
export const creditLedger = pgTable("credit_ledger", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  createdBy: varchar("created_by"), // User who initiated this transaction (for purchases, admin grants, etc.)
  source: creditSourceEnum("source").notNull(),
  quantity: integer("quantity").notNull(), // Positive for grants, negative for consumption
  batchId: varchar("batch_id"), // Links to credit_batches
  unitCostMinorUnits: integer("unit_cost_minor_units"), // For valuation
  notes: text("notes"),
  linkedEntityType: varchar("linked_entity_type"), // e.g., "inspection", "topup_order"
  linkedEntityId: varchar("linked_entity_id"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_credit_ledger_org_created").on(table.organizationId, table.createdAt),
  index("idx_credit_ledger_batch").on(table.batchId),
]);

export const insertCreditLedgerSchema = createInsertSchema(creditLedger).omit({
  id: true,
  createdAt: true,
});
export type CreditLedger = typeof creditLedger.$inferSelect;
export type InsertCreditLedger = z.infer<typeof insertCreditLedgerSchema>;

// Top-up Orders
export const topupOrders = pgTable("topup_orders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  packSize: integer("pack_size").notNull(), // 100, 500, 1000, or custom
  currency: currencyEnum("currency").notNull(),
  unitPriceMinorUnits: integer("unit_price_minor_units").notNull(),
  totalPriceMinorUnits: integer("total_price_minor_units").notNull(),
  stripePaymentIntentId: varchar("stripe_payment_intent_id"),
  status: topupStatusEnum("status").notNull().default("pending"),
  deliveredBatchId: varchar("delivered_batch_id"), // Links to credit_batches when delivered
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_topup_orders_org").on(table.organizationId),
]);

export const insertTopupOrderSchema = createInsertSchema(topupOrders).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type TopupOrder = typeof topupOrders.$inferSelect;
export type InsertTopupOrder = z.infer<typeof insertTopupOrderSchema>;

/** Org-level SMS body templates for tenant notifications (TextMagic). */
export const organizationSmsTemplates = pgTable("organization_sms_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull().unique(),
  rentPreDue1Body: text("rent_pre_due_1_body"),
  rentPreDue2Body: text("rent_pre_due_2_body"),
  rentPreDue3Body: text("rent_pre_due_3_body"),
  rentOverdueBody: text("rent_overdue_body"),
  comparisonReportBody: text("comparison_report_body"),
  checkInInspectionBody: text("check_in_inspection_body"),
  checkOutInspectionBody: text("check_out_inspection_body"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export type OrganizationSmsTemplates = typeof organizationSmsTemplates.$inferSelect;

/** Idempotent SMS delivery ledger (TextMagic). */
export const smsDeliveryLog = pgTable("sms_delivery_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  tenantUserId: varchar("tenant_user_id"),
  eventType: varchar("event_type", { length: 60 }).notNull(),
  eventKey: varchar("event_key", { length: 200 }).notNull(),
  recipientPhone: varchar("recipient_phone", { length: 40 }),
  status: varchar("status", { length: 30 }).notNull().default("pending"),
  lastError: text("last_error"),
  providerMessageId: varchar("provider_message_id", { length: 100 }),
  sentAt: timestamp("sent_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  uniqueIndex("sms_delivery_log_claim_uidx").on(
    table.organizationId,
    table.eventType,
    table.eventKey,
  ),
  index("idx_sms_delivery_log_org").on(table.organizationId, table.createdAt),
]);

export type SmsDeliveryLog = typeof smsDeliveryLog.$inferSelect;

// Message Templates (for broadcasting to tenants)
export const messageTemplates = pgTable("message_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  subject: varchar("subject", { length: 500 }).notNull(),
  body: text("body").notNull(),
  description: text("description"),
  variables: text("variables").array(),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: varchar("created_by").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertMessageTemplateSchema = createInsertSchema(messageTemplates).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const updateMessageTemplateSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  subject: z.string().min(1).max(500).optional(),
  body: z.string().min(1).optional(),
  description: z.string().optional(),
  variables: z.array(z.string()).optional(),
  isActive: z.boolean().optional(),
});

export type MessageTemplate = typeof messageTemplates.$inferSelect;
export type InsertMessageTemplate = z.infer<typeof insertMessageTemplateSchema>;
export type UpdateMessageTemplate = z.infer<typeof updateMessageTemplateSchema>;

// Knowledge Base Documents (for AI chatbot)
export const knowledgeBaseDocuments = pgTable("knowledge_base_documents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: varchar("title", { length: 500 }).notNull(),
  fileName: varchar("file_name", { length: 500 }).notNull(),
  fileUrl: varchar("file_url", { length: 1000 }).notNull(),
  fileType: varchar("file_type", { length: 100 }).notNull(), // pdf, docx, txt
  fileSizeBytes: integer("file_size_bytes").notNull(),
  extractedText: text("extracted_text"), // Full text content
  category: varchar("category", { length: 255 }), // e.g., "User Guide", "Best Practices", "Compliance"
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
  uploadedBy: varchar("uploaded_by").notNull(), // admin user ID
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_kb_docs_active").on(table.isActive),
  index("idx_kb_docs_category").on(table.category),
]);

export const insertKnowledgeBaseDocumentSchema = createInsertSchema(knowledgeBaseDocuments).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type KnowledgeBaseDocument = typeof knowledgeBaseDocuments.$inferSelect;
export type InsertKnowledgeBaseDocument = z.infer<typeof insertKnowledgeBaseDocumentSchema>;

// Chat Conversations (for AI chatbot)
export const chatConversations = pgTable("chat_conversations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  userId: varchar("user_id").notNull(), // User who started the conversation
  title: varchar("title", { length: 500 }), // Auto-generated from first message
  isActive: boolean("is_active").notNull().default(true),
  ivyMaintenanceStatus: varchar("ivy_maintenance_status", { length: 32 }),
  ivyMaintenanceIssue: text("ivy_maintenance_issue"),
  ivySuggestedFixes: text("ivy_suggested_fixes"),
  ivyIntakeDraft: jsonb("ivy_intake_draft"),
  ivyMaintenanceChatId: varchar("ivy_maintenance_chat_id"),
  ivyMaintenanceRequestId: varchar("ivy_maintenance_request_id"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_chat_conversations_user").on(table.userId),
  index("idx_chat_conversations_org").on(table.organizationId),
]);

export const insertChatConversationSchema = createInsertSchema(chatConversations).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type ChatConversation = typeof chatConversations.$inferSelect;
export type InsertChatConversation = z.infer<typeof insertChatConversationSchema>;

// Chat Messages (for AI chatbot)
export const chatMessages = pgTable("chat_messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  conversationId: varchar("conversation_id").notNull(),
  role: varchar("role", { length: 50 }).notNull(), // "user" or "assistant"
  content: text("content").notNull(),
  imageUrl: varchar("image_url"), // If user uploaded image
  sourceDocs: text("source_docs").array(), // IDs of knowledge base docs used
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_chat_messages_conversation").on(table.conversationId),
]);

export const insertChatMessageSchema = createInsertSchema(chatMessages).omit({
  id: true,
  createdAt: true,
});

export type ChatMessage = typeof chatMessages.$inferSelect;
export type InsertChatMessage = z.infer<typeof insertChatMessageSchema>;

// Export types for the new schemas
export type CreateOrganization = z.infer<typeof createOrganizationSchema>;
export type CreateTeamMember = z.infer<typeof createTeamMemberSchema>;
export type UpdateTeamMember = z.infer<typeof updateTeamMemberSchema>;
export type UpdateUserRole = z.infer<typeof updateUserRoleSchema>;
export type UpdateUserStatus = z.infer<typeof updateUserStatusSchema>;
export type UpdateSelfProfile = z.infer<typeof updateSelfProfileSchema>;
export type UpdateProperty = z.infer<typeof updatePropertySchema>;
export type UpdateComplianceDocument = z.infer<typeof updateComplianceDocumentSchema>;
export type UpdateMaintenanceRequest = z.infer<typeof updateMaintenanceRequestSchema>;
export type AnalyzePhoto = z.infer<typeof analyzePhotoSchema>;
export type InspectField = z.infer<typeof inspectFieldSchema>;
export type GenerateComparison = z.infer<typeof generateComparisonSchema>;
export type AnalyzeMaintenanceImage = z.infer<typeof analyzeMaintenanceImageSchema>;
export type UpdateContact = z.infer<typeof updateContactSchema>;
export type UpdateTag = z.infer<typeof updateTagSchema>;
export type UpdateDashboardPreferences = z.infer<typeof updateDashboardPreferencesSchema>;
export type UpdateTemplateCategory = z.infer<typeof updateTemplateCategorySchema>;
export type UpdateInspection = z.infer<typeof updateInspectionSchema>;
export type UpdateBlock = z.infer<typeof updateBlockSchema>;

// ==================== FEEDBACK SYSTEM ====================

// Feedback enums
export const feedbackPriorityEnum = pgEnum("feedback_priority", ["low", "medium", "high"]);
export const feedbackCategoryEnum = pgEnum("feedback_category", ["bug", "feature", "improvement"]);
export const feedbackStatusEnum = pgEnum("feedback_status", ["new", "in_review", "in_progress", "completed", "rejected"]);

// Feedback submissions
export const feedbackSubmissions = pgTable("feedback_submissions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description").notNull(),
  priority: feedbackPriorityEnum("priority").notNull().default("medium"),
  category: feedbackCategoryEnum("category").notNull().default("feature"),
  status: feedbackStatusEnum("status").notNull().default("new"),
  userId: varchar("user_id").notNull(),
  userEmail: varchar("user_email").notNull(),
  userName: varchar("user_name"),
  organizationId: varchar("organization_id"),
  organizationName: varchar("organization_name"),
  assignedTo: varchar("assigned_to"),
  assignedDepartment: varchar("assigned_department"),
  resolutionNotes: text("resolution_notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
  resolvedAt: timestamp("resolved_at"),
}, (table) => [
  index("idx_feedback_user").on(table.userId),
  index("idx_feedback_status").on(table.status),
  index("idx_feedback_category").on(table.category),
  index("idx_feedback_priority").on(table.priority),
  index("idx_feedback_created").on(table.createdAt),
]);

export const insertFeedbackSchema = createInsertSchema(feedbackSubmissions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  resolvedAt: true,
});

export const updateFeedbackSchema = z.object({
  status: z.enum(["new", "in_review", "in_progress", "completed", "rejected"]).optional(),
  assignedTo: z.string().optional().nullable(),
  assignedDepartment: z.string().optional().nullable(),
  resolutionNotes: z.string().optional().nullable(),
});

export type FeedbackSubmission = typeof feedbackSubmissions.$inferSelect;
export type InsertFeedback = z.infer<typeof insertFeedbackSchema>;
export type UpdateFeedback = z.infer<typeof updateFeedbackSchema>;

// Central team configuration for notifications
export const centralTeamConfig = pgTable("central_team_config", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  notificationEmail: varchar("notification_email").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertCentralTeamConfigSchema = createInsertSchema(centralTeamConfig).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type CentralTeamConfig = typeof centralTeamConfig.$inferSelect;
export type InsertCentralTeamConfig = z.infer<typeof insertCentralTeamConfigSchema>;

// Notifications table for real-time alerts to tenants
export const notifications = pgTable("notifications", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(), // User to receive the notification (typically tenant)
  organizationId: varchar("organization_id").notNull(),
  type: varchar("type").notNull(), // e.g., "comparison_report_created"
  title: varchar("title").notNull(),
  message: text("message").notNull(),
  data: jsonb("data"), // Additional data like reportId, propertyId, etc.
  isRead: boolean("is_read").notNull().default(false),
  readAt: timestamp("read_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("notifications_user_id_idx").on(table.userId),
  index("notifications_user_read_idx").on(table.userId, table.isRead),
  index("notifications_organization_id_idx").on(table.organizationId),
]);

export const insertNotificationSchema = createInsertSchema(notifications).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type Notification = typeof notifications.$inferSelect;
export type InsertNotification = z.infer<typeof insertNotificationSchema>;

// ==================== COMMUNITY DISCUSSIONS ====================

// Community enums
export const communityGroupStatusEnum = pgEnum("community_group_status", ["pending", "approved", "rejected", "archived"]);
export const communityPostStatusEnum = pgEnum("community_post_status", ["visible", "hidden", "flagged", "removed"]);
export const communityFlagReasonEnum = pgEnum("community_flag_reason", ["spam", "offensive", "harassment", "misinformation", "other"]);
export const communityModerationActionEnum = pgEnum("community_moderation_action", ["approved", "rejected", "hidden", "restored", "removed", "warned"]);

// Community Rules - versioned rules that tenants must agree to
export const communityRules = pgTable("community_rules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  version: integer("version").notNull().default(1),
  rulesText: text("rules_text").notNull(), // Markdown/HTML content of rules
  isActive: boolean("is_active").notNull().default(true),
  createdBy: varchar("created_by").notNull(), // User ID of operator who created
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_community_rules_org").on(table.organizationId),
  index("idx_community_rules_active").on(table.organizationId, table.isActive),
]);

export const insertCommunityRulesSchema = createInsertSchema(communityRules).omit({
  id: true,
  createdAt: true,
});

export type CommunityRules = typeof communityRules.$inferSelect;
export type InsertCommunityRules = z.infer<typeof insertCommunityRulesSchema>;

// Community Rule Acceptances - track which tenants accepted which version
export const communityRuleAcceptances = pgTable("community_rule_acceptances", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(), // User ID of tenant
  organizationId: varchar("organization_id").notNull(),
  ruleVersion: integer("rule_version").notNull(),
  acceptedAt: timestamp("accepted_at").defaultNow(),
}, (table) => [
  index("idx_rule_acceptances_tenant").on(table.tenantId),
  index("idx_rule_acceptances_org").on(table.organizationId),
]);

export const insertCommunityRuleAcceptanceSchema = createInsertSchema(communityRuleAcceptances).omit({
  id: true,
  acceptedAt: true,
});

export type CommunityRuleAcceptance = typeof communityRuleAcceptances.$inferSelect;
export type InsertCommunityRuleAcceptance = z.infer<typeof insertCommunityRuleAcceptanceSchema>;

// Community Tenant Blocks - track blocked tenants who cannot post in community
export const communityTenantBlocks = pgTable("community_tenant_blocks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  tenantUserId: varchar("tenant_user_id").notNull(), // User ID of blocked tenant
  blockedByUserId: varchar("blocked_by_user_id").notNull(), // User ID of operator who blocked
  reason: text("reason"), // Optional reason for blocking
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_tenant_blocks_org").on(table.organizationId),
  index("idx_tenant_blocks_tenant").on(table.tenantUserId),
]);

export const insertCommunityTenantBlockSchema = createInsertSchema(communityTenantBlocks).omit({
  id: true,
  createdAt: true,
});

export type CommunityTenantBlock = typeof communityTenantBlocks.$inferSelect;
export type InsertCommunityTenantBlock = z.infer<typeof insertCommunityTenantBlockSchema>;

// Community Groups - discussion groups created by tenants (scoped to block)
export const communityGroups = pgTable("community_groups", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  blockId: varchar("block_id").notNull(), // Scoped to a block
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  coverImageUrl: varchar("cover_image_url"),
  status: communityGroupStatusEnum("status").notNull().default("pending"),
  createdBy: varchar("created_by").notNull(), // Tenant who created the group
  ruleVersionAgreedAt: integer("rule_version_agreed_at"), // Version of rules agreed when creating
  approvedBy: varchar("approved_by"), // Operator who approved
  approvedAt: timestamp("approved_at"),
  rejectionReason: text("rejection_reason"),
  memberCount: integer("member_count").default(0),
  postCount: integer("post_count").default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_community_groups_org").on(table.organizationId),
  index("idx_community_groups_block").on(table.blockId),
  index("idx_community_groups_status").on(table.status),
  index("idx_community_groups_creator").on(table.createdBy),
]);

export const insertCommunityGroupSchema = createInsertSchema(communityGroups).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  approvedBy: true,
  approvedAt: true,
  memberCount: true,
  postCount: true,
});

export const updateCommunityGroupSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().optional(),
  coverImageUrl: z.string().optional().nullable(),
  status: z.enum(["pending", "approved", "rejected", "archived"]).optional(),
  rejectionReason: z.string().optional().nullable(),
});

export type CommunityGroup = typeof communityGroups.$inferSelect;
export type InsertCommunityGroup = z.infer<typeof insertCommunityGroupSchema>;
export type UpdateCommunityGroup = z.infer<typeof updateCommunityGroupSchema>;

// Community Group Members - tenants who joined a group
export const communityGroupMembers = pgTable("community_group_members", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  groupId: varchar("group_id").notNull(),
  tenantId: varchar("tenant_id").notNull(),
  joinedAt: timestamp("joined_at").defaultNow(),
}, (table) => [
  index("idx_group_members_group").on(table.groupId),
  index("idx_group_members_tenant").on(table.tenantId),
]);

export const insertCommunityGroupMemberSchema = createInsertSchema(communityGroupMembers).omit({
  id: true,
  joinedAt: true,
});

export type CommunityGroupMember = typeof communityGroupMembers.$inferSelect;
export type InsertCommunityGroupMember = z.infer<typeof insertCommunityGroupMemberSchema>;

// Community Threads - discussion threads within a group
export const communityThreads = pgTable("community_threads", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  groupId: varchar("group_id").notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  content: text("content").notNull(), // First post content
  createdBy: varchar("created_by").notNull(), // Tenant who created
  status: communityPostStatusEnum("status").notNull().default("visible"),
  isPinned: boolean("is_pinned").default(false),
  isLocked: boolean("is_locked").default(false), // Prevents new replies
  viewCount: integer("view_count").default(0),
  replyCount: integer("reply_count").default(0),
  lastActivityAt: timestamp("last_activity_at").defaultNow(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_community_threads_group").on(table.groupId),
  index("idx_community_threads_creator").on(table.createdBy),
  index("idx_community_threads_status").on(table.status),
  index("idx_community_threads_activity").on(table.lastActivityAt),
]);

export const insertCommunityThreadSchema = createInsertSchema(communityThreads).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  viewCount: true,
  replyCount: true,
  lastActivityAt: true,
});

export const updateCommunityThreadSchema = z.object({
  title: z.string().min(1).max(255).optional(),
  content: z.string().min(1).optional(),
  status: z.enum(["visible", "hidden", "flagged", "removed"]).optional(),
  isPinned: z.boolean().optional(),
  isLocked: z.boolean().optional(),
});

export type CommunityThread = typeof communityThreads.$inferSelect;
export type InsertCommunityThread = z.infer<typeof insertCommunityThreadSchema>;
export type UpdateCommunityThread = z.infer<typeof updateCommunityThreadSchema>;

// Community Posts - replies to threads
export const communityPosts = pgTable("community_posts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  threadId: varchar("thread_id").notNull(),
  content: text("content").notNull(),
  createdBy: varchar("created_by").notNull(), // Tenant who posted
  status: communityPostStatusEnum("status").notNull().default("visible"),
  isEdited: boolean("is_edited").default(false),
  editedAt: timestamp("edited_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_community_posts_thread").on(table.threadId),
  index("idx_community_posts_creator").on(table.createdBy),
  index("idx_community_posts_status").on(table.status),
]);

export const insertCommunityPostSchema = createInsertSchema(communityPosts).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  isEdited: true,
  editedAt: true,
});

export const updateCommunityPostSchema = z.object({
  content: z.string().min(1).optional(),
  status: z.enum(["visible", "hidden", "flagged", "removed"]).optional(),
});

export type CommunityPost = typeof communityPosts.$inferSelect;
export type InsertCommunityPost = z.infer<typeof insertCommunityPostSchema>;
export type UpdateCommunityPost = z.infer<typeof updateCommunityPostSchema>;

// Community Attachments - images attached to threads or posts
export const communityAttachments = pgTable("community_attachments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  threadId: varchar("thread_id"), // If attached to original thread post
  postId: varchar("post_id"), // If attached to a reply
  fileUrl: varchar("file_url").notNull(),
  fileName: varchar("file_name"),
  mimeType: varchar("mime_type"),
  fileSize: integer("file_size"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_community_attachments_thread").on(table.threadId),
  index("idx_community_attachments_post").on(table.postId),
]);

export const insertCommunityAttachmentSchema = createInsertSchema(communityAttachments).omit({
  id: true,
  createdAt: true,
});

export type CommunityAttachment = typeof communityAttachments.$inferSelect;
export type InsertCommunityAttachment = z.infer<typeof insertCommunityAttachmentSchema>;

// Community Post Flags - user-reported content
export const communityPostFlags = pgTable("community_post_flags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  threadId: varchar("thread_id"), // If flagging original thread
  postId: varchar("post_id"), // If flagging a reply
  flaggedBy: varchar("flagged_by").notNull(), // User who flagged
  reason: communityFlagReasonEnum("reason").notNull(),
  details: text("details"), // Additional explanation
  isResolved: boolean("is_resolved").default(false),
  resolvedBy: varchar("resolved_by"),
  resolutionNotes: text("resolution_notes"),
  resolvedAt: timestamp("resolved_at"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_community_flags_thread").on(table.threadId),
  index("idx_community_flags_post").on(table.postId),
  index("idx_community_flags_resolved").on(table.isResolved),
]);

export const insertCommunityPostFlagSchema = createInsertSchema(communityPostFlags).omit({
  id: true,
  createdAt: true,
  isResolved: true,
  resolvedBy: true,
  resolutionNotes: true,
  resolvedAt: true,
});

export type CommunityPostFlag = typeof communityPostFlags.$inferSelect;
export type InsertCommunityPostFlag = z.infer<typeof insertCommunityPostFlagSchema>;

// Community Moderation Log - audit trail of moderation actions
export const communityModerationLog = pgTable("community_moderation_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  moderatorId: varchar("moderator_id").notNull(), // Operator who took action
  action: communityModerationActionEnum("action").notNull(),
  targetType: varchar("target_type").notNull(), // "group", "thread", "post"
  targetId: varchar("target_id").notNull(),
  reason: text("reason"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_moderation_log_org").on(table.organizationId),
  index("idx_moderation_log_moderator").on(table.moderatorId),
  index("idx_moderation_log_target").on(table.targetType, table.targetId),
])

export const insertCommunityModerationLogSchema = createInsertSchema(communityModerationLog).omit({
  id: true,
  createdAt: true,
});

export type CommunityModerationLog = typeof communityModerationLog.$inferSelect;
export type InsertCommunityModerationLog = z.infer<typeof insertCommunityModerationLogSchema>;

// ==================== SUBSCRIPTION MODEL 2026 TABLES ====================

// 1.1 Currency Management
export const currencyConfig = pgTable("currency_config", {
  code: varchar("code", { length: 3 }).primaryKey(), // ISO 4217: GBP, USD, EUR, etc.
  symbol: varchar("symbol", { length: 5 }).notNull(),
  isActive: boolean("is_active").notNull().default(true),
  defaultForRegion: varchar("default_for_region", { length: 50 }),
  conversionRate: numeric("conversion_rate", { precision: 10, scale: 4 }).default("1.0000"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Eco-admin unit pricing catalog (manual price sheet — not Stripe)
export const unitPricingCatalog = pgTable("unit_pricing_catalog", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  /** Major currency units, e.g. 25.00 = £25 */
  pricePerUnitMonthly: numeric("price_per_unit_monthly", { precision: 12, scale: 2 }).notNull().default("0"),
  pricePerUnitAnnual: numeric("price_per_unit_annual", { precision: 12, scale: 2 }).notNull().default("0"),
  currencyCode: varchar("currency_code", { length: 3 }).notNull().default("GBP"),
  featuresIncluded: text("features_included").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export type UnitPricingCatalog = typeof unitPricingCatalog.$inferSelect;
export type InsertUnitPricingCatalog = typeof unitPricingCatalog.$inferInsert;

/** Per-organization unit pricing sheet (eco-admin). Falls back to unit_pricing_catalog when missing. */
export const organizationUnitPricing = pgTable("organization_unit_pricing", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }).unique(),
  pricePerUnitMonthly: numeric("price_per_unit_monthly", { precision: 12, scale: 2 }).notNull().default("0"),
  pricePerUnitAnnual: numeric("price_per_unit_annual", { precision: 12, scale: 2 }).notNull().default("0"),
  currencyCode: varchar("currency_code", { length: 3 }).notNull().default("GBP"),
  featuresIncluded: text("features_included").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export type OrganizationUnitPricing = typeof organizationUnitPricing.$inferSelect;
export type InsertOrganizationUnitPricing = typeof organizationUnitPricing.$inferInsert;

// 1.2 Subscription Tier Configuration
export const subscriptionTiersTable = pgTable("subscription_tiers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name", { length: 100 }).notNull(),
  code: varchar("code", { length: 100 }).notNull().unique(), // Changed from planCodeEnum to varchar for flexibility
  description: text("description"),
  tierOrder: integer("tier_order").notNull(),
  includedInspections: integer("included_inspections").notNull(),
  basePriceMonthly: integer("base_price_monthly").notNull(), // Master currency (GBP) in pence
  basePriceAnnual: integer("base_price_annual").notNull(), // Master currency (GBP) in pence
  annualDiscountPercentage: numeric("annual_discount_percentage", { precision: 5, scale: 2 }).default("16.70"),
  perInspectionPrice: integer("per_inspection_price").notNull().default(0), // Base price per inspection in pence (GBP)
  isActive: boolean("is_active").notNull().default(true),
  requiresCustomPricing: boolean("requires_custom_pricing").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const tierPricing = pgTable("tier_pricing", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tierId: varchar("tier_id").references(() => subscriptionTiersTable.id).notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).references(() => currencyConfig.code).notNull(),
  priceMonthly: integer("price_monthly").notNull(),
  priceAnnual: integer("price_annual").notNull(),
  // New: per-inspection price (minor units, e.g. pence/cents)
  perInspectionPrice: integer("per_inspection_price").notNull().default(0),
  lastUpdated: timestamp("last_updated").defaultNow(),
});

// 1.3 Add-On Inspection Pack Configuration
export const addonPackConfig = pgTable("addon_pack_config", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name", { length: 100 }).notNull(),
  inspectionQuantity: integer("inspection_quantity").notNull(),
  packOrder: integer("pack_order").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const addonPackPricing = pgTable("addon_pack_pricing", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  packId: varchar("pack_id").references(() => addonPackConfig.id).notNull(),
  tierId: varchar("tier_id").references(() => subscriptionTiersTable.id).notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).references(() => currencyConfig.code).notNull(),
  pricePerInspection: integer("price_per_inspection").notNull(),
  totalPackPrice: integer("total_pack_price").notNull(),
  lastUpdated: timestamp("last_updated").defaultNow(),
});

// 1.4 Extensive Inspection Configuration
export const extensiveInspectionConfig = pgTable("extensive_inspection_config", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name", { length: 100 }).notNull(),
  imageCount: integer("image_count").default(800),
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
});

export const extensiveInspectionPricing = pgTable("extensive_inspection_pricing", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  extensiveTypeId: varchar("extensive_type_id").references(() => extensiveInspectionConfig.id).notNull(),
  tierId: varchar("tier_id").references(() => subscriptionTiersTable.id).notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).references(() => currencyConfig.code).notNull(),
  pricePerInspection: integer("price_per_inspection").notNull(),
  lastUpdated: timestamp("last_updated").defaultNow(),
});

// 1.5 Module Configuration
export const marketplaceModules = pgTable("marketplace_modules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name", { length: 100 }).notNull(),
  moduleKey: varchar("module_key", { length: 50 }).notNull().unique(),
  description: text("description"),
  iconName: varchar("icon_name", { length: 50 }),
  isAvailableGlobally: boolean("is_available_globally").notNull().default(true),
  defaultEnabled: boolean("default_enabled").notNull().default(false),
  displayOrder: integer("display_order").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const modulePricing = pgTable("module_pricing", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  moduleId: varchar("module_id").references(() => marketplaceModules.id).notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).references(() => currencyConfig.code).notNull(),
  priceMonthly: integer("price_monthly").notNull(),
  priceAnnual: integer("price_annual").notNull(),
  lastUpdated: timestamp("last_updated").defaultNow(),
});

export const moduleLimits = pgTable("module_limits", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  moduleId: varchar("module_id").references(() => marketplaceModules.id).notNull(),
  limitType: limitTypeEnum("limit_type").notNull(),
  includedQuantity: integer("included_quantity").notNull(),
  overagePrice: integer("overage_price").notNull(),
  overageCurrency: varchar("overage_currency", { length: 3 }).references(() => currencyConfig.code).notNull(),
});

// 1.6 Bundle Configuration
export const moduleBundlesTable = pgTable("module_bundles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name", { length: 100 }).notNull(),
  description: text("description"),
  discountPercentage: numeric("discount_percentage", { precision: 5, scale: 2 }),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const bundleModulesJunction = pgTable("bundle_modules_junction", {
  bundleId: varchar("bundle_id").references(() => moduleBundlesTable.id).notNull(),
  moduleId: varchar("module_id").references(() => marketplaceModules.id).notNull(),
});

export const bundlePricingTable = pgTable("bundle_pricing", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  bundleId: varchar("bundle_id").references(() => moduleBundlesTable.id).notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).references(() => currencyConfig.code).notNull(),
  priceMonthly: integer("price_monthly").notNull(),
  priceAnnual: integer("price_annual").notNull(),
  savingsMonthly: integer("savings_monthly"),
  lastUpdated: timestamp("last_updated").defaultNow(),
});

// 2.1 Instance Configuration
export const instanceSubscriptions = pgTable("instance_subscriptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").references(() => organizations.id).notNull().unique(),
  registrationCurrency: varchar("registration_currency", { length: 3 }).references(() => currencyConfig.code).notNull(),
  currentTierId: varchar("current_tier_id").references(() => subscriptionTiersTable.id),
  inspectionQuotaIncluded: integer("inspection_quota_included").notNull(),
  billingCycle: billingIntervalEnum("billing_cycle").notNull().default("monthly"),
  subscriptionStartDate: timestamp("subscription_start_date").defaultNow(),
  /** Period end / next renewal — absolute UTC instant (mirrored from Stripe current_period_end). See shared/billingClock.ts */
  subscriptionRenewalDate: timestamp("subscription_renewal_date"),
  subscriptionStatus: varchar("subscription_status", { length: 20 }).default("active"),
  firstPaymentFailureDate: timestamp("first_payment_failure_date"), // Track first payment failure for grace period
  // Pricing overrides
  overrideMonthlyFee: integer("override_monthly_fee"),
  overrideAnnualFee: integer("override_annual_fee"),
  overrideReason: text("override_reason"),
  overrideSetBy: varchar("override_set_by").references(() => adminUsers.id),
  overrideDate: timestamp("override_date"),
});

// 2.4 Module Subscription Management
export const instanceModules = pgTable("instance_modules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  instanceId: varchar("instance_id").references(() => instanceSubscriptions.id).notNull(),
  moduleId: varchar("module_id").references(() => marketplaceModules.id).notNull(),
  isEnabled: boolean("is_enabled").notNull().default(false),
  enabledDate: timestamp("enabled_date"),
  disabledDate: timestamp("disabled_date"),
  billingStartDate: timestamp("billing_start_date"),
  monthlyPrice: integer("monthly_price"),
  annualPrice: integer("annual_price"),
  currencyCode: varchar("currency_code", { length: 3 }).references(() => currencyConfig.code),
  usageLimit: integer("usage_limit"),
  currentUsage: integer("current_usage").default(0),
  overageCharges: integer("overage_charges").default(0),
});

// 2.2 Instance Bundles
export const instanceBundles = pgTable("instance_bundles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  instanceId: varchar("instance_id").references(() => instanceSubscriptions.id).notNull(),
  bundleId: varchar("bundle_id").references(() => moduleBundlesTable.id).notNull(),
  purchaseDate: timestamp("purchase_date").defaultNow(),
  isActive: boolean("is_active").default(true),
  startDate: timestamp("start_date").defaultNow(),
  endDate: timestamp("end_date"),
  bundlePriceMonthly: integer("bundle_price_monthly"),
  bundlePriceAnnual: integer("bundle_price_annual"),
  currencyCode: varchar("currency_code", { length: 3 }).references(() => currencyConfig.code),
});

// 2.3 Add-On Bundle Purchase Interface
export const instanceAddonPurchases = pgTable("instance_addon_purchases", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  instanceId: varchar("instance_id").references(() => instanceSubscriptions.id).notNull(),
  packId: varchar("pack_id").references(() => addonPackConfig.id).notNull(),
  tierIdAtPurchase: varchar("tier_id_at_purchase").references(() => subscriptionTiersTable.id).notNull(),
  quantity: integer("quantity").notNull(),
  pricePerInspection: integer("price_per_inspection").notNull(),
  totalPrice: integer("total_price").notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).references(() => currencyConfig.code).notNull(),
  purchaseDate: timestamp("purchase_date").defaultNow(),
  expiryDate: timestamp("expiry_date"),
  inspectionsUsed: integer("inspections_used").default(0),
  inspectionsRemaining: integer("inspections_remaining").notNull(),
  status: varchar("status", { length: 20 }).default("active"), // active, depleted, expired
});

// 2.5 Instance-Level Pricing Overrides
export const instanceModuleOverrides = pgTable("instance_module_overrides", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  instanceId: varchar("instance_id").references(() => instanceSubscriptions.id).notNull(),
  moduleId: varchar("module_id").references(() => marketplaceModules.id).notNull(),
  overrideMonthlyPrice: integer("override_monthly_price"),
  overrideAnnualPrice: integer("override_annual_price"),
  reason: text("override_reason"),
  setBy: varchar("override_set_by").references(() => adminUsers.id),
  date: timestamp("override_date"),
  isActive: boolean("is_active").notNull().default(true),
});

export const pricingOverrideHistory = pgTable("pricing_override_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  instanceId: varchar("instance_id").references(() => instanceSubscriptions.id).notNull(),
  overrideType: overrideTypeEnum("override_type").notNull(),
  targetId: varchar("target_id").notNull(), // tierId or moduleId
  oldPriceMonthly: integer("old_price_monthly"),
  newPriceMonthly: integer("new_price_monthly"),
  oldPriceAnnual: integer("old_price_annual"),
  newPriceAnnual: integer("new_price_annual"),
  reason: text("reason"),
  changedBy: varchar("changed_by").references(() => adminUsers.id),
  changeDate: timestamp("change_date").defaultNow(),
});

// 3.1 Invoice Storage
export const invoices = pgTable("invoices", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  instanceSubscriptionId: varchar("instance_subscription_id").references(() => instanceSubscriptions.id).notNull(),
  invoiceNumber: varchar("invoice_number", { length: 50 }).notNull().unique(),
  periodStart: timestamp("period_start").notNull(),
  periodEnd: timestamp("period_end").notNull(),
  billingCycle: billingIntervalEnum("billing_cycle").notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).references(() => currencyConfig.code).notNull(),
  lineItems: jsonb("line_items").notNull(),
  subtotal: integer("subtotal").notNull(),
  discount: integer("discount").default(0),
  total: integer("total").notNull(),
  status: varchar("status", { length: 20 }).default("draft"), // draft, sent, paid, overdue, cancelled
  stripeInvoiceId: varchar("stripe_invoice_id"),
  pdfUrl: varchar("pdf_url"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  paidAt: timestamp("paid_at"),
  dueDate: timestamp("due_date"),
});

// 3.2 Credit Notes
export const creditNotes = pgTable("credit_notes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull(),
  invoiceId: varchar("invoice_id").references(() => invoices.id),
  creditNoteNumber: varchar("credit_note_number", { length: 50 }).notNull().unique(),
  reason: varchar("reason", { length: 50 }).notNull(), // downgrade, refund, adjustment, etc.
  amount: integer("amount").notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).references(() => currencyConfig.code).notNull(),
  description: text("description"),
  status: varchar("status", { length: 20 }).default("issued"), // issued, applied, cancelled
  appliedToInvoiceId: varchar("applied_to_invoice_id").references(() => invoices.id),
  createdBy: varchar("created_by").references(() => adminUsers.id),
  createdAt: timestamp("created_at").defaultNow(),
  appliedAt: timestamp("applied_at"),
});

// 3.3 Quotation System
export const quotationRequests = pgTable("quotation_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull().references(() => organizations.id),
  requestedInspections: integer("requested_inspections").notNull(),
  currency: varchar("currency", { length: 3 }).references(() => currencyConfig.code).notNull(),
  preferredBillingPeriod: billingIntervalEnum("preferred_billing_period").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("pending"), // pending | quoted | accepted | cancelled | rejected
  customerNotes: text("customer_notes"),
  assignedAdminId: varchar("assigned_admin_id").references(() => adminUsers.id),
  viewedByCustomerAt: timestamp("viewed_by_customer_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const quotations = pgTable("quotations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  quotationRequestId: varchar("quotation_request_id").notNull().references(() => quotationRequests.id),
  quotedPrice: integer("quoted_price").notNull(), // in minor units (pence/cents)
  quotedInspections: integer("quoted_inspections").notNull(),
  billingPeriod: billingIntervalEnum("billing_period").notNull(),
  currency: varchar("currency", { length: 3 }).references(() => currencyConfig.code).notNull(),
  adminNotes: text("admin_notes"), // Internal notes, not visible to customer
  customerNotes: text("customer_notes"), // Visible to customer in billing page
  createdBy: varchar("created_by").notNull().references(() => adminUsers.id),
  status: varchar("status", { length: 20 }).notNull().default("draft"), // draft | sent | accepted | declined
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const quotationActivityLog = pgTable("quotation_activity_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  quotationRequestId: varchar("quotation_request_id").notNull().references(() => quotationRequests.id),
  action: varchar("action", { length: 50 }).notNull(), // created | viewed | quoted | accepted | cancelled | rejected | note_added | assigned | contacted
  performedBy: varchar("performed_by").notNull(), // user ID or admin ID
  performedByType: varchar("performed_by_type", { length: 20 }).notNull(), // customer | admin
  details: jsonb("details"), // Additional context as JSON
  createdAt: timestamp("created_at").defaultNow(),
});

export type Invoice = typeof invoices.$inferSelect;
export type InsertInvoice = typeof invoices.$inferInsert;
export type CreditNote = typeof creditNotes.$inferSelect;
export type InsertCreditNote = typeof creditNotes.$inferInsert;
export type QuotationRequest = typeof quotationRequests.$inferSelect;
export type InsertQuotationRequest = typeof quotationRequests.$inferInsert;
export type Quotation = typeof quotations.$inferSelect;
export type InsertQuotation = typeof quotations.$inferInsert;
export type QuotationActivityLog = typeof quotationActivityLog.$inferSelect;
export type InsertQuotationActivityLog = typeof quotationActivityLog.$inferInsert;

// Export Zod schemas for validation
export const insertCurrencyConfigSchema = createInsertSchema(currencyConfig);
export const insertSubscriptionTierSchema = createInsertSchema(subscriptionTiersTable);
export const insertTierPricingSchema = createInsertSchema(tierPricing);
export const insertAddonPackConfigSchema = createInsertSchema(addonPackConfig);
export const insertAddonPackPricingSchema = createInsertSchema(addonPackPricing);
export const insertExtensiveInspectionConfigSchema = createInsertSchema(extensiveInspectionConfig);
export const insertExtensiveInspectionPricingSchema = createInsertSchema(extensiveInspectionPricing);
export const insertMarketplaceModuleSchema = createInsertSchema(marketplaceModules);
export const insertModulePricingSchema = createInsertSchema(modulePricing);
export const insertModuleLimitSchema = createInsertSchema(moduleLimits);
export const insertModuleBundleSchema = createInsertSchema(moduleBundlesTable);
export const insertInstanceSubscriptionSchema = createInsertSchema(instanceSubscriptions);
export const insertInstanceModuleSchema = createInsertSchema(instanceModules);
export const insertInstanceAddonPurchaseSchema = createInsertSchema(instanceAddonPurchases);
export const insertBundlePricingSchema = createInsertSchema(bundlePricingTable);
export const insertInstanceBundleSchema = createInsertSchema(instanceBundles);
export const insertQuotationRequestSchema = createInsertSchema(quotationRequests).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertQuotationSchema = createInsertSchema(quotations).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertQuotationActivityLogSchema = createInsertSchema(quotationActivityLog).omit({
  id: true,
  createdAt: true,
});

export const bundlePricing = bundlePricingTable;


export type CurrencyConfig = typeof currencyConfig.$inferSelect;
export type SubscriptionTier = typeof subscriptionTiersTable.$inferSelect;
export type MarketplaceModule = typeof marketplaceModules.$inferSelect;
export type InstanceSubscription = typeof instanceSubscriptions.$inferSelect;
export type InstanceModule = typeof instanceModules.$inferSelect;
export type InstanceAddonPurchase = typeof instanceAddonPurchases.$inferSelect;
export type InstanceModuleOverride = typeof instanceModuleOverrides.$inferSelect;
export type PricingOverrideHistory = typeof pricingOverrideHistory.$inferSelect;
export type ModuleBundle = typeof moduleBundlesTable.$inferSelect;
export type InsertInstanceSubscription = typeof instanceSubscriptions.$inferInsert;
export type InsertInstanceModule = typeof instanceModules.$inferInsert;
export type InsertInstanceAddonPurchase = typeof instanceAddonPurchases.$inferInsert;
export type InsertInstanceModuleOverride = typeof instanceModuleOverrides.$inferInsert;
export type InsertPricingOverrideHistory = typeof pricingOverrideHistory.$inferInsert;
export type InstanceBundle = typeof instanceBundles.$inferSelect;
export type BundlePricing = typeof bundlePricingTable.$inferSelect;
export type TierPricing = typeof tierPricing.$inferSelect;
export type ModulePricing = typeof modulePricing.$inferSelect;
export type Invoice = typeof invoices.$inferSelect;
export type InsertInvoice = typeof invoices.$inferInsert;
export type CreditNote = typeof creditNotes.$inferSelect;
export type InsertCreditNote = typeof creditNotes.$inferInsert;

/** HMO Compliance Intelligence tables + types */
export * from "./hmoSchema";

/** Feedback & Feature Requests MVP tables + types */
export * from "./feedbackSchema";

/** Communications Hub tables + types */
export * from "./communicationsSchema";
export * from "./rentSchema";

/** Internal org messaging */
export * from "./messagingSchema";

/** WhatsApp Business connection (Embedded Signup) */
export * from "./whatsappSchema";

/** Nov 2026 self-serve billing catalog + subscriptions */
export * from "./billingCatalogSchema";
export * from "./partnerProgrammeSchema";
export * from "./ivySchema";

/** External Inventory (stock control) tables + types */
export * from "./stockSchema";

