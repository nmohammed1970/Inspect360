CREATE TYPE "public"."asset_condition" AS ENUM('excellent', 'good', 'fair', 'poor', 'needs_replacement');--> statement-breakpoint
CREATE TYPE "public"."billing_interval" AS ENUM('monthly', 'annual');--> statement-breakpoint
CREATE TYPE "public"."cancellation_reason" AS ENUM('too_expensive', 'missing_features', 'not_using_enough', 'switching_provider', 'support_issues', 'other');--> statement-breakpoint
CREATE TYPE "public"."cleanliness_rating" AS ENUM('very_clean', 'clean', 'acceptable', 'needs_cleaning', 'not_applicable');--> statement-breakpoint
CREATE TYPE "public"."community_flag_reason" AS ENUM('spam', 'offensive', 'harassment', 'misinformation', 'other');--> statement-breakpoint
CREATE TYPE "public"."community_group_status" AS ENUM('pending', 'approved', 'rejected', 'archived');--> statement-breakpoint
CREATE TYPE "public"."community_moderation_action" AS ENUM('approved', 'rejected', 'hidden', 'restored', 'removed', 'warned');--> statement-breakpoint
CREATE TYPE "public"."community_post_status" AS ENUM('visible', 'hidden', 'flagged', 'removed');--> statement-breakpoint
CREATE TYPE "public"."comparison_item_status" AS ENUM('pending', 'reviewed', 'disputed', 'resolved', 'waived');--> statement-breakpoint
CREATE TYPE "public"."comparison_report_status" AS ENUM('draft', 'under_review', 'awaiting_signatures', 'signed', 'filed');--> statement-breakpoint
CREATE TYPE "public"."compliance_status" AS ENUM('current', 'expiring_soon', 'expired');--> statement-breakpoint
CREATE TYPE "public"."condition_rating" AS ENUM('excellent', 'good', 'fair', 'poor', 'not_applicable');--> statement-breakpoint
CREATE TYPE "public"."contact_type" AS ENUM('internal', 'contractor', 'lead', 'company', 'partner', 'vendor', 'tenant', 'landlord', 'other');--> statement-breakpoint
CREATE TYPE "public"."credit_source" AS ENUM('plan_inclusion', 'topup', 'admin_grant', 'refund', 'adjustment', 'consumption', 'expiry', 'addon_pack');--> statement-breakpoint
CREATE TYPE "public"."currency" AS ENUM('GBP', 'USD', 'AED', 'EUR');--> statement-breakpoint
CREATE TYPE "public"."feedback_category" AS ENUM('bug', 'feature', 'improvement');--> statement-breakpoint
CREATE TYPE "public"."feedback_priority" AS ENUM('low', 'medium', 'high');--> statement-breakpoint
CREATE TYPE "public"."feedback_status" AS ENUM('new', 'in_review', 'in_progress', 'completed', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."field_type" AS ENUM('short_text', 'long_text', 'number', 'select', 'multiselect', 'boolean', 'rating', 'date', 'time', 'datetime', 'photo', 'photo_array', 'video', 'gps', 'signature', 'auto_inspection_date', 'auto_inspector', 'auto_address', 'auto_tenant_names', 'auto_bedroom_count', 'auto_bathroom_count');--> statement-breakpoint
CREATE TYPE "public"."floor_plan_analysis_status" AS ENUM('none', 'uploading', 'processing', 'complete', 'failed');--> statement-breakpoint
CREATE TYPE "public"."inspection_point_data_type" AS ENUM('text', 'number', 'checkbox', 'photo', 'rating');--> statement-breakpoint
CREATE TYPE "public"."inspection_status" AS ENUM('scheduled', 'in_progress', 'completed', 'reviewed');--> statement-breakpoint
CREATE TYPE "public"."inspection_type" AS ENUM('check_in', 'check_out', 'hmo', 'routine', 'maintenance', 'esg_sustainability_inspection', 'fire_hazard_assessment', 'maintenance_inspection', 'damage', 'emergency', 'safety_compliance', 'compliance_regulatory', 'pre_purchase', 'specialized');--> statement-breakpoint
CREATE TYPE "public"."limit_type" AS ENUM('active_tenants', 'work_orders', 'disputes');--> statement-breakpoint
CREATE TYPE "public"."maintenance_source" AS ENUM('manual', 'inspection', 'tenant_portal', 'routine', 'hmo_finding', 'ivy');--> statement-breakpoint
CREATE TYPE "public"."maintenance_status" AS ENUM('open', 'in_progress', 'completed', 'closed');--> statement-breakpoint
CREATE TYPE "public"."override_type" AS ENUM('subscription', 'module', 'addon');--> statement-breakpoint
CREATE TYPE "public"."plan_code" AS ENUM('starter', 'growth', 'professional', 'enterprise', 'enterprise_plus', 'freelancer', 'btr', 'pbsa', 'housing_association', 'council');--> statement-breakpoint
CREATE TYPE "public"."property_deposit_status" AS ENUM('held', 'partially_returned', 'returned', 'deducted');--> statement-breakpoint
CREATE TYPE "public"."property_expense_category" AS ENUM('appliance', 'repair', 'furnishing', 'utilities', 'insurance', 'other');--> statement-breakpoint
CREATE TYPE "public"."rent_period_status" AS ENUM('due', 'partial', 'collected', 'waived');--> statement-breakpoint
CREATE TYPE "public"."subscription_level" AS ENUM('free', 'starter', 'professional', 'enterprise', 'freelancer', 'btr', 'pbsa', 'housing_association', 'council');--> statement-breakpoint
CREATE TYPE "public"."subscription_status" AS ENUM('active', 'inactive', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."template_scope" AS ENUM('block', 'property', 'both');--> statement-breakpoint
CREATE TYPE "public"."topup_status" AS ENUM('pending', 'paid', 'failed', 'refunded');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('owner', 'clerk', 'compliance', 'tenant', 'contractor', 'maintenance_admin');--> statement-breakpoint
CREATE TYPE "public"."work_order_certificate_extraction_status" AS ENUM('uploaded', 'analysing', 'needs_info', 'ready_to_confirm', 'added_to_compliance', 'failed');--> statement-breakpoint
CREATE TYPE "public"."work_order_status" AS ENUM('pending_acceptance', 'assigned', 'in_progress', 'waiting_parts', 'completed', 'rejected');--> statement-breakpoint
CREATE TABLE "addon_pack_config" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"inspection_quantity" integer NOT NULL,
	"pack_order" integer NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "addon_pack_pricing" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pack_id" varchar NOT NULL,
	"tier_id" varchar NOT NULL,
	"currency_code" varchar(3) NOT NULL,
	"price_per_inspection" integer NOT NULL,
	"total_pack_price" integer NOT NULL,
	"last_updated" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "admin_users" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar NOT NULL,
	"password" varchar NOT NULL,
	"first_name" varchar NOT NULL,
	"last_name" varchar NOT NULL,
	"reset_token" varchar,
	"reset_token_expiry" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "admin_users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "ai_image_analyses" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inspection_entry_id" varchar,
	"inspection_id" varchar,
	"media_url" text NOT NULL,
	"media_type" varchar DEFAULT 'photo' NOT NULL,
	"model" varchar DEFAULT 'gpt-4o' NOT NULL,
	"result_json" jsonb,
	"confidence" integer,
	"detections_json" jsonb,
	"annotations_url" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "asset_inventory" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"property_id" varchar,
	"block_id" varchar,
	"location_id" varchar,
	"qr_token" varchar,
	"qr_rotated_at" timestamp,
	"asset_ref" varchar,
	"asset_status" varchar DEFAULT 'active' NOT NULL,
	"retirement_reason" text,
	"retired_at" timestamp,
	"risk_level" varchar,
	"service_regime" varchar,
	"asset_owner" varchar,
	"manufacturer" varchar,
	"installation_date" timestamp,
	"name" varchar NOT NULL,
	"category" varchar,
	"description" text,
	"location" varchar,
	"supplier" varchar,
	"supplier_contact" varchar,
	"serial_number" varchar,
	"model_number" varchar,
	"date_purchased" timestamp,
	"purchase_price" numeric(10, 2),
	"warranty_expiry_date" timestamp,
	"condition" "asset_condition" NOT NULL,
	"cleanliness" "cleanliness_rating",
	"expected_lifespan_years" integer,
	"depreciation_per_year" numeric(10, 2),
	"current_value" numeric(10, 2),
	"last_maintenance_date" timestamp,
	"next_maintenance_date" timestamp,
	"maintenance_notes" text,
	"photos" text[],
	"documents" text[],
	"inspection_id" varchar,
	"inspection_entry_id" varchar,
	"replacement_year" integer,
	"replacement_estimate" numeric(14, 2),
	"replacement_currency" varchar DEFAULT 'GBP',
	"replacement_estimate_date" timestamp,
	"replacement_estimate_source" text,
	"replacement_confidence" varchar,
	"replacement_condition_basis" text,
	"funding_proposal_status" varchar DEFAULT 'none',
	"funding_proposal_notes" text,
	"funding_proposal_reviewer_user_id" varchar,
	"funding_proposal_reviewed_at" timestamp,
	"capex_project_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "asset_inventory_tags" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"asset_inventory_id" varchar NOT NULL,
	"tag_id" varchar NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "block_tags" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"block_id" varchar NOT NULL,
	"tag_id" varchar NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "blocks" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"name" varchar NOT NULL,
	"address" text NOT NULL,
	"notes" text,
	"image_url" text,
	"manager_user_id" varchar,
	"use_type" varchar,
	"status" varchar,
	"storeys" integer,
	"height_metres" numeric(8, 2),
	"uprn" varchar,
	"reference" varchar,
	"management_start" timestamp,
	"management_end" timestamp,
	"dutyholder_notes" text,
	"emergency_contacts" jsonb,
	"assessed_building_classification" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "bundle_modules_junction" (
	"bundle_id" varchar NOT NULL,
	"module_id" varchar NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bundle_pricing" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bundle_id" varchar NOT NULL,
	"currency_code" varchar(3) NOT NULL,
	"price_monthly" integer NOT NULL,
	"price_annual" integer NOT NULL,
	"savings_monthly" integer,
	"last_updated" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "bundle_tier_pricing" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bundle_id" varchar NOT NULL,
	"plan_code" "plan_code" NOT NULL,
	"price_gbp" integer NOT NULL,
	"price_usd" integer NOT NULL,
	"price_aed" integer NOT NULL,
	"stripe_price_id_gbp" varchar,
	"stripe_price_id_usd" varchar,
	"stripe_price_id_aed" varchar,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "central_team_config" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"notification_email" varchar NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "chat_conversations" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"user_id" varchar NOT NULL,
	"title" varchar(500),
	"is_active" boolean DEFAULT true NOT NULL,
	"ivy_maintenance_status" varchar(32),
	"ivy_maintenance_issue" text,
	"ivy_suggested_fixes" text,
	"ivy_intake_draft" jsonb,
	"ivy_maintenance_chat_id" varchar,
	"ivy_maintenance_request_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "chat_messages" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" varchar NOT NULL,
	"role" varchar(50) NOT NULL,
	"content" text NOT NULL,
	"source_docs" text[],
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "community_attachments" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"thread_id" varchar,
	"post_id" varchar,
	"file_url" varchar NOT NULL,
	"file_name" varchar,
	"mime_type" varchar,
	"file_size" integer,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "community_group_members" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" varchar NOT NULL,
	"tenant_id" varchar NOT NULL,
	"joined_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "community_groups" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"name" varchar(255) NOT NULL,
	"description" text,
	"cover_image_url" varchar,
	"status" "community_group_status" DEFAULT 'pending' NOT NULL,
	"created_by" varchar NOT NULL,
	"rule_version_agreed_at" integer,
	"approved_by" varchar,
	"approved_at" timestamp,
	"rejection_reason" text,
	"member_count" integer DEFAULT 0,
	"post_count" integer DEFAULT 0,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "community_moderation_log" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"moderator_id" varchar NOT NULL,
	"action" "community_moderation_action" NOT NULL,
	"target_type" varchar NOT NULL,
	"target_id" varchar NOT NULL,
	"reason" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "community_post_flags" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"thread_id" varchar,
	"post_id" varchar,
	"flagged_by" varchar NOT NULL,
	"reason" "community_flag_reason" NOT NULL,
	"details" text,
	"is_resolved" boolean DEFAULT false,
	"resolved_by" varchar,
	"resolution_notes" text,
	"resolved_at" timestamp,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "community_posts" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"thread_id" varchar NOT NULL,
	"content" text NOT NULL,
	"created_by" varchar NOT NULL,
	"status" "community_post_status" DEFAULT 'visible' NOT NULL,
	"is_edited" boolean DEFAULT false,
	"edited_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "community_rule_acceptances" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" varchar NOT NULL,
	"organization_id" varchar NOT NULL,
	"rule_version" integer NOT NULL,
	"accepted_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "community_rules" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"rules_text" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" varchar NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "community_tenant_blocks" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"tenant_user_id" varchar NOT NULL,
	"blocked_by_user_id" varchar NOT NULL,
	"reason" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "community_threads" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" varchar NOT NULL,
	"title" varchar(255) NOT NULL,
	"content" text NOT NULL,
	"created_by" varchar NOT NULL,
	"status" "community_post_status" DEFAULT 'visible' NOT NULL,
	"is_pinned" boolean DEFAULT false,
	"is_locked" boolean DEFAULT false,
	"view_count" integer DEFAULT 0,
	"reply_count" integer DEFAULT 0,
	"last_activity_at" timestamp DEFAULT now(),
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "comparison_comments" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"comparison_report_id" varchar NOT NULL,
	"comparison_report_item_id" varchar,
	"user_id" varchar NOT NULL,
	"author_name" varchar,
	"author_role" varchar,
	"content" text NOT NULL,
	"attachments" text[],
	"is_internal" boolean DEFAULT false,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "comparison_report_items" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"comparison_report_id" varchar NOT NULL,
	"check_in_entry_id" varchar,
	"check_out_entry_id" varchar NOT NULL,
	"section_ref" text NOT NULL,
	"item_ref" text,
	"field_key" varchar NOT NULL,
	"ai_comparison_json" jsonb,
	"ai_summary" text,
	"estimated_cost" numeric(10, 2),
	"depreciation" numeric(10, 2),
	"final_cost" numeric(10, 2),
	"liability_decision" varchar,
	"liability_notes" text,
	"status" "comparison_item_status" DEFAULT 'pending' NOT NULL,
	"dispute_reason" text,
	"disputed_at" timestamp,
	"ai_cost_calculation_notes" text,
	"cost_calculation_method" varchar,
	"asset_inventory_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "comparison_reports" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"property_id" varchar NOT NULL,
	"check_in_inspection_id" varchar NOT NULL,
	"check_out_inspection_id" varchar NOT NULL,
	"tenant_id" varchar,
	"status" "comparison_report_status" DEFAULT 'draft' NOT NULL,
	"total_estimated_cost" numeric(10, 2) DEFAULT '0',
	"ai_analysis_json" jsonb,
	"item_comparisons" jsonb,
	"generated_by" varchar NOT NULL,
	"generated_at" timestamp DEFAULT now(),
	"operator_signature" varchar,
	"operator_signed_at" timestamp,
	"operator_ip_address" varchar,
	"tenant_signature" varchar,
	"tenant_signed_at" timestamp,
	"tenant_ip_address" varchar,
	"filed_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "completion_checklist_responses" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inspection_id" varchar NOT NULL,
	"item_id" varchar NOT NULL,
	"value_json" jsonb,
	"photo_urls" text[] DEFAULT '{}',
	"updated_by" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "completion_checklists" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"name" varchar NOT NULL,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"items_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" varchar NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "compliance_document_tags" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"compliance_document_id" varchar NOT NULL,
	"tag_id" varchar NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "compliance_document_types" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"name" varchar NOT NULL,
	"description" text,
	"sort_order" integer DEFAULT 0,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "compliance_documents" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"property_id" varchar,
	"block_id" varchar,
	"document_type" varchar NOT NULL,
	"document_url" text NOT NULL,
	"valid_from" timestamp,
	"expiry_date" timestamp,
	"status" "compliance_status" DEFAULT 'current' NOT NULL,
	"uploaded_by" varchar NOT NULL,
	"source_work_order_id" varchar,
	"issuer" varchar,
	"evidence_scope" text,
	"evidence_outcome" varchar,
	"evidence_review_status" varchar DEFAULT 'none' NOT NULL,
	"reviewed_at" timestamp,
	"reviewed_by" varchar,
	"review_notes" text,
	"verified_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "compliance_type_applicability" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"entity_type" varchar NOT NULL,
	"entity_id" varchar NOT NULL,
	"document_type" varchar NOT NULL,
	"applicable" boolean DEFAULT false NOT NULL,
	"reason" text,
	"recheck_at" timestamp,
	"set_by" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "contact_tags" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contact_id" varchar NOT NULL,
	"tag_id" varchar NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "contacts" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"type" "contact_type" DEFAULT 'other' NOT NULL,
	"first_name" varchar NOT NULL,
	"last_name" varchar NOT NULL,
	"email" varchar,
	"phone" varchar,
	"country_code" varchar DEFAULT '+1',
	"company_name" varchar,
	"job_title" varchar,
	"address" text,
	"city" varchar,
	"state" varchar,
	"postal_code" varchar,
	"country" varchar,
	"website" varchar,
	"notes" text,
	"profile_image_url" varchar,
	"tags" text[],
	"linked_user_id" varchar,
	"vetting_status" varchar DEFAULT 'unverified' NOT NULL,
	"insurance_expiry_date" timestamp,
	"competencies" text[] DEFAULT '{}'::text[],
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "country_pricing_overrides" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"country_code" varchar(2) NOT NULL,
	"plan_id" varchar NOT NULL,
	"currency" "currency" NOT NULL,
	"monthly_price_minor_units" integer NOT NULL,
	"included_credits_override" integer,
	"topup_price_per_credit_minor_units" integer,
	"active_from" timestamp DEFAULT now() NOT NULL,
	"active_to" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "credit_batches" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"granted_quantity" integer NOT NULL,
	"remaining_quantity" integer NOT NULL,
	"grant_source" "credit_source" NOT NULL,
	"granted_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp,
	"unit_cost_minor_units" integer,
	"rolled" boolean DEFAULT false,
	"credit_kind" varchar(32) DEFAULT 'inspection' NOT NULL,
	"metadata_json" jsonb,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "credit_bundles" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"credits" integer NOT NULL,
	"price_gbp" integer NOT NULL,
	"price_usd" integer NOT NULL,
	"price_aed" integer NOT NULL,
	"sort_order" integer DEFAULT 0,
	"is_popular" boolean DEFAULT false,
	"discount_label" varchar(50),
	"is_active" boolean DEFAULT true,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "credit_ledger" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"created_by" varchar,
	"source" "credit_source" NOT NULL,
	"quantity" integer NOT NULL,
	"batch_id" varchar,
	"unit_cost_minor_units" integer,
	"notes" text,
	"linked_entity_type" varchar,
	"linked_entity_id" varchar,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "credit_notes" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"invoice_id" varchar,
	"credit_note_number" varchar(50) NOT NULL,
	"reason" varchar(50) NOT NULL,
	"amount" integer NOT NULL,
	"currency_code" varchar(3) NOT NULL,
	"description" text,
	"status" varchar(20) DEFAULT 'issued',
	"applied_to_invoice_id" varchar,
	"created_by" varchar,
	"created_at" timestamp DEFAULT now(),
	"applied_at" timestamp,
	CONSTRAINT "credit_notes_credit_note_number_unique" UNIQUE("credit_note_number")
);
--> statement-breakpoint
CREATE TABLE "credit_requests" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"requested_by_user_id" varchar NOT NULL,
	"requester_name" varchar NOT NULL,
	"requester_email" varchar NOT NULL,
	"organization_name" varchar NOT NULL,
	"credits_requested" integer NOT NULL,
	"contact_phone" varchar(50),
	"message" text NOT NULL,
	"status" varchar(20) DEFAULT 'REQUESTED' NOT NULL,
	"email_status" varchar(20) DEFAULT 'pending' NOT NULL,
	"email_error" text,
	"granted_at" timestamp,
	"granted_by" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "credit_transactions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"amount" integer NOT NULL,
	"type" varchar NOT NULL,
	"description" text,
	"related_id" varchar,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "currency_config" (
	"code" varchar(3) PRIMARY KEY NOT NULL,
	"symbol" varchar(5) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"default_for_region" varchar(50),
	"conversion_rate" numeric(10, 4) DEFAULT '1.0000',
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "dashboard_preferences" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" varchar NOT NULL,
	"enabled_panels" jsonb DEFAULT '["stats", "inspections", "compliance", "maintenance"]' NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "entitlement_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"event_type" varchar(40) NOT NULL,
	"actor_user_id" varchar,
	"previous_trial_end" timestamp,
	"new_trial_end" timestamp,
	"additional_days" integer,
	"notes" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "entitlement_notification_log" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"notification_type" varchar(40) NOT NULL,
	"event_key" varchar(40) NOT NULL,
	"recipient_email" varchar,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"sent_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "extensive_inspection_config" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"image_count" integer DEFAULT 800,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "extensive_inspection_pricing" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"extensive_type_id" varchar NOT NULL,
	"tier_id" varchar NOT NULL,
	"currency_code" varchar(3) NOT NULL,
	"price_per_inspection" integer NOT NULL,
	"last_updated" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "feedback_submissions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(255) NOT NULL,
	"description" text NOT NULL,
	"priority" "feedback_priority" DEFAULT 'medium' NOT NULL,
	"category" "feedback_category" DEFAULT 'feature' NOT NULL,
	"status" "feedback_status" DEFAULT 'new' NOT NULL,
	"user_id" varchar NOT NULL,
	"user_email" varchar NOT NULL,
	"user_name" varchar,
	"organization_id" varchar,
	"organization_name" varchar,
	"assigned_to" varchar,
	"assigned_department" varchar,
	"resolution_notes" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	"resolved_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "fixflo_config" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"base_url" varchar DEFAULT 'https://api-sandbox.fixflo.com/api/v2' NOT NULL,
	"bearer_token" varchar,
	"webhook_verify_token" varchar,
	"is_enabled" boolean DEFAULT false NOT NULL,
	"last_health_check" timestamp,
	"health_check_status" varchar,
	"last_error" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "fixflo_config_organization_id_unique" UNIQUE("organization_id")
);
--> statement-breakpoint
CREATE TABLE "fixflo_sync_state" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"entity_type" varchar NOT NULL,
	"last_sync_at" timestamp,
	"last_successful_sync_at" timestamp,
	"sync_status" varchar DEFAULT 'idle' NOT NULL,
	"error_message" text,
	"records_synced" integer DEFAULT 0 NOT NULL,
	"records_failed" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "fixflo_webhook_logs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"event_type" varchar NOT NULL,
	"fixflo_issue_id" varchar,
	"fixflo_job_id" varchar,
	"payload_json" jsonb NOT NULL,
	"processing_status" varchar DEFAULT 'pending' NOT NULL,
	"error_message" text,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"processed_at" timestamp,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "inspection_categories" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"name" varchar NOT NULL,
	"description" text,
	"sort_order" integer DEFAULT 0,
	"is_default" boolean DEFAULT false,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "inspection_entries" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inspection_id" varchar NOT NULL,
	"section_ref" text NOT NULL,
	"item_ref" text,
	"field_key" varchar NOT NULL,
	"field_type" "field_type" NOT NULL,
	"value_json" jsonb,
	"note" text,
	"photos" text[],
	"videos" text[],
	"maintenance_flag" boolean DEFAULT false,
	"marked_for_review" boolean DEFAULT false,
	"asset_inventory_id" varchar,
	"defects_json" jsonb,
	"offline_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "inspection_entries_offline_id_unique" UNIQUE("offline_id")
);
--> statement-breakpoint
CREATE TABLE "inspection_gallery_assignments" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gallery_image_id" varchar NOT NULL,
	"inspection_id" varchar NOT NULL,
	"section_ref" text NOT NULL,
	"field_key" varchar NOT NULL,
	"created_by_user_id" varchar,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "inspection_gallery_images" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"inspection_id" varchar NOT NULL,
	"object_url" text NOT NULL,
	"file_name" varchar(512),
	"mime_type" varchar(128),
	"byte_size" integer,
	"width" integer,
	"height" integer,
	"uploaded_by_user_id" varchar,
	"capture_latitude" double precision,
	"capture_longitude" double precision,
	"address_match_status" varchar(32),
	"deleted_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "inspection_items" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inspection_id" varchar NOT NULL,
	"category_id" varchar,
	"category" varchar NOT NULL,
	"item_name" varchar NOT NULL,
	"photo_url" text,
	"condition_rating" integer,
	"notes" text,
	"ai_analysis" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "inspection_responses" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inspection_id" varchar NOT NULL,
	"template_point_id" varchar NOT NULL,
	"asset_inventory_id" varchar,
	"condition_rating" "condition_rating",
	"cleanliness_rating" "cleanliness_rating",
	"text_value" text,
	"number_value" integer,
	"checkbox_value" boolean,
	"photo_url" text,
	"notes" text,
	"ai_analysis" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "inspection_template_points" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_id" varchar NOT NULL,
	"category_id" varchar,
	"name" varchar NOT NULL,
	"description" text,
	"data_type" "inspection_point_data_type" DEFAULT 'text' NOT NULL,
	"requires_condition_rating" boolean DEFAULT true,
	"requires_cleanliness_rating" boolean DEFAULT true,
	"requires_photo" boolean DEFAULT false,
	"sort_order" integer DEFAULT 0,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "inspection_templates" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"name" varchar NOT NULL,
	"description" text,
	"scope" "template_scope" DEFAULT 'property' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"parent_template_id" varchar,
	"is_active" boolean DEFAULT true,
	"is_hmo_template" boolean DEFAULT false,
	"structure_json" jsonb NOT NULL,
	"category_id" varchar,
	"ai_max_words" integer DEFAULT 150,
	"ai_instruction" text,
	"ai_include_recommended_actions" boolean DEFAULT false,
	"ai_include_maintenance_issues" boolean DEFAULT false,
	"report_config" jsonb,
	"completion_checklist_id" varchar,
	"platform_template_id" varchar,
	"created_by" varchar NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "inspections" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"template_id" varchar,
	"template_version" integer,
	"template_snapshot_json" jsonb,
	"inventory_snapshot_json" jsonb,
	"property_room_counts_snapshot" jsonb,
	"block_id" varchar,
	"property_id" varchar,
	"tenant_id" varchar,
	"inspector_id" varchar,
	"type" "inspection_type" NOT NULL,
	"status" "inspection_status" DEFAULT 'scheduled' NOT NULL,
	"scheduled_date" timestamp,
	"started_at" timestamp,
	"completed_date" timestamp,
	"submitted_at" timestamp,
	"notes" text,
	"ai_analysis_status" varchar DEFAULT 'idle',
	"ai_analysis_progress" integer DEFAULT 0,
	"ai_analysis_total_fields" integer DEFAULT 0,
	"ai_analysis_error" text,
	"tenant_approval_status" varchar,
	"tenant_approval_deadline" timestamp,
	"tenant_approved_at" timestamp,
	"tenant_approved_by" varchar,
	"tenant_comments" text,
	"credits_consumed" integer,
	"images_count" integer,
	"extensive_inspection_type_id" varchar,
	"completion_checklist_id" varchar,
	"completion_checklist_snapshot_json" jsonb,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "instance_addon_purchases" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"instance_id" varchar NOT NULL,
	"pack_id" varchar NOT NULL,
	"tier_id_at_purchase" varchar NOT NULL,
	"quantity" integer NOT NULL,
	"price_per_inspection" integer NOT NULL,
	"total_price" integer NOT NULL,
	"currency_code" varchar(3) NOT NULL,
	"purchase_date" timestamp DEFAULT now(),
	"expiry_date" timestamp,
	"inspections_used" integer DEFAULT 0,
	"inspections_remaining" integer NOT NULL,
	"status" varchar(20) DEFAULT 'active'
);
--> statement-breakpoint
CREATE TABLE "instance_bundles" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"instance_id" varchar NOT NULL,
	"bundle_id" varchar NOT NULL,
	"purchase_date" timestamp DEFAULT now(),
	"is_active" boolean DEFAULT true,
	"start_date" timestamp DEFAULT now(),
	"end_date" timestamp,
	"bundle_price_monthly" integer,
	"bundle_price_annual" integer,
	"currency_code" varchar(3)
);
--> statement-breakpoint
CREATE TABLE "instance_module_overrides" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"instance_id" varchar NOT NULL,
	"module_id" varchar NOT NULL,
	"override_monthly_price" integer,
	"override_annual_price" integer,
	"override_reason" text,
	"override_set_by" varchar,
	"override_date" timestamp,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "instance_modules" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"instance_id" varchar NOT NULL,
	"module_id" varchar NOT NULL,
	"is_enabled" boolean DEFAULT false NOT NULL,
	"enabled_date" timestamp,
	"disabled_date" timestamp,
	"billing_start_date" timestamp,
	"monthly_price" integer,
	"annual_price" integer,
	"currency_code" varchar(3),
	"usage_limit" integer,
	"current_usage" integer DEFAULT 0,
	"overage_charges" integer DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE "instance_subscriptions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"registration_currency" varchar(3) NOT NULL,
	"current_tier_id" varchar,
	"inspection_quota_included" integer NOT NULL,
	"billing_cycle" "billing_interval" DEFAULT 'monthly' NOT NULL,
	"subscription_start_date" timestamp DEFAULT now(),
	"subscription_renewal_date" timestamp,
	"subscription_status" varchar(20) DEFAULT 'active',
	"first_payment_failure_date" timestamp,
	"override_monthly_fee" integer,
	"override_annual_fee" integer,
	"override_reason" text,
	"override_set_by" varchar,
	"override_date" timestamp,
	CONSTRAINT "instance_subscriptions_organization_id_unique" UNIQUE("organization_id")
);
--> statement-breakpoint
CREATE TABLE "inventories" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"property_id" varchar NOT NULL,
	"template_id" varchar,
	"version" integer DEFAULT 1,
	"is_active" boolean DEFAULT true,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "inventory_items" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inventory_id" varchar NOT NULL,
	"path" text NOT NULL,
	"item_name" varchar NOT NULL,
	"baseline_condition" integer,
	"baseline_cleanliness" integer,
	"baseline_photos" text[],
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "inventory_templates" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"name" varchar NOT NULL,
	"description" text,
	"schema" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"instance_subscription_id" varchar NOT NULL,
	"invoice_number" varchar(50) NOT NULL,
	"period_start" timestamp NOT NULL,
	"period_end" timestamp NOT NULL,
	"billing_cycle" "billing_interval" NOT NULL,
	"currency_code" varchar(3) NOT NULL,
	"line_items" jsonb NOT NULL,
	"subtotal" integer NOT NULL,
	"discount" integer DEFAULT 0,
	"total" integer NOT NULL,
	"status" varchar(20) DEFAULT 'draft',
	"stripe_invoice_id" varchar,
	"pdf_url" varchar,
	"notes" text,
	"created_at" timestamp DEFAULT now(),
	"paid_at" timestamp,
	"due_date" timestamp,
	CONSTRAINT "invoices_invoice_number_unique" UNIQUE("invoice_number")
);
--> statement-breakpoint
CREATE TABLE "knowledge_base_documents" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(500) NOT NULL,
	"file_name" varchar(500) NOT NULL,
	"file_url" varchar(1000) NOT NULL,
	"file_type" varchar(100) NOT NULL,
	"file_size_bytes" integer NOT NULL,
	"extracted_text" text,
	"category" varchar(255),
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"uploaded_by" varchar NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "maintenance_document_attachments" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"quote_id" varchar,
	"invoice_id" varchar,
	"storage_key" text NOT NULL,
	"file_name" varchar NOT NULL,
	"mime_type" varchar,
	"file_size_bytes" integer,
	"uploaded_by_user_id" varchar NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "maintenance_document_sequences" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"document_type" varchar NOT NULL,
	"year" integer NOT NULL,
	"next_value" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "maintenance_invoice_lines" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" varchar NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"name" varchar DEFAULT '' NOT NULL,
	"description" text,
	"sku" varchar,
	"category" varchar DEFAULT 'labour' NOT NULL,
	"unit" varchar DEFAULT 'hour' NOT NULL,
	"quantity" numeric DEFAULT '1' NOT NULL,
	"unit_price_minor" integer DEFAULT 0 NOT NULL,
	"vat_rate" varchar DEFAULT 'standard_20' NOT NULL,
	"line_net_minor" integer DEFAULT 0 NOT NULL,
	"line_tax_minor" integer DEFAULT 0 NOT NULL,
	"line_total_minor" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "maintenance_invoice_payments" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" varchar NOT NULL,
	"organization_id" varchar NOT NULL,
	"amount_minor" integer NOT NULL,
	"paid_at" timestamp NOT NULL,
	"method" varchar NOT NULL,
	"reference" varchar,
	"notes" text,
	"recorded_by_user_id" varchar NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "maintenance_invoice_share_tokens" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" varchar NOT NULL,
	"organization_id" varchar NOT NULL,
	"token_hash" varchar NOT NULL,
	"expires_at" timestamp NOT NULL,
	"revoked_at" timestamp,
	"viewed_at" timestamp,
	"created_by_user_id" varchar NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "maintenance_invoices" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"work_order_id" varchar NOT NULL,
	"quote_id" varchar,
	"property_id" varchar,
	"block_id" varchar,
	"status" varchar DEFAULT 'draft' NOT NULL,
	"invoice_number" integer NOT NULL,
	"invoice_reference" varchar NOT NULL,
	"currency" "currency" DEFAULT 'GBP' NOT NULL,
	"recipient_contact_id" varchar,
	"recipient_user_id" varchar,
	"recipient_name" varchar,
	"recipient_email" varchar,
	"recipient_phone" varchar,
	"recipient_address" text,
	"notes" text,
	"due_at" timestamp,
	"subtotal_minor" integer DEFAULT 0 NOT NULL,
	"tax_minor" integer DEFAULT 0 NOT NULL,
	"total_minor" integer DEFAULT 0 NOT NULL,
	"paid_minor" integer DEFAULT 0 NOT NULL,
	"payment_status" varchar DEFAULT 'unpaid' NOT NULL,
	"sent_at" timestamp,
	"voided_at" timestamp,
	"void_reason" text,
	"prepared_by_user_id" varchar NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "maintenance_job_feedback" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"work_order_id" varchar NOT NULL,
	"token" varchar NOT NULL,
	"rating" integer,
	"improvement_notes" text,
	"submitted_at" timestamp,
	"submitted_by_email" varchar,
	"tenant_user_id" varchar,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "maintenance_price_book_items" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"name" varchar NOT NULL,
	"sku" varchar,
	"description" text,
	"unit" varchar DEFAULT 'hour' NOT NULL,
	"default_unit_price_minor" integer NOT NULL,
	"currency" "currency" DEFAULT 'GBP' NOT NULL,
	"vat_rate" varchar DEFAULT 'standard_20' NOT NULL,
	"category" varchar DEFAULT 'labour' NOT NULL,
	"cost_rate_minor" integer,
	"environment_tags" text[] DEFAULT '{}'::text[],
	"productivity_rate" numeric,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "maintenance_quote_lines" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quote_id" varchar NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"name" varchar DEFAULT '' NOT NULL,
	"description" text,
	"sku" varchar,
	"category" varchar DEFAULT 'labour' NOT NULL,
	"unit" varchar DEFAULT 'hour' NOT NULL,
	"quantity" numeric DEFAULT '1' NOT NULL,
	"unit_price_minor" integer DEFAULT 0 NOT NULL,
	"vat_rate" varchar DEFAULT 'standard_20' NOT NULL,
	"line_net_minor" integer DEFAULT 0 NOT NULL,
	"line_tax_minor" integer DEFAULT 0 NOT NULL,
	"line_total_minor" integer DEFAULT 0 NOT NULL,
	"price_book_item_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "maintenance_quote_share_tokens" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quote_id" varchar NOT NULL,
	"organization_id" varchar NOT NULL,
	"token_hash" varchar NOT NULL,
	"expires_at" timestamp NOT NULL,
	"revoked_at" timestamp,
	"viewed_at" timestamp,
	"created_by_user_id" varchar NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "maintenance_quotes" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"work_order_id" varchar NOT NULL,
	"property_id" varchar,
	"block_id" varchar,
	"status" varchar DEFAULT 'draft' NOT NULL,
	"quote_number" integer NOT NULL,
	"quote_reference" varchar NOT NULL,
	"version_number" integer DEFAULT 1 NOT NULL,
	"quote_type" varchar DEFAULT 'original' NOT NULL,
	"currency" "currency" DEFAULT 'GBP' NOT NULL,
	"recipient_contact_id" varchar,
	"recipient_user_id" varchar,
	"recipient_name" varchar,
	"recipient_email" varchar,
	"recipient_phone" varchar,
	"recipient_address" text,
	"scope_description" text,
	"engineer_notes" text,
	"valid_until" timestamp,
	"subtotal_minor" integer DEFAULT 0 NOT NULL,
	"tax_minor" integer DEFAULT 0 NOT NULL,
	"total_minor" integer DEFAULT 0 NOT NULL,
	"prepared_by_user_id" varchar NOT NULL,
	"submitted_at" timestamp,
	"submitted_by_user_id" varchar,
	"owner_decided_at" timestamp,
	"owner_decided_by_user_id" varchar,
	"owner_decision" varchar,
	"owner_decision_reason" text,
	"customer_decided_at" timestamp,
	"customer_decision" varchar,
	"customer_decision_reason" text,
	"sent_at" timestamp,
	"converted_at" timestamp,
	"expires_at" timestamp,
	"parent_quote_id" varchar,
	"superseded_by_quote_id" varchar,
	"variation_of_quote_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "maintenance_request_messages" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"maintenance_request_id" varchar NOT NULL,
	"author_user_id" varchar NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "maintenance_request_tags" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"maintenance_request_id" varchar NOT NULL,
	"tag_id" varchar NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "maintenance_requests" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"property_id" varchar,
	"block_id" varchar,
	"reported_by" varchar NOT NULL,
	"assigned_to" varchar,
	"title" varchar NOT NULL,
	"description" text,
	"status" "maintenance_status" DEFAULT 'open' NOT NULL,
	"priority" varchar DEFAULT 'medium' NOT NULL,
	"photo_urls" text[],
	"ai_suggested_fixes" text,
	"ai_analysis_json" jsonb,
	"source" "maintenance_source" DEFAULT 'manual' NOT NULL,
	"inspection_id" varchar,
	"inspection_entry_id" varchar,
	"fixflo_issue_id" varchar,
	"fixflo_job_id" varchar,
	"fixflo_status" varchar,
	"fixflo_contractor_name" varchar,
	"fixflo_synced_at" timestamp,
	"due_date" timestamp,
	"verification_status" varchar(64) DEFAULT 'none',
	"verified_at" timestamp,
	"verified_by" varchar,
	"verification_notes" text,
	"asset_id" varchar,
	"location_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "marketplace_modules" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"module_key" varchar(50) NOT NULL,
	"description" text,
	"icon_name" varchar(50),
	"is_available_globally" boolean DEFAULT true NOT NULL,
	"default_enabled" boolean DEFAULT false NOT NULL,
	"display_order" integer NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "marketplace_modules_module_key_unique" UNIQUE("module_key")
);
--> statement-breakpoint
CREATE TABLE "message_templates" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"name" varchar(255) NOT NULL,
	"subject" varchar(500) NOT NULL,
	"body" text NOT NULL,
	"description" text,
	"variables" text[],
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" varchar NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "module_bundles" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"description" text,
	"discount_percentage" numeric(5, 2),
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "module_limits" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"module_id" varchar NOT NULL,
	"limit_type" "limit_type" NOT NULL,
	"included_quantity" integer NOT NULL,
	"overage_price" integer NOT NULL,
	"overage_currency" varchar(3) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "module_pricing" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"module_id" varchar NOT NULL,
	"currency_code" varchar(3) NOT NULL,
	"price_monthly" integer NOT NULL,
	"price_annual" integer NOT NULL,
	"last_updated" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" varchar NOT NULL,
	"organization_id" varchar NOT NULL,
	"type" varchar NOT NULL,
	"title" varchar NOT NULL,
	"message" text NOT NULL,
	"data" jsonb,
	"is_read" boolean DEFAULT false NOT NULL,
	"read_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "organization_rent_settings" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"days_before_due_1" integer DEFAULT 10 NOT NULL,
	"days_before_due_2" integer DEFAULT 5 NOT NULL,
	"days_before_due_3" integer DEFAULT 2 NOT NULL,
	"reminder1_subject" text,
	"reminder1_body" text,
	"reminder2_subject" text,
	"reminder2_body" text,
	"reminder3_subject" text,
	"reminder3_body" text,
	"overdue_subject" text,
	"overdue_body" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "organization_rent_settings_organization_id_unique" UNIQUE("organization_id")
);
--> statement-breakpoint
CREATE TABLE "organization_room_categories" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"name" varchar(120) NOT NULL,
	"name_normalized" varchar(120) NOT NULL,
	"slug" varchar(80) NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "organization_sms_templates" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"rent_pre_due_1_body" text,
	"rent_pre_due_2_body" text,
	"rent_pre_due_3_body" text,
	"rent_overdue_body" text,
	"comparison_report_body" text,
	"check_in_inspection_body" text,
	"check_out_inspection_body" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "organization_sms_templates_organization_id_unique" UNIQUE("organization_id")
);
--> statement-breakpoint
CREATE TABLE "organization_trademarks" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"image_url" varchar NOT NULL,
	"display_order" integer DEFAULT 0,
	"alt_text" varchar,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "organization_unit_pricing" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"price_per_unit_monthly" numeric(12, 2) DEFAULT '0' NOT NULL,
	"price_per_unit_annual" numeric(12, 2) DEFAULT '0' NOT NULL,
	"currency_code" varchar(3) DEFAULT 'GBP' NOT NULL,
	"features_included" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "organization_unit_pricing_organization_id_unique" UNIQUE("organization_id")
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar NOT NULL,
	"owner_id" varchar NOT NULL,
	"stripe_customer_id" varchar,
	"subscription_status" "subscription_status" DEFAULT 'inactive',
	"subscription_level" "subscription_level" DEFAULT 'free',
	"country_code" varchar(2) DEFAULT 'GB',
	"current_plan_id" varchar,
	"trial_enforced" boolean DEFAULT false NOT NULL,
	"trial_start_at" timestamp,
	"trial_end_at" timestamp,
	"is_active" boolean DEFAULT true,
	"included_inspections_per_month" integer DEFAULT 0,
	"used_inspections_this_month" integer DEFAULT 0,
	"topup_inspections_balance" integer DEFAULT 0,
	"billing_cycle_reset_at" timestamp,
	"preferred_currency" "currency" DEFAULT 'GBP',
	"default_ai_max_words" integer DEFAULT 150,
	"default_ai_instruction" text,
	"logo_url" varchar,
	"trademark_url" varchar,
	"branding_name" varchar,
	"branding_email" varchar,
	"branding_phone" varchar,
	"branding_address" text,
	"branding_website" varchar,
	"branding_primary_color" varchar,
	"branding_report_palette" jsonb,
	"branding_palette_meta" jsonb,
	"finance_email" varchar,
	"auto_renew_enabled" boolean DEFAULT false,
	"auto_renew_bundle_id" varchar,
	"auto_renew_threshold" integer DEFAULT 10,
	"auto_renew_last_run_at" timestamp,
	"auto_renew_failure_count" integer DEFAULT 0,
	"comparison_alert_threshold" integer DEFAULT 20,
	"tenant_portal_community_enabled" boolean DEFAULT true,
	"tenant_portal_comparison_enabled" boolean DEFAULT true,
	"tenant_portal_chatbot_enabled" boolean DEFAULT true,
	"tenant_portal_maintenance_enabled" boolean DEFAULT true,
	"check_in_approval_period_days" integer DEFAULT 5,
	"rentals_enabled" boolean DEFAULT true NOT NULL,
	"tenancies_enabled" boolean DEFAULT true NOT NULL,
	"compliance_enabled" boolean DEFAULT true NOT NULL,
	"maintenance_enabled" boolean DEFAULT true NOT NULL,
	"hmo_compliance_enabled" boolean DEFAULT false NOT NULL,
	"communications_enabled" boolean DEFAULT true NOT NULL,
	"communications_emergency_guidance" text,
	"communications_default_landing" boolean DEFAULT false NOT NULL,
	"ivy_enabled" boolean DEFAULT true NOT NULL,
	"block_management_enabled" boolean DEFAULT false NOT NULL,
	"bm_ppm_enabled" boolean DEFAULT false NOT NULL,
	"bm_s20_enabled" boolean DEFAULT false NOT NULL,
	"bm_finance_import_enabled" boolean DEFAULT false NOT NULL,
	"bm_portals_enabled" boolean DEFAULT false NOT NULL,
	"bm_s20_policy_json" jsonb,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "plans" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" "plan_code" NOT NULL,
	"name" varchar(100) NOT NULL,
	"monthly_price_gbp" integer NOT NULL,
	"annual_price_gbp" integer,
	"monthly_price_usd" integer,
	"annual_price_usd" integer,
	"monthly_price_aed" integer,
	"annual_price_aed" integer,
	"included_inspections" integer DEFAULT 0 NOT NULL,
	"included_credits" integer NOT NULL,
	"soft_cap" integer DEFAULT 5000,
	"topup_price_per_inspection_gbp" integer,
	"topup_price_per_inspection_usd" integer,
	"topup_price_per_inspection_aed" integer,
	"stripe_price_id_monthly_gbp" varchar,
	"stripe_price_id_annual_gbp" varchar,
	"stripe_price_id_monthly_usd" varchar,
	"stripe_price_id_annual_usd" varchar,
	"stripe_price_id_monthly_aed" varchar,
	"stripe_price_id_annual_aed" varchar,
	"is_custom" boolean DEFAULT false,
	"is_active" boolean DEFAULT true,
	"sort_order" integer DEFAULT 0,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "plans_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "platform_inspection_templates" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar NOT NULL,
	"description" text,
	"scope" "template_scope" DEFAULT 'property' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true,
	"structure_json" jsonb NOT NULL,
	"ai_max_words" integer DEFAULT 150,
	"ai_instruction" text,
	"ai_include_recommended_actions" boolean DEFAULT false,
	"ai_include_maintenance_issues" boolean DEFAULT false,
	"report_config" jsonb,
	"created_by_admin_id" varchar,
	"source_organization_id" varchar,
	"source_template_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "platform_settings" (
	"key" varchar(80) PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "pricing_override_history" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"instance_id" varchar NOT NULL,
	"override_type" "override_type" NOT NULL,
	"target_id" varchar NOT NULL,
	"old_price_monthly" integer,
	"new_price_monthly" integer,
	"old_price_annual" integer,
	"new_price_annual" integer,
	"reason" text,
	"changed_by" varchar,
	"change_date" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "properties" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar,
	"name" varchar NOT NULL,
	"address" text NOT NULL,
	"property_type" varchar,
	"image_url" text,
	"sqft" integer,
	"landlord_contact_id" varchar,
	"fixflo_property_id" varchar,
	"fixflo_synced_at" timestamp,
	"bedrooms" integer DEFAULT 1 NOT NULL,
	"kitchens" integer DEFAULT 1 NOT NULL,
	"bathrooms" integer DEFAULT 1 NOT NULL,
	"living_rooms" integer DEFAULT 1 NOT NULL,
	"floor_plan_url" text,
	"floor_plan_mime_type" varchar(128),
	"floor_plan_file_name" varchar(512),
	"floor_plan_uploaded_at" timestamp,
	"floor_plan_analysis_status" "floor_plan_analysis_status" DEFAULT 'none' NOT NULL,
	"floor_plan_analysis_json" jsonb,
	"floor_plan_analysed_at" timestamp,
	"hmo_classification" varchar(32),
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "property_deposits" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"property_id" varchar NOT NULL,
	"tenant_assignment_id" varchar NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"currency" varchar(3) DEFAULT 'GBP' NOT NULL,
	"received_date" timestamp,
	"payment_method" varchar(40),
	"status" "property_deposit_status" DEFAULT 'held' NOT NULL,
	"returned_amount" numeric(12, 2),
	"deducted_amount" numeric(12, 2),
	"deduction_reason" text,
	"notes" text,
	"receipt_url" text,
	"created_by" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "property_expenses" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"property_id" varchar NOT NULL,
	"description" text NOT NULL,
	"category" "property_expense_category" DEFAULT 'other' NOT NULL,
	"expense_date" timestamp NOT NULL,
	"supplier" varchar(255),
	"supplier_contact" varchar(255),
	"amount" numeric(12, 2) NOT NULL,
	"currency" varchar(3) DEFAULT 'GBP' NOT NULL,
	"warranty_expiry" timestamp,
	"warranty_notes" text,
	"photo_url" text,
	"receipt_url" text,
	"asset_inventory_id" varchar,
	"notes" text,
	"created_by" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "property_rooms" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"property_id" varchar NOT NULL,
	"category_id" varchar NOT NULL,
	"name" varchar(160) NOT NULL,
	"width_mm" integer,
	"length_mm" integer,
	"ceiling_height_mm" integer,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"source" varchar(20) DEFAULT 'manual' NOT NULL,
	"ai_confidence" varchar(20),
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "property_tags" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" varchar NOT NULL,
	"tag_id" varchar NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "quotation_activity_log" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quotation_request_id" varchar NOT NULL,
	"action" varchar(50) NOT NULL,
	"performed_by" varchar NOT NULL,
	"performed_by_type" varchar(20) NOT NULL,
	"details" jsonb,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "quotation_requests" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"requested_inspections" integer NOT NULL,
	"currency" varchar(3) NOT NULL,
	"preferred_billing_period" "billing_interval" NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"customer_notes" text,
	"assigned_admin_id" varchar,
	"viewed_by_customer_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "quotations" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quotation_request_id" varchar NOT NULL,
	"quoted_price" integer NOT NULL,
	"quoted_inspections" integer NOT NULL,
	"billing_period" "billing_interval" NOT NULL,
	"currency" varchar(3) NOT NULL,
	"admin_notes" text,
	"customer_notes" text,
	"created_by" varchar NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "reapit_connections" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"reapit_customer_id" varchar,
	"status" varchar DEFAULT 'disconnected' NOT NULL,
	"encrypted_tokens" text,
	"last_error" text,
	"connected_at" timestamp,
	"disconnected_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "reapit_connections_organization_id_unique" UNIQUE("organization_id")
);
--> statement-breakpoint
CREATE TABLE "reapit_entity_mappings" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"entity_type" varchar NOT NULL,
	"reapit_id" varchar NOT NULL,
	"inspect360_table" varchar NOT NULL,
	"inspect360_id" varchar NOT NULL,
	"last_synced_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "reapit_jobs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar,
	"kind" varchar NOT NULL,
	"status" varchar DEFAULT 'queued' NOT NULL,
	"run_after" timestamp DEFAULT now(),
	"attempts" integer DEFAULT 0 NOT NULL,
	"payload_json" jsonb DEFAULT '{}'::jsonb,
	"error_message" text,
	"locked_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "reapit_sync_runs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"type" varchar NOT NULL,
	"status" varchar DEFAULT 'queued' NOT NULL,
	"counters_json" jsonb DEFAULT '{}'::jsonb,
	"error_message" text,
	"started_at" timestamp,
	"finished_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "reapit_webhook_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar,
	"event_id" varchar NOT NULL,
	"topic_id" varchar NOT NULL,
	"reapit_entity_id" varchar,
	"reapit_customer_id" varchar,
	"status" varchar DEFAULT 'pending' NOT NULL,
	"payload_json" jsonb,
	"error_message" text,
	"processed_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "reapit_webhook_events_event_id_unique" UNIQUE("event_id")
);
--> statement-breakpoint
CREATE TABLE "rent_periods" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"property_id" varchar NOT NULL,
	"tenant_assignment_id" varchar NOT NULL,
	"period_start" timestamp NOT NULL,
	"period_end" timestamp NOT NULL,
	"due_date" timestamp NOT NULL,
	"amount_due" numeric(12, 2) NOT NULL,
	"amount_paid" numeric(12, 2) DEFAULT '0' NOT NULL,
	"currency" varchar(3) DEFAULT 'GBP' NOT NULL,
	"status" "rent_period_status" DEFAULT 'due' NOT NULL,
	"collected_at" timestamp,
	"notes" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "rent_reminder_log" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"rent_period_id" varchar NOT NULL,
	"reminder_type" varchar(40) NOT NULL,
	"scheduled_for_date" varchar(40) NOT NULL,
	"trigger" varchar(20) DEFAULT 'scheduled' NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"recipient_email" varchar,
	"last_error" text,
	"sent_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"sid" varchar PRIMARY KEY NOT NULL,
	"sess" jsonb NOT NULL,
	"expire" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sms_delivery_log" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"tenant_user_id" varchar,
	"event_type" varchar(60) NOT NULL,
	"event_key" varchar(200) NOT NULL,
	"recipient_phone" varchar(40),
	"status" varchar(30) DEFAULT 'pending' NOT NULL,
	"last_error" text,
	"provider_message_id" varchar(100),
	"sent_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "subscription_tiers" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(100) NOT NULL,
	"code" varchar(100) NOT NULL,
	"description" text,
	"tier_order" integer NOT NULL,
	"included_inspections" integer NOT NULL,
	"base_price_monthly" integer NOT NULL,
	"base_price_annual" integer NOT NULL,
	"annual_discount_percentage" numeric(5, 2) DEFAULT '16.70',
	"per_inspection_price" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"requires_custom_pricing" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "subscription_tiers_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"plan_snapshot_json" jsonb NOT NULL,
	"stripe_subscription_id" varchar,
	"stripe_customer_id" varchar,
	"billing_interval" "billing_interval" DEFAULT 'monthly' NOT NULL,
	"billing_cycle_anchor" timestamp NOT NULL,
	"current_period_start" timestamp NOT NULL,
	"current_period_end" timestamp NOT NULL,
	"status" "subscription_status" DEFAULT 'active' NOT NULL,
	"cancel_at_period_end" boolean DEFAULT false,
	"cancellation_reason" "cancellation_reason",
	"cancellation_reason_text" text,
	"cancelled_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "subscriptions_stripe_subscription_id_unique" UNIQUE("stripe_subscription_id")
);
--> statement-breakpoint
CREATE TABLE "tags" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"name" varchar NOT NULL,
	"color" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "team_categories" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" varchar NOT NULL,
	"category" varchar NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "team_member_availability" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"team_member_id" varchar NOT NULL,
	"weekday" integer NOT NULL,
	"start_time" varchar(8) NOT NULL,
	"end_time" varchar(8) NOT NULL,
	"is_available" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "team_member_unavailability" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"team_member_id" varchar NOT NULL,
	"starts_at" timestamp NOT NULL,
	"ends_at" timestamp NOT NULL,
	"full_day" boolean DEFAULT false NOT NULL,
	"reason" text,
	"kind" varchar(32) DEFAULT 'temporary' NOT NULL,
	"weekday" integer,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "team_members" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" varchar NOT NULL,
	"user_id" varchar,
	"contact_id" varchar,
	"role" varchar DEFAULT 'member',
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "teams" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"name" varchar NOT NULL,
	"description" text,
	"email" varchar,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "template_categories" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"name" varchar NOT NULL,
	"description" text,
	"color" varchar DEFAULT '#5AB5E8',
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "template_inventory_links" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_id" varchar NOT NULL,
	"inventory_template_id" varchar NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "tenancy_attachments" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_assignment_id" varchar NOT NULL,
	"organization_id" varchar NOT NULL,
	"file_name" varchar(255) NOT NULL,
	"file_url" text NOT NULL,
	"file_type" varchar(100),
	"file_size" integer,
	"description" text,
	"uploaded_by" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "tenant_assignment_tags" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_assignment_id" varchar NOT NULL,
	"tag_id" varchar NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "tenant_assignments" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"tenant_id" varchar NOT NULL,
	"property_id" varchar NOT NULL,
	"lease_start_date" timestamp,
	"lease_end_date" timestamp,
	"monthly_rent" numeric(10, 2),
	"deposit_amount" numeric(10, 2),
	"notes" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"next_of_kin_name" varchar(255),
	"next_of_kin_phone" varchar(50),
	"next_of_kin_email" varchar(255),
	"next_of_kin_relationship" varchar(100),
	"has_portal_access" boolean DEFAULT true NOT NULL,
	"rent_due_day" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "tenant_maintenance_chat_messages" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chat_id" varchar NOT NULL,
	"role" varchar NOT NULL,
	"content" text NOT NULL,
	"image_url" varchar,
	"ai_suggested_fixes" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "tenant_maintenance_chats" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"tenant_id" varchar NOT NULL,
	"property_id" varchar NOT NULL,
	"maintenance_request_id" varchar,
	"title" varchar NOT NULL,
	"status" varchar DEFAULT 'active' NOT NULL,
	"draft_json" jsonb,
	"confirmed_at" timestamp,
	"client_submit_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "tenant_maintenance_confirmations" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"chat_id" varchar NOT NULL,
	"submit_id" varchar NOT NULL,
	"maintenance_request_id" varchar NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "tier_pricing" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tier_id" varchar NOT NULL,
	"currency_code" varchar(3) NOT NULL,
	"price_monthly" integer NOT NULL,
	"price_annual" integer NOT NULL,
	"per_inspection_price" integer DEFAULT 0 NOT NULL,
	"last_updated" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "topup_orders" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"pack_size" integer NOT NULL,
	"currency" "currency" NOT NULL,
	"unit_price_minor_units" integer NOT NULL,
	"total_price_minor_units" integer NOT NULL,
	"stripe_payment_intent_id" varchar,
	"status" "topup_status" DEFAULT 'pending' NOT NULL,
	"delivered_batch_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "unit_pricing_catalog" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"price_per_unit_monthly" numeric(12, 2) DEFAULT '0' NOT NULL,
	"price_per_unit_annual" numeric(12, 2) DEFAULT '0' NOT NULL,
	"currency_code" varchar(3) DEFAULT 'GBP' NOT NULL,
	"features_included" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "user_documents" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" varchar NOT NULL,
	"organization_id" varchar NOT NULL,
	"document_name" varchar NOT NULL,
	"document_type" varchar,
	"file_url" varchar NOT NULL,
	"expiry_date" timestamp,
	"expiry_notified_at" timestamp,
	"notes" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "user_tags" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" varchar NOT NULL,
	"tag_id" varchar NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" varchar NOT NULL,
	"password" varchar NOT NULL,
	"email" varchar NOT NULL,
	"first_name" varchar,
	"last_name" varchar,
	"profile_image_url" varchar,
	"phone" varchar,
	"address" jsonb,
	"skills" text[],
	"qualifications" text[],
	"education" text,
	"certificate_urls" text[],
	"role" "user_role" DEFAULT 'owner' NOT NULL,
	"organization_id" varchar,
	"is_active" boolean DEFAULT true NOT NULL,
	"onboarding_completed" boolean DEFAULT false NOT NULL,
	"biometric_enabled" boolean DEFAULT false NOT NULL,
	"last_seen_at" timestamp,
	"reset_token" varchar,
	"reset_token_expiry" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "users_username_unique" UNIQUE("username"),
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "work_logs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_order_id" varchar NOT NULL,
	"note" text NOT NULL,
	"photos" text[],
	"time_spent_minutes" integer,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "work_order_accept_tokens" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"work_order_id" varchar NOT NULL,
	"team_member_id" varchar NOT NULL,
	"user_id" varchar,
	"contact_id" varchar,
	"token_hash" varchar NOT NULL,
	"expires_at" timestamp NOT NULL,
	"revoked_at" timestamp,
	"accepted_at" timestamp,
	"email_sent_at" timestamp,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "work_order_assignment_attempts" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"work_order_id" varchar NOT NULL,
	"team_member_id" varchar NOT NULL,
	"assigned_to_id" varchar,
	"status" varchar(32) DEFAULT 'offered' NOT NULL,
	"reject_reason" text,
	"created_at" timestamp DEFAULT now(),
	"resolved_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "work_order_certificates" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"work_order_id" varchar NOT NULL,
	"property_id" varchar,
	"document_url" text NOT NULL,
	"file_name" varchar(512),
	"mime_type" varchar(128),
	"extraction_status" "work_order_certificate_extraction_status" DEFAULT 'uploaded' NOT NULL,
	"certificate_type" varchar(255),
	"expiry_date" timestamp,
	"extraction_confidence" integer,
	"extraction_raw" jsonb,
	"processing_error" text,
	"compliance_document_id" varchar,
	"created_by" varchar NOT NULL,
	"confirmed_by" varchar,
	"confirmed_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "work_order_completion_checklist_responses" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_order_id" varchar NOT NULL,
	"item_id" varchar NOT NULL,
	"value_json" jsonb,
	"photo_urls" text[] DEFAULT '{}',
	"updated_by" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "work_order_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"work_order_id" varchar NOT NULL,
	"event_type" varchar NOT NULL,
	"actor_user_id" varchar,
	"payload_json" jsonb,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "work_orders" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"maintenance_request_id" varchar NOT NULL,
	"team_id" varchar,
	"contractor_id" varchar,
	"assigned_to_id" varchar,
	"status" "work_order_status" DEFAULT 'assigned' NOT NULL,
	"sla_due" timestamp,
	"scheduled_at" timestamp,
	"arrived_at" timestamp,
	"cost_estimate" integer,
	"cost_actual" integer,
	"variation_notes" text,
	"completed_at" timestamp,
	"completion_checklist_id" varchar,
	"completion_checklist_snapshot_json" jsonb,
	"customer_signature_json" jsonb,
	"customer_signed_at" timestamp,
	"authorisation_status" varchar DEFAULT 'not_required' NOT NULL,
	"approved_quote_id" varchar,
	"authorised_total_minor" integer,
	"created_by" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "hmo_assessments" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"property_id" varchar NOT NULL,
	"licence_version_id" varchar,
	"snapshot_hash" varchar(128),
	"run_reason" varchar(128),
	"engine_version" varchar(64) DEFAULT '1.0',
	"prompt_version" varchar(64),
	"started_at" timestamp DEFAULT now(),
	"completed_at" timestamp,
	"status" varchar(64) DEFAULT 'RUNNING',
	"overall_status" varchar(64),
	"evidence_completeness" integer DEFAULT 0,
	"superseded_by_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	"created_by" varchar
);
--> statement-breakpoint
CREATE TABLE "hmo_audit_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"actor_type" varchar(64) NOT NULL,
	"actor_id" varchar,
	"entity_type" varchar(128) NOT NULL,
	"entity_id" varchar NOT NULL,
	"action" varchar(128) NOT NULL,
	"before_hash" varchar(128),
	"after_hash" varchar(128),
	"correlation_id" varchar(128),
	"metadata" jsonb,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "hmo_case_findings" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"case_id" varchar NOT NULL,
	"finding_id" varchar NOT NULL,
	"finding_status_at_link" varchar(64),
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "hmo_cases" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"property_id" varchar NOT NULL,
	"case_reference" varchar(64) NOT NULL,
	"severity" varchar(32) NOT NULL,
	"status" varchar(64) DEFAULT 'OPEN' NOT NULL,
	"owner_user_id" varchar,
	"created_from_assessment_id" varchar,
	"due_at" timestamp,
	"closure_reason" text,
	"approver_id" varchar,
	"approved_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	"created_by" varchar,
	"updated_by" varchar
);
--> statement-breakpoint
CREATE TABLE "hmo_escalation_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"task_id" varchar NOT NULL,
	"policy_id" varchar,
	"trigger" varchar(128),
	"recipient_user_id" varchar,
	"occurred_at" timestamp DEFAULT now(),
	"delivery_result" text
);
--> statement-breakpoint
CREATE TABLE "hmo_evidence_requests" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"task_id" varchar NOT NULL,
	"recipient_contact_id" varchar,
	"recipient_email" varchar(320),
	"secure_token_hash" varchar(128) NOT NULL,
	"expiry_at" timestamp NOT NULL,
	"request_template" text,
	"sent_at" timestamp,
	"delivered_at" timestamp,
	"response_at" timestamp,
	"status" varchar(64) DEFAULT 'REQUESTED',
	"created_at" timestamp DEFAULT now(),
	"created_by" varchar
);
--> statement-breakpoint
CREATE TABLE "hmo_evidence_reviews" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"task_id" varchar NOT NULL,
	"evidence_id" varchar,
	"evidence_object_url" text,
	"ai_result" jsonb,
	"reviewer_user_id" varchar,
	"decision" varchar(64),
	"decision_at" timestamp,
	"rejection_reason" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "hmo_finding_evidence" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"finding_id" varchar NOT NULL,
	"document_id" text,
	"inspection_id" varchar,
	"page" integer,
	"text_offsets" jsonb,
	"measured_at" timestamp,
	"verification_state" varchar(64) DEFAULT 'AI_REVIEWED',
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "hmo_findings" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"assessment_id" varchar NOT NULL,
	"property_id" varchar NOT NULL,
	"check_id" varchar(32) NOT NULL,
	"subject_ref" varchar(256) NOT NULL,
	"rule_version_id" varchar,
	"status" varchar(64) NOT NULL,
	"severity" varchar(32) NOT NULL,
	"actual_json" jsonb,
	"required_json" jsonb,
	"explanation" text,
	"fingerprint" varchar(512) NOT NULL,
	"confidence" double precision,
	"human_review_required" boolean DEFAULT false,
	"suggested_action_code" varchar(128),
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "hmo_jobs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"property_id" varchar,
	"job_type" varchar(64) NOT NULL,
	"status" varchar(64) DEFAULT 'QUEUED' NOT NULL,
	"progress" integer DEFAULT 0,
	"error_message" text,
	"result_json" jsonb,
	"licence_version_id" varchar,
	"assessment_id" varchar,
	"idempotency_key" varchar(256),
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	"created_by" varchar
);
--> statement-breakpoint
CREATE TABLE "hmo_licence_conditions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"licence_version_id" varchar NOT NULL,
	"condition_no" integer,
	"raw_text" text NOT NULL,
	"structured_rule_json" jsonb,
	"source_pages" integer[],
	"validity" varchar(64) DEFAULT 'PENDING_REVIEW',
	"human_approved" boolean DEFAULT false,
	"exception_notes" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	"created_by" varchar,
	"updated_by" varchar
);
--> statement-breakpoint
CREATE TABLE "hmo_licence_versions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"licence_id" varchar NOT NULL,
	"original_document_id" text,
	"original_object_url" text,
	"file_name" varchar(512),
	"content_hash" varchar(128),
	"version_no" integer DEFAULT 1 NOT NULL,
	"extracted_json" jsonb,
	"page_count" integer,
	"reviewer_id" varchar,
	"review_at" timestamp,
	"confirmed_at" timestamp,
	"effective_from" timestamp,
	"effective_to" timestamp,
	"status" varchar(64) DEFAULT 'DRAFT',
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	"created_by" varchar,
	"updated_by" varchar
);
--> statement-breakpoint
CREATE TABLE "hmo_licences" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"property_id" varchar NOT NULL,
	"licence_number" varchar(128),
	"authority_id" varchar,
	"authority_name" text,
	"holder_contact_id" varchar,
	"holder_name" text,
	"manager_contact_id" varchar,
	"manager_name" text,
	"scheme_type" varchar(128),
	"issue_date" timestamp,
	"expiry_date" timestamp,
	"max_persons" integer,
	"lifecycle_status" varchar(64) DEFAULT 'DRAFT',
	"supersedes_id" varchar,
	"current_version_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	"created_by" varchar,
	"updated_by" varchar
);
--> statement-breakpoint
CREATE TABLE "hmo_occupancy_snapshots" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"property_id" varchar NOT NULL,
	"as_of" timestamp NOT NULL,
	"source_system" varchar(128) DEFAULT 'tenant_assignments',
	"verified_by" varchar,
	"person_count" integer,
	"household_count" integer,
	"confidence" double precision,
	"version" integer DEFAULT 1,
	"created_at" timestamp DEFAULT now(),
	"created_by" varchar
);
--> statement-breakpoint
CREATE TABLE "hmo_org_settings" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"sla_json" jsonb DEFAULT '{}'::jsonb,
	"quiet_hours_json" jsonb DEFAULT '{}'::jsonb,
	"assignment_routing_json" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	"created_by" varchar,
	"updated_by" varchar,
	CONSTRAINT "hmo_org_settings_organization_id_unique" UNIQUE("organization_id")
);
--> statement-breakpoint
CREATE TABLE "hmo_property_profiles" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"property_id" varchar NOT NULL,
	"licensing_scheme_id" varchar,
	"uprn" varchar(32),
	"responsible_region_id" varchar,
	"compliance_owner_id" varchar,
	"profile_status" varchar(64) DEFAULT 'NOT_ASSESSED',
	"overall_status" varchar(64) DEFAULT 'NOT_ASSESSED',
	"evidence_completeness" integer DEFAULT 0,
	"last_assessment_id" varchar,
	"last_assessed_at" timestamp,
	"licence_evidence_status" varchar(64) DEFAULT 'UNKNOWN',
	"licence_evidence_notes" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	"created_by" varchar,
	"updated_by" varchar
);
--> statement-breakpoint
CREATE TABLE "hmo_regulatory_sources" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar,
	"authority_id" varchar,
	"authority_name" text,
	"source_url" text,
	"source_type" varchar(128),
	"content_hash" varchar(128),
	"published_at" timestamp,
	"checked_at" timestamp,
	"status" varchar(64) DEFAULT 'ACTIVE',
	"evidence_document_id" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "hmo_room_allocations" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"occupancy_snapshot_id" varchar NOT NULL,
	"room_id" varchar,
	"pseudonymous_occupant_ref" varchar(128),
	"effective_from" timestamp,
	"effective_to" timestamp,
	"household_ref" varchar(128),
	"age_band" varchar(64),
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "hmo_room_profiles" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"property_id" varchar NOT NULL,
	"existing_room_id" varchar,
	"room_name" varchar(256),
	"room_type" varchar(128),
	"measured_usable_area_m2" double precision,
	"ceiling_height_m" double precision,
	"measured_at" timestamp,
	"measurement_evidence_id" text,
	"declared_permitted_occupancy" integer,
	"sleeping_approved" boolean DEFAULT true,
	"measurement_source" varchar(64) DEFAULT 'manual',
	"human_confirmed" boolean DEFAULT true,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	"created_by" varchar,
	"updated_by" varchar
);
--> statement-breakpoint
CREATE TABLE "hmo_rule_impact_runs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"rule_version_id" varchar NOT NULL,
	"status" varchar(64) DEFAULT 'QUEUED',
	"impacted_property_count" integer DEFAULT 0,
	"completed_count" integer DEFAULT 0,
	"started_at" timestamp,
	"completed_at" timestamp,
	"summary_json" jsonb,
	"created_at" timestamp DEFAULT now(),
	"created_by" varchar
);
--> statement-breakpoint
CREATE TABLE "hmo_rule_versions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar,
	"rule_code" varchar(128) NOT NULL,
	"authority_id" varchar,
	"scheme_id" varchar,
	"jurisdiction" varchar(64) DEFAULT 'England',
	"classification" varchar(128),
	"requirements_json" jsonb,
	"effective_from" timestamp,
	"effective_to" timestamp,
	"approved_by" varchar,
	"approved_at" timestamp,
	"status" varchar(64) DEFAULT 'DRAFT',
	"supersedes_id" varchar,
	"source_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "hmo_tasks" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"case_id" varchar NOT NULL,
	"finding_id" varchar,
	"property_id" varchar NOT NULL,
	"task_code" varchar(64),
	"assigned_role" varchar(64),
	"assigned_user_id" varchar,
	"title" text NOT NULL,
	"description" text,
	"status" varchar(64) DEFAULT 'OPEN' NOT NULL,
	"due_at" timestamp,
	"priority" varchar(32) DEFAULT 'MEDIUM',
	"approval_policy_id" varchar,
	"escalated_at" timestamp,
	"idempotency_key" varchar(256) NOT NULL,
	"evidence_checklist_json" jsonb,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	"created_by" varchar,
	"updated_by" varchar
);
--> statement-breakpoint
CREATE TABLE "feature_admin_members" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" varchar,
	"email" varchar(320) NOT NULL,
	"membership_status" varchar(32) DEFAULT 'pending' NOT NULL,
	"can_manage_team" boolean DEFAULT false NOT NULL,
	"invited_by_user_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"activated_at" timestamp,
	"removed_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "feedback_attachments" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"feedback_request_id" varchar NOT NULL,
	"message_id" varchar,
	"uploaded_by_user_id" varchar NOT NULL,
	"original_filename" varchar(512),
	"mime_type" varchar(128) NOT NULL,
	"file_size_bytes" integer NOT NULL,
	"storage_key" text NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "feedback_audit_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"feedback_request_id" varchar NOT NULL,
	"actor_user_id" varchar,
	"event_type" varchar(64) NOT NULL,
	"before_value" text,
	"after_value" text,
	"metadata" jsonb,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "feedback_messages" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"feedback_request_id" varchar NOT NULL,
	"author_user_id" varchar NOT NULL,
	"author_name_snapshot" text,
	"body" text NOT NULL,
	"visibility" varchar(16) DEFAULT 'public' NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "feedback_reference_counter" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"next_value" bigint DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feedback_requests" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" varchar(32) NOT NULL,
	"type" varchar(32) NOT NULL,
	"subject" varchar(150) NOT NULL,
	"description" text NOT NULL,
	"status" varchar(32) DEFAULT 'new' NOT NULL,
	"reporter_user_id" varchar NOT NULL,
	"reporter_name_snapshot" text,
	"reporter_email_snapshot" varchar(320),
	"organization_id" varchar,
	"organization_name_snapshot" text,
	"source_page" text,
	"client_context" jsonb,
	"assigned_to_user_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	"resolved_at" timestamp,
	"closed_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "communication_actions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"case_id" varchar NOT NULL,
	"title" varchar(300) NOT NULL,
	"description" text,
	"assignee_id" varchar,
	"due_at" timestamp,
	"status" varchar(32) DEFAULT 'open' NOT NULL,
	"required" boolean DEFAULT false NOT NULL,
	"completed_by" varchar,
	"completed_at" timestamp,
	"evidence_ref" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "communication_approvals" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"case_id" varchar NOT NULL,
	"type" varchar(64) DEFAULT 'manager_decision' NOT NULL,
	"requested_by" varchar NOT NULL,
	"eligible_team_id" varchar,
	"eligible_user_id" varchar,
	"decision" varchar(32),
	"reason" text,
	"terms_json" jsonb,
	"decided_by" varchar,
	"decided_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "communication_audit_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"case_id" varchar NOT NULL,
	"actor_type" varchar(32) DEFAULT 'user' NOT NULL,
	"actor_id" varchar,
	"event_type" varchar(64) NOT NULL,
	"before_json" jsonb,
	"after_json" jsonb,
	"reason" text,
	"correlation_id" varchar(64),
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "communication_case_links" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"case_id" varchar NOT NULL,
	"entity_type" varchar(64) NOT NULL,
	"entity_id" varchar NOT NULL,
	"relationship" varchar(64) DEFAULT 'related' NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "communication_cases" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"reference" varchar(32) NOT NULL,
	"subject" varchar(300) NOT NULL,
	"category_id" varchar NOT NULL,
	"status" varchar(32) DEFAULT 'new' NOT NULL,
	"priority" varchar(16) DEFAULT 'medium' NOT NULL,
	"source" varchar(32) DEFAULT 'tenant_portal' NOT NULL,
	"tenant_id" varchar,
	"tenancy_id" varchar,
	"property_id" varchar,
	"block_id" varchar,
	"unit_label" varchar(120),
	"owner_user_id" varchar,
	"owner_team_id" varchar,
	"summary" text,
	"next_action_at" timestamp,
	"first_response_due_at" timestamp,
	"resolution_due_at" timestamp,
	"first_response_at" timestamp,
	"resolved_at" timestamp,
	"closed_at" timestamp,
	"resolution_summary" text,
	"reopen_reason" text,
	"policy_snapshot_json" jsonb,
	"ai_suggestion_json" jsonb,
	"unread_for_staff" boolean DEFAULT true NOT NULL,
	"unread_for_tenant" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by_user_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "communication_categories" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"key" varchar(64) NOT NULL,
	"label" varchar(120) NOT NULL,
	"default_priority" varchar(16) DEFAULT 'medium' NOT NULL,
	"default_team_id" varchar,
	"approval_policy" varchar(32) DEFAULT 'none' NOT NULL,
	"first_response_hours" integer DEFAULT 4 NOT NULL,
	"resolution_hours" integer DEFAULT 48 NOT NULL,
	"notify_on_assign" boolean DEFAULT true NOT NULL,
	"escalate_overdue" boolean DEFAULT true NOT NULL,
	"sla_json" jsonb,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 100 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "communication_channel_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar,
	"provider" varchar(64) NOT NULL,
	"external_event_id" varchar(255) NOT NULL,
	"processing_status" varchar(32) DEFAULT 'pending' NOT NULL,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"correlation_id" varchar(64),
	"payload_json" jsonb,
	"error_message" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "communication_document_sequences" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"year" integer NOT NULL,
	"next_value" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "communication_messages" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"case_id" varchar NOT NULL,
	"direction" varchar(16) DEFAULT 'inbound' NOT NULL,
	"visibility" varchar(16) DEFAULT 'tenant' NOT NULL,
	"channel" varchar(32) DEFAULT 'tenant_portal' NOT NULL,
	"body" text NOT NULL,
	"author_user_id" varchar,
	"author_name_snapshot" text,
	"delivery_status" varchar(32) DEFAULT 'not_applicable' NOT NULL,
	"provider_message_id" varchar(255),
	"provider_thread_id" varchar(255),
	"attachments_json" jsonb,
	"received_at" timestamp,
	"sent_at" timestamp,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "communication_sla_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"case_id" varchar NOT NULL,
	"timer_type" varchar(32) NOT NULL,
	"deadline" timestamp NOT NULL,
	"paused_at" timestamp,
	"resumed_at" timestamp,
	"pause_reason" text,
	"escalation_level" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "arrears_case_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"case_id" varchar NOT NULL,
	"event_type" varchar(48) NOT NULL,
	"note" text,
	"actor_user_id" varchar,
	"metadata_json" jsonb,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "arrears_cases" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"account_id" varchar NOT NULL,
	"status" varchar(32) DEFAULT 'review_required' NOT NULL,
	"overdue_minor" integer DEFAULT 0 NOT NULL,
	"oldest_due_date" timestamp,
	"assigned_to" varchar,
	"next_action_at" timestamp,
	"last_contact_at" timestamp,
	"hold_reason" text,
	"resolved_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "bank_transactions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"bank_account_label" varchar(120),
	"value_date" timestamp NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" varchar(3) DEFAULT 'GBP' NOT NULL,
	"direction" varchar(16) DEFAULT 'in' NOT NULL,
	"reference" varchar(255),
	"counterparty" varchar(255),
	"source_id" varchar(160),
	"fingerprint" varchar(160),
	"raw_json" jsonb,
	"match_state" varchar(24) DEFAULT 'unmatched' NOT NULL,
	"suggested_account_id" varchar,
	"receipt_id" varchar,
	"import_batch_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "financial_audit_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"entity_type" varchar(48) NOT NULL,
	"entity_id" varchar NOT NULL,
	"action" varchar(64) NOT NULL,
	"actor_user_id" varchar,
	"before_json" jsonb,
	"after_json" jsonb,
	"reason" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "payment_plans" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"account_id" varchar NOT NULL,
	"case_id" varchar,
	"original_arrears_minor" integer NOT NULL,
	"status" varchar(24) DEFAULT 'active' NOT NULL,
	"notes" text,
	"approved_by" varchar,
	"approved_at" timestamp,
	"created_by" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "plan_instalments" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"plan_id" varchar NOT NULL,
	"due_date" timestamp NOT NULL,
	"amount_minor" integer NOT NULL,
	"paid_minor" integer DEFAULT 0 NOT NULL,
	"status" varchar(24) DEFAULT 'due' NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "reconciliation_links" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"run_id" varchar NOT NULL,
	"bank_transaction_id" varchar NOT NULL,
	"receipt_id" varchar,
	"reviewer_id" varchar,
	"confirmed_at" timestamp,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "reconciliation_runs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"bank_account_label" varchar(120),
	"opened_at" timestamp DEFAULT now(),
	"closed_at" timestamp,
	"opening_balance_minor" integer DEFAULT 0,
	"closing_balance_minor" integer,
	"status" varchar(24) DEFAULT 'open' NOT NULL,
	"reviewer_id" varchar,
	"notes" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "rent_accounts" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"tenancy_id" varchar NOT NULL,
	"property_id" varchar NOT NULL,
	"currency" varchar(3) DEFAULT 'GBP' NOT NULL,
	"jurisdiction" varchar(32) DEFAULT 'england' NOT NULL,
	"tenancy_type" varchar(40) DEFAULT 'assured_shorthold' NOT NULL,
	"collection_account_id" varchar,
	"payer_reference" varchar(120),
	"status" varchar(24) DEFAULT 'active' NOT NULL,
	"timezone" varchar(64) DEFAULT 'Europe/London' NOT NULL,
	"month_end_rule" varchar(32) DEFAULT 'clamp_to_last_day' NOT NULL,
	"unapplied_credit_minor" integer DEFAULT 0 NOT NULL,
	"migrated_from_legacy" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "rent_adjustments" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"account_id" varchar NOT NULL,
	"charge_id" varchar,
	"receipt_id" varchar,
	"type" varchar(32) NOT NULL,
	"amount_minor" integer NOT NULL,
	"reason" text,
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"approved_by" varchar,
	"approved_at" timestamp,
	"posted_at" timestamp,
	"reversal_of" varchar,
	"created_by" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "rent_allocations" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"receipt_id" varchar NOT NULL,
	"charge_id" varchar NOT NULL,
	"amount_minor" integer NOT NULL,
	"effective_at" timestamp NOT NULL,
	"reversal_of" varchar,
	"is_reversed" boolean DEFAULT false NOT NULL,
	"created_by" varchar,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "rent_charges" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"account_id" varchar NOT NULL,
	"schedule_version_id" varchar,
	"period_start" timestamp NOT NULL,
	"period_end" timestamp NOT NULL,
	"due_date" timestamp NOT NULL,
	"amount_minor" integer NOT NULL,
	"allocated_minor" integer DEFAULT 0 NOT NULL,
	"type" varchar(32) DEFAULT 'rent' NOT NULL,
	"status" varchar(24) DEFAULT 'scheduled' NOT NULL,
	"linked_reversal_id" varchar,
	"legacy_period_id" varchar,
	"posted_at" timestamp,
	"effective_date" timestamp,
	"currency" varchar(3) DEFAULT 'GBP' NOT NULL,
	"idempotency_key" varchar(160),
	"created_by" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "rent_notification_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"account_id" varchar,
	"case_id" varchar,
	"channel" varchar(32) DEFAULT 'email' NOT NULL,
	"template_key" varchar(64),
	"status" varchar(24) DEFAULT 'queued' NOT NULL,
	"scheduled_for" timestamp,
	"sent_at" timestamp,
	"dedupe_key" varchar(160),
	"payload_json" jsonb,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "rent_receipts" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"account_id" varchar,
	"amount_minor" integer NOT NULL,
	"allocated_minor" integer DEFAULT 0 NOT NULL,
	"channel" varchar(32) DEFAULT 'manual' NOT NULL,
	"reference" varchar(160),
	"received_at" timestamp NOT NULL,
	"confirmed_at" timestamp,
	"external_id" varchar(160),
	"source" varchar(80),
	"status" varchar(24) DEFAULT 'pending' NOT NULL,
	"allocation_state" varchar(24) DEFAULT 'unallocated' NOT NULL,
	"bank_account_id" varchar,
	"bank_transaction_id" varchar,
	"currency" varchar(3) DEFAULT 'GBP' NOT NULL,
	"idempotency_key" varchar(160),
	"notes" text,
	"created_by" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "rent_reviews" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"account_id" varchar NOT NULL,
	"current_amount_minor" integer NOT NULL,
	"proposed_amount_minor" integer,
	"status" varchar(32) DEFAULT 'eligibility_check' NOT NULL,
	"eligibility_notes" text,
	"proposed_effective_date" timestamp,
	"notice_served_at" timestamp,
	"notice_evidence_id" varchar,
	"challenge_status" varchar(48),
	"approved_by" varchar,
	"approved_at" timestamp,
	"effective_at" timestamp,
	"schedule_version_id" varchar,
	"created_by" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "rent_schedule_versions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"account_id" varchar NOT NULL,
	"amount_minor" integer NOT NULL,
	"frequency" varchar(24) DEFAULT 'monthly' NOT NULL,
	"due_day" integer DEFAULT 1 NOT NULL,
	"due_rule" varchar(64) DEFAULT 'day_of_month' NOT NULL,
	"effective_from" timestamp NOT NULL,
	"effective_to" timestamp,
	"proration_rule" varchar(32) DEFAULT 'actual_days' NOT NULL,
	"approved_by" varchar,
	"approved_at" timestamp,
	"status" varchar(24) DEFAULT 'draft' NOT NULL,
	"evidence_id" varchar,
	"idempotency_key" varchar(120),
	"notes" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "statement_snapshots" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"account_id" varchar NOT NULL,
	"from_date" timestamp NOT NULL,
	"to_date" timestamp NOT NULL,
	"as_of" timestamp NOT NULL,
	"opening_balance_minor" integer DEFAULT 0 NOT NULL,
	"closing_balance_minor" integer DEFAULT 0 NOT NULL,
	"unapplied_credit_minor" integer DEFAULT 0 NOT NULL,
	"payload_json" jsonb NOT NULL,
	"delivered_at" timestamp,
	"delivery_channel" varchar(32),
	"created_by" varchar,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "messaging_attachments" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" varchar NOT NULL,
	"object_path" varchar NOT NULL,
	"file_name" varchar NOT NULL,
	"mime_type" varchar NOT NULL,
	"byte_size" integer DEFAULT 0 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "messaging_conversations" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"type" varchar DEFAULT 'direct' NOT NULL,
	"title" varchar,
	"direct_key" varchar,
	"maintenance_request_id" varchar,
	"created_by_id" varchar NOT NULL,
	"last_message_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "messaging_messages" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" varchar NOT NULL,
	"organization_id" varchar NOT NULL,
	"sender_id" varchar NOT NULL,
	"body" text,
	"client_message_id" varchar,
	"reply_to_message_id" varchar,
	"edited_at" timestamp,
	"deleted_at" timestamp,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "messaging_participants" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" varchar NOT NULL,
	"user_id" varchar NOT NULL,
	"joined_at" timestamp DEFAULT now(),
	"last_read_at" timestamp,
	"muted_until" timestamp
);
--> statement-breakpoint
CREATE TABLE "messaging_reactions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" varchar NOT NULL,
	"user_id" varchar NOT NULL,
	"emoji" varchar NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "messaging_receipts" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" varchar NOT NULL,
	"user_id" varchar NOT NULL,
	"delivered_at" timestamp,
	"read_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "whatsapp_connections" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"status" varchar DEFAULT 'disconnected' NOT NULL,
	"waba_id" varchar,
	"phone_number_id" varchar,
	"display_phone_number" varchar,
	"verified_name" varchar,
	"encrypted_access_token" text,
	"last_error" text,
	"connected_at" timestamp,
	"disconnected_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "whatsapp_message_statuses" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar,
	"wamid" varchar NOT NULL,
	"status" varchar NOT NULL,
	"status_at" timestamp,
	"recipient_id" varchar,
	"error_code" varchar,
	"error_title" text,
	"payload_json" jsonb,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "whatsapp_messages" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"connection_id" varchar,
	"wamid" varchar NOT NULL,
	"direction" varchar NOT NULL,
	"from_wa_id" varchar,
	"phone_number_id" varchar,
	"message_type" varchar,
	"body" text,
	"payload_json" jsonb,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "billing_addons" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(64) NOT NULL,
	"name" varchar(128) NOT NULL,
	"description" text,
	"kind" varchar(32) NOT NULL,
	"monthly_amount_minor" integer,
	"yearly_amount_minor" integer,
	"currency" varchar(3) DEFAULT 'GBP' NOT NULL,
	"stripe_lookup_key_month" varchar(128),
	"stripe_lookup_key_year" varchar(128),
	"max_quantity" integer,
	"properties_per_pack" integer,
	"inspections_per_month" integer,
	"inspections_per_year" integer,
	"available_on_plans_json" jsonb DEFAULT '[]'::jsonb,
	"included_free_on_plans_json" jsonb DEFAULT '[]'::jsonb,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "billing_addons_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "billing_analytics_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar,
	"user_id" varchar,
	"event_name" varchar(64) NOT NULL,
	"metadata_json" jsonb,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "billing_audit_log" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_type" varchar(32) NOT NULL,
	"actor_id" varchar,
	"organization_id" varchar,
	"action" varchar(128) NOT NULL,
	"entity_type" varchar(64),
	"entity_id" varchar,
	"before_json" jsonb,
	"after_json" jsonb,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "billing_org_settings" (
	"organization_id" varchar PRIMARY KEY NOT NULL,
	"auto_topup_enabled" boolean DEFAULT false NOT NULL,
	"auto_topup_pack_code" varchar(64),
	"auto_topup_count_this_month" integer DEFAULT 0 NOT NULL,
	"auto_topup_month_key" varchar(7),
	"money_back_eligible_until" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "billing_plan_prices" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" varchar NOT NULL,
	"plan_code" varchar(64) NOT NULL,
	"cycle" varchar(16) NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" varchar(3) DEFAULT 'GBP' NOT NULL,
	"stripe_lookup_key" varchar(128),
	"payg_unit_minor" integer,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "billing_plans" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(64) NOT NULL,
	"tab" varchar(32) NOT NULL,
	"name" varchar(128) NOT NULL,
	"description" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"popular" boolean DEFAULT false NOT NULL,
	"enquire_only" boolean DEFAULT false NOT NULL,
	"max_properties" integer,
	"max_users" integer,
	"monthly_inspections" integer,
	"yearly_inspections" integer,
	"sms_per_year" integer DEFAULT 0,
	"allows_property_packs" boolean DEFAULT false NOT NULL,
	"allows_extra_users" boolean DEFAULT false NOT NULL,
	"modules_json" jsonb DEFAULT '{}'::jsonb,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "billing_plans_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "billing_platform_config" (
	"key" varchar(80) PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "billing_price_version_items" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" varchar NOT NULL,
	"item_type" varchar(32) NOT NULL,
	"item_code" varchar(64) NOT NULL,
	"payload_json" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "billing_price_versions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"label" varchar(128) NOT NULL,
	"status" varchar(32) DEFAULT 'draft' NOT NULL,
	"published_at" timestamp,
	"published_by" varchar,
	"checksum" varchar(128),
	"notes" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	"created_by" varchar
);
--> statement-breakpoint
CREATE TABLE "billing_subscriptions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"plan_code" varchar(64) NOT NULL,
	"cycle" varchar(16) DEFAULT 'yearly' NOT NULL,
	"price_version_id" varchar,
	"status" varchar(32) DEFAULT 'incomplete' NOT NULL,
	"period_start" timestamp,
	"period_end" timestamp,
	"trial_end" timestamp,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"property_packs" integer DEFAULT 0 NOT NULL,
	"extra_users" integer DEFAULT 0 NOT NULL,
	"hmo_addon" boolean DEFAULT false NOT NULL,
	"stripe_customer_id" varchar,
	"stripe_subscription_id" varchar,
	"first_payment_failure_at" timestamp,
	"scheduled_plan_code" varchar(64),
	"scheduled_cycle" varchar(16),
	"pending_plan_code" varchar(64),
	"pending_cycle" varchar(16),
	"pending_amount_minor" integer,
	"pending_price_version_id" varchar,
	"amount_minor_frozen" integer,
	"currency" varchar(3) DEFAULT 'GBP' NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "billing_subscriptions_organization_id_unique" UNIQUE("organization_id")
);
--> statement-breakpoint
CREATE TABLE "billing_topup_packs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(64) NOT NULL,
	"kind" varchar(32) NOT NULL,
	"name" varchar(128) NOT NULL,
	"quantity" integer NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" varchar(3) DEFAULT 'GBP' NOT NULL,
	"expiry_months" integer DEFAULT 12 NOT NULL,
	"stripe_lookup_key" varchar(128),
	"enabled" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "billing_topup_packs_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "billing_webhook_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"stripe_event_id" varchar(255) NOT NULL,
	"event_type" varchar(128) NOT NULL,
	"payload_json" jsonb,
	"processed_at" timestamp,
	"error" text,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "billing_webhook_events_stripe_event_id_unique" UNIQUE("stripe_event_id")
);
--> statement-breakpoint
CREATE TABLE "channel_deals" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_organization_id" varchar NOT NULL,
	"channel_partner_id" varchar NOT NULL,
	"agreed_rate_bps" integer NOT NULL,
	"payout_schedule" varchar(32) DEFAULT 'monthly_arrears' NOT NULL,
	"agreement_reference" varchar(128),
	"approval_status" varchar(32) DEFAULT 'draft' NOT NULL,
	"effective_from" timestamp NOT NULL,
	"effective_to" timestamp,
	"approved_by_admin_id" varchar,
	"approved_at" timestamp,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "commission_ledger" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" varchar NOT NULL,
	"customer_organization_id" varchar NOT NULL,
	"source_type" varchar(32) NOT NULL,
	"channel_deal_id" varchar,
	"policy_version_id" varchar,
	"provider_invoice_id" varchar(128),
	"payment_ref" varchar(128),
	"line_ref" varchar(128),
	"earning_period_ym" varchar(7) NOT NULL,
	"service_period_ym" varchar(7),
	"currency" varchar(3) DEFAULT 'GBP' NOT NULL,
	"eligible_amount_minor" integer DEFAULT 0 NOT NULL,
	"rate_bps" integer NOT NULL,
	"commission_minor" integer NOT NULL,
	"entry_type" varchar(32) DEFAULT 'accrual' NOT NULL,
	"source_economic_event_key" varchar(255) NOT NULL,
	"original_entry_id" varchar,
	"allocation_status" varchar(32) DEFAULT 'open' NOT NULL,
	"payout_due_ym" varchar(7),
	"payout_proof_url" text,
	"payout_comment" text,
	"paid_at" timestamp,
	"paid_by_admin_id" varchar,
	"metadata_json" jsonb,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "partner_admin_grants" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_user_id" varchar NOT NULL,
	"grant_key" varchar(64) NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "partner_applications" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"applicant_user_id" varchar NOT NULL,
	"legal_name" varchar(255) NOT NULL,
	"contact_email" varchar(255) NOT NULL,
	"message" text,
	"status" varchar(32) DEFAULT 'pending' NOT NULL,
	"reviewed_by_admin_id" varchar,
	"reviewed_at" timestamp,
	"review_note" text,
	"partner_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "partner_audit_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_type" varchar(32) NOT NULL,
	"actor_id" varchar(128),
	"partner_id" varchar,
	"action" varchar(128) NOT NULL,
	"entity_type" varchar(64),
	"entity_id" varchar(128),
	"before_json" jsonb,
	"after_json" jsonb,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "partner_invites" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" varchar NOT NULL,
	"token_hash" varchar(128) NOT NULL,
	"email" varchar(255) NOT NULL,
	"expires_at" timestamp NOT NULL,
	"consumed_at" timestamp,
	"created_by_admin_id" varchar,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "partner_invites_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "partner_policy_versions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_label" varchar(64) NOT NULL,
	"effective_from" timestamp DEFAULT now() NOT NULL,
	"own_discount_bps" integer DEFAULT 2000 NOT NULL,
	"influencer_commission_bps" integer DEFAULT 2000 NOT NULL,
	"min_payout_minor" integer DEFAULT 2500 NOT NULL,
	"attribution_days" integer DEFAULT 90 NOT NULL,
	"annual_allocation_mode" varchar(32) DEFAULT 'monthly_over_term' NOT NULL,
	"payout_currency" varchar(3) DEFAULT 'GBP' NOT NULL,
	"eligible_plan_codes_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"allow_discount_stacking" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "partner_programme_config" (
	"key" varchar(128) PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "partner_users" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" varchar NOT NULL,
	"user_id" varchar NOT NULL,
	"role" varchar(32) DEFAULT 'owner' NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "partners" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"public_code" varchar(64) NOT NULL,
	"legal_name" varchar(255) NOT NULL,
	"display_name" varchar(255),
	"email" varchar(255) NOT NULL,
	"partner_type" varchar(32) DEFAULT 'influencer' NOT NULL,
	"status" varchar(32) DEFAULT 'invited' NOT NULL,
	"country_code" varchar(2) DEFAULT 'GB',
	"currency" varchar(3) DEFAULT 'GBP' NOT NULL,
	"website" text,
	"social_channels_json" jsonb,
	"vat_number" varchar(64),
	"vat_registered" boolean DEFAULT false NOT NULL,
	"sponsor_partner_id" varchar,
	"policy_version_id" varchar,
	"terms_version" varchar(64),
	"terms_accepted_at" timestamp,
	"payout_verified" boolean DEFAULT false NOT NULL,
	"payout_hold" boolean DEFAULT false NOT NULL,
	"bank_details_json" jsonb,
	"stripe_coupon_id" varchar(128),
	"approved_by_admin_id" varchar,
	"approved_at" timestamp,
	"invited_at" timestamp DEFAULT now(),
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "partners_organization_id_unique" UNIQUE("organization_id"),
	CONSTRAINT "partners_public_code_unique" UNIQUE("public_code")
);
--> statement-breakpoint
CREATE TABLE "payout_allocations" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ledger_entry_id" varchar NOT NULL,
	"payout_item_id" varchar NOT NULL,
	"allocated_minor" integer NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "payout_batches" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"period_ym" varchar(7) NOT NULL,
	"currency" varchar(3) DEFAULT 'GBP' NOT NULL,
	"state" varchar(32) DEFAULT 'DRAFT' NOT NULL,
	"total_net_minor" integer DEFAULT 0 NOT NULL,
	"created_by_admin_id" varchar,
	"reviewed_by_admin_id" varchar,
	"approved_by_admin_id" varchar,
	"export_checksum" varchar(128),
	"created_at" timestamp DEFAULT now(),
	"approved_at" timestamp,
	"released_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "payout_items" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" varchar NOT NULL,
	"partner_id" varchar NOT NULL,
	"net_commission_minor" integer DEFAULT 0 NOT NULL,
	"vat_minor" integer DEFAULT 0 NOT NULL,
	"gross_minor" integer DEFAULT 0 NOT NULL,
	"payment_status" varchar(32) DEFAULT 'ELIGIBLE' NOT NULL,
	"bank_transaction_ref" varchar(128),
	"statement_ref" varchar(128),
	"created_at" timestamp DEFAULT now(),
	"paid_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "referral_attributions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_organization_id" varchar NOT NULL,
	"partner_id" varchar NOT NULL,
	"source_click_id" varchar,
	"source_code" varchar(64),
	"eligibility_status" varchar(32) DEFAULT 'eligible' NOT NULL,
	"suppressed_reason" text,
	"registered_at" timestamp DEFAULT now() NOT NULL,
	"locked_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "referral_attributions_customer_organization_id_unique" UNIQUE("customer_organization_id")
);
--> statement-breakpoint
CREATE TABLE "referral_clicks" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" varchar NOT NULL,
	"opaque_token" varchar(64) NOT NULL,
	"partner_code" varchar(64) NOT NULL,
	"expires_at" timestamp NOT NULL,
	"campaign_meta_json" jsonb,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "referral_clicks_opaque_token_unique" UNIQUE("opaque_token")
);
--> statement-breakpoint
CREATE TABLE "ivy_action_proposals" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"case_id" varchar,
	"action_type" varchar(128) NOT NULL,
	"title" varchar(512) NOT NULL,
	"rationale" text,
	"params_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source_refs_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"affected_records_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"policy_version_id" varchar,
	"risk_flags_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"requires_approval" boolean DEFAULT true NOT NULL,
	"estimated_cost_minor" integer,
	"payload_hash" varchar(64),
	"source_version" varchar(128),
	"status" varchar(32) DEFAULT 'pending' NOT NULL,
	"record_version" integer DEFAULT 1 NOT NULL,
	"idempotency_key" varchar(255) NOT NULL,
	"expires_at" timestamp,
	"created_by_user_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "ivy_audit_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"actor_type" varchar(32) NOT NULL,
	"actor_id" varchar,
	"action" varchar(128) NOT NULL,
	"entity_type" varchar(64),
	"entity_id" varchar,
	"case_id" varchar,
	"policy_version_id" varchar,
	"correlation_id" varchar(128),
	"before_json" jsonb,
	"after_json" jsonb,
	"rationale" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "ivy_briefings" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"scope_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"generated_at" timestamp DEFAULT now() NOT NULL,
	"timezone" varchar(64) DEFAULT 'Europe/London' NOT NULL,
	"summary_text" text,
	"metrics_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"priorities_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"source_refs_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"deterministic_only" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "ivy_budget_reservations" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"proposal_id" varchar NOT NULL,
	"case_id" varchar,
	"budget_scope" varchar(128) NOT NULL,
	"amount_minor" integer NOT NULL,
	"status" varchar(32) DEFAULT 'reserved' NOT NULL,
	"expires_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"released_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "ivy_case_affected_assignments" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"case_id" varchar NOT NULL,
	"tenant_assignment_id" varchar NOT NULL,
	"property_id" varchar NOT NULL,
	"scope" varchar(32) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ivy_compliance_evidence" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"obligation_id" varchar NOT NULL,
	"compliance_document_id" varchar,
	"evidence_type" varchar(64) NOT NULL,
	"evidence_ref" varchar(512) NOT NULL,
	"status" varchar(32) DEFAULT 'received' NOT NULL,
	"valid_from" timestamp,
	"valid_until" timestamp,
	"rejection_reason" text,
	"verified_by_user_id" varchar,
	"verified_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ivy_compliance_obligations" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"property_id" varchar,
	"block_id" varchar,
	"compliance_document_id" varchar,
	"rule_id" varchar,
	"obligation_type" varchar(128) NOT NULL,
	"state" varchar(32) DEFAULT 'unknown' NOT NULL,
	"due_at" timestamp,
	"next_action_at" timestamp,
	"owner_user_id" varchar,
	"verified_evidence_id" varchar,
	"record_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ivy_compliance_rules" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar,
	"jurisdiction" varchar(64) NOT NULL,
	"obligation_type" varchar(128) NOT NULL,
	"property_type" varchar(64),
	"tenure_type" varchar(64),
	"version" integer NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"renewal_lead_days" integer NOT NULL,
	"validity_days" integer,
	"rules_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"approved_by_user_id" varchar,
	"approved_at" timestamp,
	"is_active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ivy_conversations" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"user_id" varchar NOT NULL,
	"mode" varchar(32) DEFAULT 'ask' NOT NULL,
	"title" varchar(255),
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "ivy_decisions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"case_id" varchar,
	"proposal_id" varchar,
	"title" varchar(512) NOT NULL,
	"decision_type" varchar(64) DEFAULT 'manual_review' NOT NULL,
	"status" varchar(32) DEFAULT 'pending' NOT NULL,
	"severity" varchar(32) DEFAULT 'medium' NOT NULL,
	"rationale" text,
	"evidence_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"amount_minor" integer,
	"policy_version_id" varchar,
	"record_version" integer DEFAULT 1 NOT NULL,
	"due_at" timestamp,
	"approver_user_id" varchar,
	"decided_by_user_id" varchar,
	"decision_reason" text,
	"decided_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "ivy_email_settings" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"user_id" varchar NOT NULL,
	"morning_enabled" boolean DEFAULT false NOT NULL,
	"morning_hour" integer DEFAULT 8 NOT NULL,
	"morning_minute" integer DEFAULT 0 NOT NULL,
	"days_mask" integer DEFAULT 62 NOT NULL,
	"urgent_enabled" boolean DEFAULT false NOT NULL,
	"offered_at" timestamp,
	"last_morning_sent_on" date,
	"last_urgent_sent_at" timestamp,
	"checked_at" timestamp,
	"timezone" varchar(64) DEFAULT 'Europe/London' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ivy_emergency_escalations" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"case_id" varchar,
	"source_type" varchar(64) NOT NULL,
	"source_record_id" varchar NOT NULL,
	"idempotency_key" varchar(255) NOT NULL,
	"playbook_key" varchar(128) NOT NULL,
	"status" varchar(32) DEFAULT 'pending' NOT NULL,
	"cover_user_ids_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"current_cover_index" integer DEFAULT 0 NOT NULL,
	"current_cover_user_id" varchar,
	"provider_effect_id" varchar,
	"acknowledgement_timeout_minutes" integer DEFAULT 10 NOT NULL,
	"acknowledgement_due_at" timestamp NOT NULL,
	"acknowledged_at" timestamp,
	"acknowledged_by_user_id" varchar,
	"resolved_at" timestamp,
	"metadata_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ivy_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"event_type" varchar(128) NOT NULL,
	"source" varchar(64) NOT NULL,
	"source_record_id" varchar,
	"case_id" varchar,
	"actor_type" varchar(32),
	"actor_id" varchar,
	"correlation_id" varchar(128),
	"causation_id" varchar(128),
	"idempotency_key" varchar(255) NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"payload_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"occurred_at" timestamp DEFAULT now() NOT NULL,
	"received_at" timestamp DEFAULT now() NOT NULL,
	"outbox_status" varchar(32) DEFAULT 'pending' NOT NULL,
	"outbox_attempts" integer DEFAULT 0 NOT NULL,
	"outbox_next_attempt_at" timestamp,
	"outbox_processed_at" timestamp,
	"outbox_last_error" text
);
--> statement-breakpoint
CREATE TABLE "ivy_executions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"proposal_id" varchar NOT NULL,
	"idempotency_key" varchar(255) NOT NULL,
	"status" varchar(32) DEFAULT 'queued' NOT NULL,
	"attempt" integer DEFAULT 0 NOT NULL,
	"provider_ref" varchar(255),
	"result_json" jsonb,
	"error_message" text,
	"started_at" timestamp,
	"completed_at" timestamp,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "ivy_jobs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"job_type" varchar(64) NOT NULL,
	"title" varchar(512) NOT NULL,
	"status" varchar(32) DEFAULT 'queued' NOT NULL,
	"case_id" varchar,
	"proposal_id" varchar,
	"payload_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"result_json" jsonb,
	"error_message" text,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"next_run_at" timestamp,
	"started_at" timestamp,
	"completed_at" timestamp,
	"created_by_user_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "ivy_messages" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" varchar NOT NULL,
	"organization_id" varchar NOT NULL,
	"role" varchar(32) NOT NULL,
	"content" text NOT NULL,
	"sources_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"metadata_json" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "ivy_metric_snapshots" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"period_start" timestamp NOT NULL,
	"period_end" timestamp NOT NULL,
	"timezone" varchar(64) DEFAULT 'Europe/London' NOT NULL,
	"metric_key" varchar(128) NOT NULL,
	"metric_def_version" integer DEFAULT 1 NOT NULL,
	"numerator" integer DEFAULT 0 NOT NULL,
	"denominator" integer DEFAULT 0 NOT NULL,
	"value_numeric" integer,
	"exclusions_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"definition" text,
	"generated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ivy_monitor_alerts" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"record_type" varchar(64) NOT NULL,
	"record_id" varchar NOT NULL,
	"alert_kind" varchar(64) NOT NULL,
	"window_key" varchar(32) NOT NULL,
	"category" varchar(64) NOT NULL,
	"severity" varchar(32) DEFAULT 'medium' NOT NULL,
	"title" varchar(512) NOT NULL,
	"detail" text,
	"href" varchar(512),
	"due_at" timestamp,
	"property_id" varchar,
	"block_id" varchar,
	"assignee_user_id" varchar,
	"status" varchar(32) DEFAULT 'open' NOT NULL,
	"snoozed_until" timestamp,
	"acknowledged_at" timestamp,
	"acknowledged_by_user_id" varchar,
	"dismissed_at" timestamp,
	"dismissed_by_user_id" varchar,
	"dismiss_reason" text,
	"resolved_at" timestamp,
	"first_seen_at" timestamp DEFAULT now() NOT NULL,
	"last_seen_at" timestamp DEFAULT now() NOT NULL,
	"source_refs_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"metadata_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "ivy_monitor_runs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"completed_at" timestamp,
	"alert_count" integer DEFAULT 0 NOT NULL,
	"opened_count" integer DEFAULT 0 NOT NULL,
	"resolved_count" integer DEFAULT 0 NOT NULL,
	"triggered_by" varchar(64) DEFAULT 'system' NOT NULL,
	"triggered_by_user_id" varchar,
	"summary_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "ivy_policies" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"portfolio_id" varchar,
	"workflow_type" varchar(64),
	"version" integer DEFAULT 1 NOT NULL,
	"autonomy_level" varchar(32) DEFAULT 'employee' NOT NULL,
	"pause_automation" boolean DEFAULT false NOT NULL,
	"designated_cover_user_id" varchar,
	"dry_run" boolean DEFAULT true NOT NULL,
	"briefing_hour" integer DEFAULT 8 NOT NULL,
	"briefing_minute" integer DEFAULT 30 NOT NULL,
	"briefing_timezone" varchar(64) DEFAULT 'Europe/London' NOT NULL,
	"max_spend_minor" integer DEFAULT 0 NOT NULL,
	"hourly_cost_minor" integer,
	"permitted_actions_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"rules_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"effective_at" timestamp DEFAULT now() NOT NULL,
	"created_by_user_id" varchar,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "ivy_provider_effects" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"case_id" varchar,
	"effect_type" varchar(64) NOT NULL,
	"channel" varchar(32) NOT NULL,
	"recipient_ref" varchar(255) NOT NULL,
	"template_key" varchar(128),
	"payload_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"idempotency_key" varchar(255) NOT NULL,
	"delivery_mode" varchar(16) DEFAULT 'fake' NOT NULL,
	"status" varchar(32) DEFAULT 'recorded' NOT NULL,
	"provider_ref" varchar(255),
	"delivered_at" timestamp,
	"acknowledged_at" timestamp,
	"last_error" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ivy_rent_reminder_suppressions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"rent_period_id" varchar NOT NULL,
	"tenant_assignment_id" varchar NOT NULL,
	"kind" varchar(32) NOT NULL,
	"reason" text NOT NULL,
	"source_ref" varchar(255),
	"active_from" timestamp DEFAULT now() NOT NULL,
	"active_until" timestamp,
	"created_by_user_id" varchar NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ivy_stage_instances" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"case_id" varchar NOT NULL,
	"workflow_definition_id" varchar,
	"stage_key" varchar(64) NOT NULL,
	"stage_label" varchar(255) NOT NULL,
	"status" varchar(32) DEFAULT 'pending' NOT NULL,
	"owner_user_id" varchar,
	"owner_label" varchar(128),
	"waiting_on" varchar(255),
	"linked_record_type" varchar(64),
	"linked_record_id" varchar,
	"linked_href" varchar(512),
	"dependency_ids_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp,
	"due_at" timestamp,
	"completed_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "ivy_workflow_definitions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar,
	"workflow_type" varchar(64) NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"label" varchar(255) NOT NULL,
	"stages_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "operational_cases" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"portfolio_id" varchar,
	"property_id" varchar,
	"block_id" varchar,
	"unit_id" varchar,
	"tenant_assignment_id" varchar,
	"case_type" varchar(64) NOT NULL,
	"severity" varchar(32) DEFAULT 'medium' NOT NULL,
	"state" varchar(32) DEFAULT 'open' NOT NULL,
	"title" varchar(512) NOT NULL,
	"summary" text,
	"owner_user_id" varchar,
	"workflow_version" integer DEFAULT 1 NOT NULL,
	"source_refs_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"linked_maintenance_id" varchar,
	"linked_work_order_id" varchar,
	"linked_inspection_id" varchar,
	"linked_compliance_id" varchar,
	"linked_communication_case_id" varchar,
	"due_at" timestamp,
	"opened_at" timestamp DEFAULT now() NOT NULL,
	"last_event_at" timestamp DEFAULT now(),
	"closed_at" timestamp,
	"closure_reason" text,
	"record_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "block_locations" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"parent_id" varchar,
	"property_id" varchar,
	"name" varchar NOT NULL,
	"location_type" varchar DEFAULT 'common' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"access_notes" text,
	"responsibility" text,
	"inspection_template_id" varchar,
	"cost_schedule_code" varchar,
	"notes" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "block_stakeholder_roles" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"property_id" varchar,
	"contact_id" varchar,
	"user_id" varchar,
	"role" varchar NOT NULL,
	"effective_from" timestamp DEFAULT now() NOT NULL,
	"effective_to" timestamp,
	"verification_status" varchar DEFAULT 'unverified' NOT NULL,
	"portal_scope" varchar DEFAULT 'none',
	"allows_co_ownership" boolean DEFAULT false NOT NULL,
	"service_address" text,
	"contact_preferences" text,
	"verification_evidence_url" text,
	"portal_invite_status" varchar DEFAULT 'none',
	"notes" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "bm_audit_events" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar,
	"actor_user_id" varchar,
	"entity_type" varchar NOT NULL,
	"entity_id" varchar NOT NULL,
	"action" varchar NOT NULL,
	"summary" text,
	"metadata" jsonb,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "bm_company_secretarial_items" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"title" varchar NOT NULL,
	"filing_type" varchar DEFAULT 'board_action' NOT NULL,
	"due_at" timestamp,
	"status" varchar DEFAULT 'open' NOT NULL,
	"owner_user_id" varchar,
	"notes" text,
	"supporting_docs_json" jsonb DEFAULT '[]'::jsonb,
	"completed_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "bm_consultation_records" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"project_id" varchar NOT NULL,
	"applicability_decision" varchar DEFAULT 'pending' NOT NULL,
	"reviewer_user_id" varchar,
	"route" varchar,
	"legal_basis" text,
	"notice_version" integer DEFAULT 1,
	"hub_case_id" varchar,
	"deadline_at" timestamp,
	"deadline_flagged_at" timestamp,
	"exception_basis" text,
	"observations_json" jsonb DEFAULT '[]'::jsonb,
	"recipient_snapshot_json" jsonb DEFAULT '[]'::jsonb,
	"delivery_evidence_json" jsonb DEFAULT '[]'::jsonb,
	"notices_json" jsonb DEFAULT '[]'::jsonb,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "bm_evidence_packs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar,
	"title" varchar NOT NULL,
	"scope_json" jsonb DEFAULT '{}'::jsonb,
	"approved_only" boolean DEFAULT true NOT NULL,
	"missing_index_json" jsonb DEFAULT '[]'::jsonb,
	"redactions_json" jsonb DEFAULT '[]'::jsonb,
	"document_index_json" jsonb DEFAULT '[]'::jsonb,
	"recipient" varchar,
	"status" varchar DEFAULT 'draft' NOT NULL,
	"export_url" text,
	"exported_at" timestamp,
	"exported_by_user_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "bm_ownership_kyc_reviews" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"property_id" varchar,
	"contact_id" varchar,
	"stakeholder_role_id" varchar,
	"status" varchar DEFAULT 'pending' NOT NULL,
	"identity_verified" boolean DEFAULT false NOT NULL,
	"authority_verified" boolean DEFAULT false NOT NULL,
	"restricted_docs_json" jsonb DEFAULT '[]'::jsonb,
	"reviewer_user_id" varchar,
	"notes" text,
	"reviewed_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "bm_project_milestones" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"project_id" varchar NOT NULL,
	"title" varchar NOT NULL,
	"due_at" timestamp,
	"status" varchar DEFAULT 'open' NOT NULL,
	"maintenance_request_id" varchar,
	"completed_at" timestamp,
	"notes" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "bm_project_variations" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"project_id" varchar NOT NULL,
	"title" varchar NOT NULL,
	"description" text,
	"amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"currency" varchar DEFAULT 'GBP' NOT NULL,
	"status" varchar DEFAULT 'draft' NOT NULL,
	"consultation_reassessment_required" boolean DEFAULT false NOT NULL,
	"legal_approved_at" timestamp,
	"legal_approval_user_id" varchar,
	"finance_approved_at" timestamp,
	"finance_approval_user_id" varchar,
	"commitment_id" varchar,
	"approved_at" timestamp,
	"approved_by_user_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "bm_projects" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"title" varchar NOT NULL,
	"scope" text,
	"sponsor_user_id" varchar,
	"estimated_cost" numeric(14, 2),
	"currency" varchar DEFAULT 'GBP' NOT NULL,
	"stage" varchar DEFAULT 'draft' NOT NULL,
	"procurement_strategy" varchar,
	"funding_basis" text,
	"consultation_required" boolean DEFAULT true NOT NULL,
	"planned_start_at" timestamp,
	"planned_end_at" timestamp,
	"risk_notes" text,
	"cost_schedules_json" jsonb DEFAULT '[]'::jsonb,
	"affected_units_json" jsonb DEFAULT '[]'::jsonb,
	"capex_asset_id" varchar,
	"contract_ref" varchar,
	"awarded_supplier_name" varchar,
	"awarded_amount" numeric(14, 2),
	"completion_evidence_json" jsonb DEFAULT '[]'::jsonb,
	"warranties_json" jsonb DEFAULT '[]'::jsonb,
	"final_report_url" text,
	"closed_at" timestamp,
	"closed_by_user_id" varchar,
	"legal_approval_user_id" varchar,
	"legal_approved_at" timestamp,
	"finance_approval_user_id" varchar,
	"finance_approved_at" timestamp,
	"award_blocked_reason" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "bm_restricted_attachments" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"entity_type" varchar NOT NULL,
	"entity_id" varchar NOT NULL,
	"file_url" text NOT NULL,
	"file_name" varchar,
	"classification" varchar DEFAULT 'claim_restricted' NOT NULL,
	"uploaded_by_user_id" varchar,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "bm_sales_packs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"property_id" varchar,
	"lease_register_id" varchar,
	"legal_case_id" varchar,
	"title" varchar NOT NULL,
	"status" varchar DEFAULT 'draft' NOT NULL,
	"include_restricted" boolean DEFAULT false NOT NULL,
	"authorised_by_user_id" varchar,
	"snapshot_json" jsonb,
	"redactions_json" jsonb DEFAULT '[]'::jsonb,
	"exported_at" timestamp,
	"exported_by_user_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "bm_tenders" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"project_id" varchar NOT NULL,
	"supplier_contact_id" varchar,
	"supplier_name" varchar,
	"bid_amount" numeric(14, 2),
	"exclusions" text,
	"recommendation" boolean DEFAULT false NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "building_document_versions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"document_id" varchar NOT NULL,
	"version_number" integer NOT NULL,
	"file_url" text NOT NULL,
	"checksum" varchar,
	"change_reason" text,
	"uploaded_by_user_id" varchar,
	"approved_by_user_id" varchar,
	"approved_at" timestamp,
	"effective_at" timestamp,
	"previous_version_id" varchar,
	"reviewer_user_id" varchar,
	"permissions_json" jsonb DEFAULT '[]'::jsonb,
	"rejected_reason" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "building_documents" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"property_id" varchar,
	"asset_id" varchar,
	"location_id" varchar,
	"project_id" varchar,
	"title" varchar NOT NULL,
	"category" varchar DEFAULT 'general' NOT NULL,
	"classification" varchar DEFAULT 'internal' NOT NULL,
	"status" varchar DEFAULT 'draft' NOT NULL,
	"owner_user_id" varchar,
	"current_version_id" varchar,
	"compliance_document_id" varchar,
	"golden_thread_applicable" boolean DEFAULT false NOT NULL,
	"is_required" boolean DEFAULT false NOT NULL,
	"author_source" varchar,
	"hub_case_id" varchar,
	"permissions_json" jsonb DEFAULT '[]'::jsonb,
	"effective_at" timestamp,
	"review_due_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "client_packs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar,
	"title" varchar NOT NULL,
	"client_label" varchar,
	"scope" varchar DEFAULT 'block',
	"audience" varchar DEFAULT 'directors' NOT NULL,
	"period_start" timestamp,
	"period_end" timestamp,
	"due_at" timestamp,
	"finance_as_of" timestamp,
	"status" varchar DEFAULT 'draft' NOT NULL,
	"template_key" varchar DEFAULT 'monthly_board' NOT NULL,
	"template_version" integer DEFAULT 1 NOT NULL,
	"version_number" integer DEFAULT 1 NOT NULL,
	"supersedes_pack_id" varchar,
	"owner_user_id" varchar,
	"snapshot_json" jsonb,
	"sections_json" jsonb DEFAULT '{}'::jsonb,
	"commentary" text,
	"redactions_json" jsonb DEFAULT '[]'::jsonb,
	"completeness_json" jsonb,
	"freshness_json" jsonb,
	"rejection_reason" text,
	"delivery_log_json" jsonb DEFAULT '[]'::jsonb,
	"evidence_index_json" jsonb DEFAULT '[]'::jsonb,
	"scheduled_draft" boolean DEFAULT false NOT NULL,
	"pdf_url" text,
	"approved_by_user_id" varchar,
	"approved_at" timestamp,
	"published_at" timestamp,
	"published_to_portal" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "insurance_claims" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"incident_id" varchar,
	"policy_id" varchar,
	"claim_reference" varchar,
	"status" varchar DEFAULT 'open' NOT NULL,
	"settlement_ref" varchar,
	"notes" text,
	"decisions_json" jsonb DEFAULT '[]'::jsonb,
	"closed_at" timestamp,
	"closed_reason" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "insurance_incidents" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"property_id" varchar,
	"location_id" varchar,
	"policy_id" varchar,
	"occurred_at" timestamp NOT NULL,
	"incident_type" varchar NOT NULL,
	"severity" varchar DEFAULT 'medium' NOT NULL,
	"reporter_user_id" varchar,
	"restricted" boolean DEFAULT true NOT NULL,
	"summary" text,
	"third_parties_json" jsonb DEFAULT '[]'::jsonb,
	"immediate_actions" text,
	"evidence_refs_json" jsonb DEFAULT '[]'::jsonb,
	"maintenance_request_id" varchar,
	"hub_case_id" varchar,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "insurance_policies" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"policy_ref" varchar NOT NULL,
	"insurer" varchar,
	"broker_contact_id" varchar,
	"cover_scope" text,
	"start_at" timestamp,
	"end_at" timestamp,
	"excess" numeric(12, 2),
	"exclusions" text,
	"valuation_amount" numeric(14, 2),
	"valuation_date" timestamp,
	"valuation_source" text,
	"building_document_id" varchar,
	"status" varchar DEFAULT 'active' NOT NULL,
	"renewal_owner_user_id" varchar,
	"renewal_reminded_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "lease_registers" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"property_id" varchar,
	"unit_label" varchar,
	"building_document_id" varchar,
	"parties_json" jsonb DEFAULT '[]'::jsonb,
	"start_at" timestamp,
	"term_months" integer,
	"demise_summary" text,
	"schedules_json" jsonb DEFAULT '[]'::jsonb,
	"responsibilities_json" jsonb DEFAULT '[]'::jsonb,
	"restrictions_json" jsonb DEFAULT '[]'::jsonb,
	"amendment_refs_json" jsonb DEFAULT '[]'::jsonb,
	"extraction_draft_json" jsonb DEFAULT '{}'::jsonb,
	"verified_clauses_json" jsonb DEFAULT '[]'::jsonb,
	"status" varchar DEFAULT 'active' NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "legal_cases" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"property_id" varchar,
	"lease_register_id" varchar,
	"case_type" varchar NOT NULL,
	"status" varchar DEFAULT 'new' NOT NULL,
	"requester_contact_id" varchar,
	"owner_user_id" varchar,
	"due_at" timestamp,
	"authority" text,
	"requested_decision" text,
	"checklist_json" jsonb DEFAULT '[]'::jsonb,
	"conditions_json" jsonb DEFAULT '[]'::jsonb,
	"timeline_json" jsonb DEFAULT '[]'::jsonb,
	"evidence_refs_json" jsonb DEFAULT '[]'::jsonb,
	"professional_advice" text,
	"decision" text,
	"decided_at" timestamp,
	"decided_by_user_id" varchar,
	"communicated_at" timestamp,
	"hub_case_id" varchar,
	"notes" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "mobilisation_items" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"plan_id" varchar NOT NULL,
	"workstream_key" varchar NOT NULL,
	"title" varchar NOT NULL,
	"responsible_user_id" varchar,
	"due_at" timestamp,
	"severity" varchar DEFAULT 'normal' NOT NULL,
	"required" boolean DEFAULT true NOT NULL,
	"status" varchar DEFAULT 'missing' NOT NULL,
	"dependency_item_id" varchar,
	"compliance_document_id" varchar,
	"inspection_id" varchar,
	"maintenance_request_id" varchar,
	"hub_case_id" varchar,
	"building_document_id" varchar,
	"comments" text,
	"review_reason" text,
	"evidence_requested_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "mobilisation_plans" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"template_id" varchar,
	"template_version" integer,
	"manager_user_id" varchar,
	"status" varchar DEFAULT 'draft' NOT NULL,
	"target_date" timestamp,
	"instruction_date" timestamp,
	"occupancy_stage" varchar,
	"contract_scope" text,
	"exception_json" jsonb,
	"approved_at" timestamp,
	"approved_by_user_id" varchar,
	"operational_activated_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "mobilisation_templates" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar,
	"name" varchar NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"workstreams_json" jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "ppm_occurrences" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"plan_id" varchar NOT NULL,
	"scheduled_window_start" timestamp NOT NULL,
	"scheduled_window_end" timestamp,
	"status" varchar DEFAULT 'pending' NOT NULL,
	"maintenance_request_id" varchar,
	"emitted_at" timestamp,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "ppm_plans" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"asset_id" varchar,
	"location_id" varchar,
	"title" varchar NOT NULL,
	"task_template" text,
	"recurrence_cron" varchar,
	"recurrence" varchar DEFAULT 'monthly' NOT NULL,
	"start_at" timestamp NOT NULL,
	"owner_user_id" varchar,
	"lead_time_days" integer DEFAULT 7 NOT NULL,
	"due_tolerance_days" integer DEFAULT 3 NOT NULL,
	"contractor_contact_id" varchar,
	"evidence_checklist_json" jsonb DEFAULT '[]'::jsonb,
	"required_competencies" jsonb DEFAULT '[]'::jsonb,
	"contractor_override_reason" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "risk_register_items" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"hazard" varchar NOT NULL,
	"scope" text,
	"likelihood" integer DEFAULT 1 NOT NULL,
	"impact" integer DEFAULT 1 NOT NULL,
	"methodology" varchar DEFAULT '5x5_matrix' NOT NULL,
	"owner_user_id" varchar,
	"reviewer_user_id" varchar,
	"review_due_at" timestamp,
	"mitigation" text,
	"residual_risk" varchar,
	"residual_likelihood" integer,
	"residual_impact" integer,
	"compliance_document_id" varchar,
	"maintenance_request_id" varchar,
	"assessment_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "sc_apportionment_previews" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"lease_register_id" varchar,
	"schedule_code" varchar NOT NULL,
	"unit_label" varchar,
	"share_basis" varchar DEFAULT 'percentage' NOT NULL,
	"share_percent" numeric(9, 4),
	"share_amount" numeric(14, 2),
	"validated_percent" numeric(9, 4),
	"source_clause" text,
	"effective_from" timestamp,
	"effective_to" timestamp,
	"reviewer_user_id" varchar,
	"reviewed_at" timestamp,
	"status" varchar DEFAULT 'draft' NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "sc_balances" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"batch_id" varchar,
	"account_ref" varchar NOT NULL,
	"balance_type" varchar DEFAULT 'arrears' NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"outstanding_amount" numeric(14, 2),
	"as_of" timestamp NOT NULL,
	"due_at" timestamp,
	"dispute_flag" boolean DEFAULT false NOT NULL,
	"hub_case_id" varchar,
	"supplier_invoice_ref" varchar,
	"cost_schedule_code" varchar,
	"project_id" varchar,
	"maintenance_request_id" varchar,
	"work_order_id" varchar,
	"reconciled" boolean DEFAULT false NOT NULL,
	"source_id" varchar,
	"source_version" varchar,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "sc_budget_lines" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"batch_id" varchar,
	"period_label" varchar NOT NULL,
	"category" varchar NOT NULL,
	"schedule_code" varchar,
	"budget_amount" numeric(14, 2) NOT NULL,
	"actual_amount" numeric(14, 2),
	"committed_amount" numeric(14, 2),
	"currency" varchar DEFAULT 'GBP' NOT NULL,
	"approval_status" varchar DEFAULT 'draft' NOT NULL,
	"source_id" varchar,
	"source_version" varchar,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "sc_commitments" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"category" varchar,
	"project_id" varchar,
	"maintenance_request_id" varchar,
	"work_order_id" varchar,
	"status" varchar DEFAULT 'open' NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "sc_demand_previews" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"apportionment_preview_id" varchar,
	"period_label" varchar NOT NULL,
	"account_ref" varchar,
	"schedule_code" varchar,
	"preview_amount" numeric(14, 2) NOT NULL,
	"currency" varchar DEFAULT 'GBP' NOT NULL,
	"external_demand_ref" varchar,
	"status" varchar DEFAULT 'preview' NOT NULL,
	"notes" text,
	"created_by_user_id" varchar,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "sc_import_batches" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar,
	"source_system" varchar DEFAULT 'manual_csv' NOT NULL,
	"source_batch_id" varchar,
	"status" varchar DEFAULT 'staged' NOT NULL,
	"external_status" varchar,
	"period_label" varchar,
	"period_locked" boolean DEFAULT false NOT NULL,
	"expected_total" numeric(14, 2),
	"imported_total" numeric(14, 2),
	"as_of" timestamp,
	"totals_json" jsonb,
	"error_json" jsonb,
	"correction_reason" text,
	"correction_authorised_by_user_id" varchar,
	"correction_authorised_at" timestamp,
	"committed_at" timestamp,
	"committed_by_user_id" varchar,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "sc_reserve_drawdown_approvals" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"reserve_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"requested_amount" numeric(14, 2) NOT NULL,
	"purpose" text NOT NULL,
	"status" varchar DEFAULT 'pending' NOT NULL,
	"requested_by_user_id" varchar,
	"approved_by_user_id" varchar,
	"approved_at" timestamp,
	"decision_notes" text,
	"project_id" varchar,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "sc_reserves" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"fund_name" varchar NOT NULL,
	"restricted_purpose" text NOT NULL,
	"balance_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"forecast_amount" numeric(14, 2),
	"currency" varchar DEFAULT 'GBP' NOT NULL,
	"as_of" timestamp,
	"status" varchar DEFAULT 'active' NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "sc_year_end_statements" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"period_label" varchar NOT NULL,
	"title" varchar NOT NULL,
	"status" varchar DEFAULT 'draft' NOT NULL,
	"statement_json" jsonb,
	"approved_by_user_id" varchar,
	"approved_at" timestamp,
	"published_at" timestamp,
	"client_pack_id" varchar,
	"published_by_user_id" varchar,
	"immutable" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "addon_pack_pricing" ADD CONSTRAINT "addon_pack_pricing_pack_id_addon_pack_config_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."addon_pack_config"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "addon_pack_pricing" ADD CONSTRAINT "addon_pack_pricing_tier_id_subscription_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "public"."subscription_tiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "addon_pack_pricing" ADD CONSTRAINT "addon_pack_pricing_currency_code_currency_config_code_fk" FOREIGN KEY ("currency_code") REFERENCES "public"."currency_config"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bundle_modules_junction" ADD CONSTRAINT "bundle_modules_junction_bundle_id_module_bundles_id_fk" FOREIGN KEY ("bundle_id") REFERENCES "public"."module_bundles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bundle_modules_junction" ADD CONSTRAINT "bundle_modules_junction_module_id_marketplace_modules_id_fk" FOREIGN KEY ("module_id") REFERENCES "public"."marketplace_modules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bundle_pricing" ADD CONSTRAINT "bundle_pricing_bundle_id_module_bundles_id_fk" FOREIGN KEY ("bundle_id") REFERENCES "public"."module_bundles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bundle_pricing" ADD CONSTRAINT "bundle_pricing_currency_code_currency_config_code_fk" FOREIGN KEY ("currency_code") REFERENCES "public"."currency_config"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_currency_code_currency_config_code_fk" FOREIGN KEY ("currency_code") REFERENCES "public"."currency_config"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_applied_to_invoice_id_invoices_id_fk" FOREIGN KEY ("applied_to_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_created_by_admin_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "extensive_inspection_pricing" ADD CONSTRAINT "extensive_inspection_pricing_extensive_type_id_extensive_inspection_config_id_fk" FOREIGN KEY ("extensive_type_id") REFERENCES "public"."extensive_inspection_config"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "extensive_inspection_pricing" ADD CONSTRAINT "extensive_inspection_pricing_tier_id_subscription_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "public"."subscription_tiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "extensive_inspection_pricing" ADD CONSTRAINT "extensive_inspection_pricing_currency_code_currency_config_code_fk" FOREIGN KEY ("currency_code") REFERENCES "public"."currency_config"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_addon_purchases" ADD CONSTRAINT "instance_addon_purchases_instance_id_instance_subscriptions_id_fk" FOREIGN KEY ("instance_id") REFERENCES "public"."instance_subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_addon_purchases" ADD CONSTRAINT "instance_addon_purchases_pack_id_addon_pack_config_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."addon_pack_config"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_addon_purchases" ADD CONSTRAINT "instance_addon_purchases_tier_id_at_purchase_subscription_tiers_id_fk" FOREIGN KEY ("tier_id_at_purchase") REFERENCES "public"."subscription_tiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_addon_purchases" ADD CONSTRAINT "instance_addon_purchases_currency_code_currency_config_code_fk" FOREIGN KEY ("currency_code") REFERENCES "public"."currency_config"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_bundles" ADD CONSTRAINT "instance_bundles_instance_id_instance_subscriptions_id_fk" FOREIGN KEY ("instance_id") REFERENCES "public"."instance_subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_bundles" ADD CONSTRAINT "instance_bundles_bundle_id_module_bundles_id_fk" FOREIGN KEY ("bundle_id") REFERENCES "public"."module_bundles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_bundles" ADD CONSTRAINT "instance_bundles_currency_code_currency_config_code_fk" FOREIGN KEY ("currency_code") REFERENCES "public"."currency_config"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_module_overrides" ADD CONSTRAINT "instance_module_overrides_instance_id_instance_subscriptions_id_fk" FOREIGN KEY ("instance_id") REFERENCES "public"."instance_subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_module_overrides" ADD CONSTRAINT "instance_module_overrides_module_id_marketplace_modules_id_fk" FOREIGN KEY ("module_id") REFERENCES "public"."marketplace_modules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_module_overrides" ADD CONSTRAINT "instance_module_overrides_override_set_by_admin_users_id_fk" FOREIGN KEY ("override_set_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_modules" ADD CONSTRAINT "instance_modules_instance_id_instance_subscriptions_id_fk" FOREIGN KEY ("instance_id") REFERENCES "public"."instance_subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_modules" ADD CONSTRAINT "instance_modules_module_id_marketplace_modules_id_fk" FOREIGN KEY ("module_id") REFERENCES "public"."marketplace_modules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_modules" ADD CONSTRAINT "instance_modules_currency_code_currency_config_code_fk" FOREIGN KEY ("currency_code") REFERENCES "public"."currency_config"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_subscriptions" ADD CONSTRAINT "instance_subscriptions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_subscriptions" ADD CONSTRAINT "instance_subscriptions_registration_currency_currency_config_code_fk" FOREIGN KEY ("registration_currency") REFERENCES "public"."currency_config"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_subscriptions" ADD CONSTRAINT "instance_subscriptions_current_tier_id_subscription_tiers_id_fk" FOREIGN KEY ("current_tier_id") REFERENCES "public"."subscription_tiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_subscriptions" ADD CONSTRAINT "instance_subscriptions_override_set_by_admin_users_id_fk" FOREIGN KEY ("override_set_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_instance_subscription_id_instance_subscriptions_id_fk" FOREIGN KEY ("instance_subscription_id") REFERENCES "public"."instance_subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_currency_code_currency_config_code_fk" FOREIGN KEY ("currency_code") REFERENCES "public"."currency_config"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "module_limits" ADD CONSTRAINT "module_limits_module_id_marketplace_modules_id_fk" FOREIGN KEY ("module_id") REFERENCES "public"."marketplace_modules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "module_limits" ADD CONSTRAINT "module_limits_overage_currency_currency_config_code_fk" FOREIGN KEY ("overage_currency") REFERENCES "public"."currency_config"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "module_pricing" ADD CONSTRAINT "module_pricing_module_id_marketplace_modules_id_fk" FOREIGN KEY ("module_id") REFERENCES "public"."marketplace_modules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "module_pricing" ADD CONSTRAINT "module_pricing_currency_code_currency_config_code_fk" FOREIGN KEY ("currency_code") REFERENCES "public"."currency_config"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_unit_pricing" ADD CONSTRAINT "organization_unit_pricing_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pricing_override_history" ADD CONSTRAINT "pricing_override_history_instance_id_instance_subscriptions_id_fk" FOREIGN KEY ("instance_id") REFERENCES "public"."instance_subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pricing_override_history" ADD CONSTRAINT "pricing_override_history_changed_by_admin_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_activity_log" ADD CONSTRAINT "quotation_activity_log_quotation_request_id_quotation_requests_id_fk" FOREIGN KEY ("quotation_request_id") REFERENCES "public"."quotation_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_requests" ADD CONSTRAINT "quotation_requests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_requests" ADD CONSTRAINT "quotation_requests_currency_currency_config_code_fk" FOREIGN KEY ("currency") REFERENCES "public"."currency_config"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_requests" ADD CONSTRAINT "quotation_requests_assigned_admin_id_admin_users_id_fk" FOREIGN KEY ("assigned_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_quotation_request_id_quotation_requests_id_fk" FOREIGN KEY ("quotation_request_id") REFERENCES "public"."quotation_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_currency_currency_config_code_fk" FOREIGN KEY ("currency") REFERENCES "public"."currency_config"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_created_by_admin_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tier_pricing" ADD CONSTRAINT "tier_pricing_tier_id_subscription_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "public"."subscription_tiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tier_pricing" ADD CONSTRAINT "tier_pricing_currency_code_currency_config_code_fk" FOREIGN KEY ("currency_code") REFERENCES "public"."currency_config"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_plan_prices" ADD CONSTRAINT "billing_plan_prices_version_id_billing_price_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."billing_price_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_price_version_items" ADD CONSTRAINT "billing_price_version_items_version_id_billing_price_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."billing_price_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_subscriptions" ADD CONSTRAINT "billing_subscriptions_price_version_id_billing_price_versions_id_fk" FOREIGN KEY ("price_version_id") REFERENCES "public"."billing_price_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_deals" ADD CONSTRAINT "channel_deals_customer_organization_id_organizations_id_fk" FOREIGN KEY ("customer_organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_deals" ADD CONSTRAINT "channel_deals_channel_partner_id_partners_id_fk" FOREIGN KEY ("channel_partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_deals" ADD CONSTRAINT "channel_deals_approved_by_admin_id_admin_users_id_fk" FOREIGN KEY ("approved_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_ledger" ADD CONSTRAINT "commission_ledger_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_ledger" ADD CONSTRAINT "commission_ledger_customer_organization_id_organizations_id_fk" FOREIGN KEY ("customer_organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_ledger" ADD CONSTRAINT "commission_ledger_channel_deal_id_channel_deals_id_fk" FOREIGN KEY ("channel_deal_id") REFERENCES "public"."channel_deals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_ledger" ADD CONSTRAINT "commission_ledger_policy_version_id_partner_policy_versions_id_fk" FOREIGN KEY ("policy_version_id") REFERENCES "public"."partner_policy_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_ledger" ADD CONSTRAINT "commission_ledger_paid_by_admin_id_admin_users_id_fk" FOREIGN KEY ("paid_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_admin_grants" ADD CONSTRAINT "partner_admin_grants_admin_user_id_admin_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_applications" ADD CONSTRAINT "partner_applications_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_applications" ADD CONSTRAINT "partner_applications_applicant_user_id_users_id_fk" FOREIGN KEY ("applicant_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_applications" ADD CONSTRAINT "partner_applications_reviewed_by_admin_id_admin_users_id_fk" FOREIGN KEY ("reviewed_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_applications" ADD CONSTRAINT "partner_applications_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_invites" ADD CONSTRAINT "partner_invites_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_invites" ADD CONSTRAINT "partner_invites_created_by_admin_id_admin_users_id_fk" FOREIGN KEY ("created_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_users" ADD CONSTRAINT "partner_users_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_users" ADD CONSTRAINT "partner_users_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partners" ADD CONSTRAINT "partners_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partners" ADD CONSTRAINT "partners_policy_version_id_partner_policy_versions_id_fk" FOREIGN KEY ("policy_version_id") REFERENCES "public"."partner_policy_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partners" ADD CONSTRAINT "partners_approved_by_admin_id_admin_users_id_fk" FOREIGN KEY ("approved_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_allocations" ADD CONSTRAINT "payout_allocations_ledger_entry_id_commission_ledger_id_fk" FOREIGN KEY ("ledger_entry_id") REFERENCES "public"."commission_ledger"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_allocations" ADD CONSTRAINT "payout_allocations_payout_item_id_payout_items_id_fk" FOREIGN KEY ("payout_item_id") REFERENCES "public"."payout_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_batches" ADD CONSTRAINT "payout_batches_created_by_admin_id_admin_users_id_fk" FOREIGN KEY ("created_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_batches" ADD CONSTRAINT "payout_batches_reviewed_by_admin_id_admin_users_id_fk" FOREIGN KEY ("reviewed_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_batches" ADD CONSTRAINT "payout_batches_approved_by_admin_id_admin_users_id_fk" FOREIGN KEY ("approved_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_items" ADD CONSTRAINT "payout_items_batch_id_payout_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."payout_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_items" ADD CONSTRAINT "payout_items_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_attributions" ADD CONSTRAINT "referral_attributions_customer_organization_id_organizations_id_fk" FOREIGN KEY ("customer_organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_attributions" ADD CONSTRAINT "referral_attributions_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_attributions" ADD CONSTRAINT "referral_attributions_source_click_id_referral_clicks_id_fk" FOREIGN KEY ("source_click_id") REFERENCES "public"."referral_clicks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_clicks" ADD CONSTRAINT "referral_clicks_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_action_proposals" ADD CONSTRAINT "ivy_action_proposals_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_action_proposals" ADD CONSTRAINT "ivy_action_proposals_case_id_operational_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."operational_cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_action_proposals" ADD CONSTRAINT "ivy_action_proposals_policy_version_id_ivy_policies_id_fk" FOREIGN KEY ("policy_version_id") REFERENCES "public"."ivy_policies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_action_proposals" ADD CONSTRAINT "ivy_action_proposals_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_audit_events" ADD CONSTRAINT "ivy_audit_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_briefings" ADD CONSTRAINT "ivy_briefings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_budget_reservations" ADD CONSTRAINT "ivy_budget_reservations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_budget_reservations" ADD CONSTRAINT "ivy_budget_reservations_proposal_id_ivy_action_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."ivy_action_proposals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_budget_reservations" ADD CONSTRAINT "ivy_budget_reservations_case_id_operational_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."operational_cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_case_affected_assignments" ADD CONSTRAINT "ivy_case_affected_assignments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_case_affected_assignments" ADD CONSTRAINT "ivy_case_affected_assignments_case_id_operational_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."operational_cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_case_affected_assignments" ADD CONSTRAINT "ivy_case_affected_assignments_tenant_assignment_id_tenant_assignments_id_fk" FOREIGN KEY ("tenant_assignment_id") REFERENCES "public"."tenant_assignments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_case_affected_assignments" ADD CONSTRAINT "ivy_case_affected_assignments_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_compliance_evidence" ADD CONSTRAINT "ivy_compliance_evidence_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_compliance_evidence" ADD CONSTRAINT "ivy_compliance_evidence_obligation_id_ivy_compliance_obligations_id_fk" FOREIGN KEY ("obligation_id") REFERENCES "public"."ivy_compliance_obligations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_compliance_evidence" ADD CONSTRAINT "ivy_compliance_evidence_verified_by_user_id_users_id_fk" FOREIGN KEY ("verified_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_compliance_obligations" ADD CONSTRAINT "ivy_compliance_obligations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_compliance_obligations" ADD CONSTRAINT "ivy_compliance_obligations_rule_id_ivy_compliance_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."ivy_compliance_rules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_compliance_obligations" ADD CONSTRAINT "ivy_compliance_obligations_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_compliance_rules" ADD CONSTRAINT "ivy_compliance_rules_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_compliance_rules" ADD CONSTRAINT "ivy_compliance_rules_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_conversations" ADD CONSTRAINT "ivy_conversations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_conversations" ADD CONSTRAINT "ivy_conversations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_decisions" ADD CONSTRAINT "ivy_decisions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_decisions" ADD CONSTRAINT "ivy_decisions_case_id_operational_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."operational_cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_decisions" ADD CONSTRAINT "ivy_decisions_proposal_id_ivy_action_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."ivy_action_proposals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_decisions" ADD CONSTRAINT "ivy_decisions_policy_version_id_ivy_policies_id_fk" FOREIGN KEY ("policy_version_id") REFERENCES "public"."ivy_policies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_decisions" ADD CONSTRAINT "ivy_decisions_approver_user_id_users_id_fk" FOREIGN KEY ("approver_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_decisions" ADD CONSTRAINT "ivy_decisions_decided_by_user_id_users_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_email_settings" ADD CONSTRAINT "ivy_email_settings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_email_settings" ADD CONSTRAINT "ivy_email_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_emergency_escalations" ADD CONSTRAINT "ivy_emergency_escalations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_emergency_escalations" ADD CONSTRAINT "ivy_emergency_escalations_case_id_operational_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."operational_cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_emergency_escalations" ADD CONSTRAINT "ivy_emergency_escalations_current_cover_user_id_users_id_fk" FOREIGN KEY ("current_cover_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_emergency_escalations" ADD CONSTRAINT "ivy_emergency_escalations_provider_effect_id_ivy_provider_effects_id_fk" FOREIGN KEY ("provider_effect_id") REFERENCES "public"."ivy_provider_effects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_emergency_escalations" ADD CONSTRAINT "ivy_emergency_escalations_acknowledged_by_user_id_users_id_fk" FOREIGN KEY ("acknowledged_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_events" ADD CONSTRAINT "ivy_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_events" ADD CONSTRAINT "ivy_events_case_id_operational_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."operational_cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_executions" ADD CONSTRAINT "ivy_executions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_executions" ADD CONSTRAINT "ivy_executions_proposal_id_ivy_action_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."ivy_action_proposals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_jobs" ADD CONSTRAINT "ivy_jobs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_jobs" ADD CONSTRAINT "ivy_jobs_case_id_operational_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."operational_cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_jobs" ADD CONSTRAINT "ivy_jobs_proposal_id_ivy_action_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."ivy_action_proposals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_jobs" ADD CONSTRAINT "ivy_jobs_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_messages" ADD CONSTRAINT "ivy_messages_conversation_id_ivy_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."ivy_conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_messages" ADD CONSTRAINT "ivy_messages_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_metric_snapshots" ADD CONSTRAINT "ivy_metric_snapshots_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_monitor_alerts" ADD CONSTRAINT "ivy_monitor_alerts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_monitor_alerts" ADD CONSTRAINT "ivy_monitor_alerts_acknowledged_by_user_id_users_id_fk" FOREIGN KEY ("acknowledged_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_monitor_alerts" ADD CONSTRAINT "ivy_monitor_alerts_dismissed_by_user_id_users_id_fk" FOREIGN KEY ("dismissed_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_monitor_runs" ADD CONSTRAINT "ivy_monitor_runs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_monitor_runs" ADD CONSTRAINT "ivy_monitor_runs_triggered_by_user_id_users_id_fk" FOREIGN KEY ("triggered_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_policies" ADD CONSTRAINT "ivy_policies_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_policies" ADD CONSTRAINT "ivy_policies_designated_cover_user_id_users_id_fk" FOREIGN KEY ("designated_cover_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_policies" ADD CONSTRAINT "ivy_policies_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_provider_effects" ADD CONSTRAINT "ivy_provider_effects_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_provider_effects" ADD CONSTRAINT "ivy_provider_effects_case_id_operational_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."operational_cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_rent_reminder_suppressions" ADD CONSTRAINT "ivy_rent_reminder_suppressions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_rent_reminder_suppressions" ADD CONSTRAINT "ivy_rent_reminder_suppressions_rent_period_id_rent_periods_id_fk" FOREIGN KEY ("rent_period_id") REFERENCES "public"."rent_periods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_rent_reminder_suppressions" ADD CONSTRAINT "ivy_rent_reminder_suppressions_tenant_assignment_id_tenant_assignments_id_fk" FOREIGN KEY ("tenant_assignment_id") REFERENCES "public"."tenant_assignments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_rent_reminder_suppressions" ADD CONSTRAINT "ivy_rent_reminder_suppressions_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_stage_instances" ADD CONSTRAINT "ivy_stage_instances_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_stage_instances" ADD CONSTRAINT "ivy_stage_instances_case_id_operational_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."operational_cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_stage_instances" ADD CONSTRAINT "ivy_stage_instances_workflow_definition_id_ivy_workflow_definitions_id_fk" FOREIGN KEY ("workflow_definition_id") REFERENCES "public"."ivy_workflow_definitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_stage_instances" ADD CONSTRAINT "ivy_stage_instances_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_workflow_definitions" ADD CONSTRAINT "ivy_workflow_definitions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operational_cases" ADD CONSTRAINT "operational_cases_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operational_cases" ADD CONSTRAINT "operational_cases_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_image_analyses_entry_id_idx" ON "ai_image_analyses" USING btree ("inspection_entry_id");--> statement-breakpoint
CREATE INDEX "ai_image_analyses_inspection_id_idx" ON "ai_image_analyses" USING btree ("inspection_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_asset_inventory_org_ref" ON "asset_inventory" USING btree ("organization_id","asset_ref") WHERE "asset_inventory"."asset_ref" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_asset_inventory_org_status" ON "asset_inventory" USING btree ("organization_id","asset_status");--> statement-breakpoint
CREATE INDEX "idx_asset_inventory_location" ON "asset_inventory" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "idx_bundle_tier_pricing_bundle" ON "bundle_tier_pricing" USING btree ("bundle_id");--> statement-breakpoint
CREATE INDEX "idx_bundle_tier_pricing_plan" ON "bundle_tier_pricing" USING btree ("plan_code");--> statement-breakpoint
CREATE INDEX "idx_chat_conversations_user" ON "chat_conversations" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_chat_conversations_org" ON "chat_conversations" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_chat_messages_conversation" ON "chat_messages" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "idx_community_attachments_thread" ON "community_attachments" USING btree ("thread_id");--> statement-breakpoint
CREATE INDEX "idx_community_attachments_post" ON "community_attachments" USING btree ("post_id");--> statement-breakpoint
CREATE INDEX "idx_group_members_group" ON "community_group_members" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "idx_group_members_tenant" ON "community_group_members" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "idx_community_groups_org" ON "community_groups" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_community_groups_block" ON "community_groups" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "idx_community_groups_status" ON "community_groups" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_community_groups_creator" ON "community_groups" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "idx_moderation_log_org" ON "community_moderation_log" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_moderation_log_moderator" ON "community_moderation_log" USING btree ("moderator_id");--> statement-breakpoint
CREATE INDEX "idx_moderation_log_target" ON "community_moderation_log" USING btree ("target_type","target_id");--> statement-breakpoint
CREATE INDEX "idx_community_flags_thread" ON "community_post_flags" USING btree ("thread_id");--> statement-breakpoint
CREATE INDEX "idx_community_flags_post" ON "community_post_flags" USING btree ("post_id");--> statement-breakpoint
CREATE INDEX "idx_community_flags_resolved" ON "community_post_flags" USING btree ("is_resolved");--> statement-breakpoint
CREATE INDEX "idx_community_posts_thread" ON "community_posts" USING btree ("thread_id");--> statement-breakpoint
CREATE INDEX "idx_community_posts_creator" ON "community_posts" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "idx_community_posts_status" ON "community_posts" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_rule_acceptances_tenant" ON "community_rule_acceptances" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "idx_rule_acceptances_org" ON "community_rule_acceptances" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_community_rules_org" ON "community_rules" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_community_rules_active" ON "community_rules" USING btree ("organization_id","is_active");--> statement-breakpoint
CREATE INDEX "idx_tenant_blocks_org" ON "community_tenant_blocks" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_tenant_blocks_tenant" ON "community_tenant_blocks" USING btree ("tenant_user_id");--> statement-breakpoint
CREATE INDEX "idx_community_threads_group" ON "community_threads" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "idx_community_threads_creator" ON "community_threads" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "idx_community_threads_status" ON "community_threads" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_community_threads_activity" ON "community_threads" USING btree ("last_activity_at");--> statement-breakpoint
CREATE INDEX "comparison_comments_report_id_idx" ON "comparison_comments" USING btree ("comparison_report_id");--> statement-breakpoint
CREATE INDEX "comparison_comments_item_id_idx" ON "comparison_comments" USING btree ("comparison_report_item_id");--> statement-breakpoint
CREATE INDEX "comparison_report_items_report_id_idx" ON "comparison_report_items" USING btree ("comparison_report_id");--> statement-breakpoint
CREATE INDEX "comparison_reports_organization_id_idx" ON "comparison_reports" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "comparison_reports_property_id_idx" ON "comparison_reports" USING btree ("property_id");--> statement-breakpoint
CREATE INDEX "comparison_reports_check_out_inspection_id_idx" ON "comparison_reports" USING btree ("check_out_inspection_id");--> statement-breakpoint
CREATE INDEX "completion_checklist_responses_inspection_id_idx" ON "completion_checklist_responses" USING btree ("inspection_id");--> statement-breakpoint
CREATE UNIQUE INDEX "completion_checklist_responses_insp_item_uidx" ON "completion_checklist_responses" USING btree ("inspection_id","item_id");--> statement-breakpoint
CREATE INDEX "completion_checklists_organization_id_idx" ON "completion_checklists" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "compliance_document_types_organization_id_idx" ON "compliance_document_types" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "compliance_type_applicability_org_entity_idx" ON "compliance_type_applicability" USING btree ("organization_id","entity_type","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "compliance_type_applicability_unique_idx" ON "compliance_type_applicability" USING btree ("organization_id","entity_type","entity_id","document_type");--> statement-breakpoint
CREATE INDEX "idx_country_pricing_country_plan" ON "country_pricing_overrides" USING btree ("country_code","plan_id");--> statement-breakpoint
CREATE INDEX "idx_credit_batches_org_expires" ON "credit_batches" USING btree ("organization_id","expires_at");--> statement-breakpoint
CREATE INDEX "idx_credit_batches_org_granted" ON "credit_batches" USING btree ("organization_id","granted_at");--> statement-breakpoint
CREATE INDEX "idx_credit_batches_org_kind_expires" ON "credit_batches" USING btree ("organization_id","credit_kind","expires_at");--> statement-breakpoint
CREATE INDEX "idx_credit_ledger_org_created" ON "credit_ledger" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_credit_ledger_batch" ON "credit_ledger" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "idx_credit_requests_org" ON "credit_requests" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_credit_requests_user" ON "credit_requests" USING btree ("requested_by_user_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_credit_requests_status" ON "credit_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "idx_entitlement_events_org" ON "entitlement_events" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "entitlement_notification_log_event_uidx" ON "entitlement_notification_log" USING btree ("organization_id","notification_type","event_key");--> statement-breakpoint
CREATE INDEX "idx_entitlement_notification_log_status" ON "entitlement_notification_log" USING btree ("status","updated_at");--> statement-breakpoint
CREATE INDEX "idx_feedback_user" ON "feedback_submissions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_feedback_status" ON "feedback_submissions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_feedback_category" ON "feedback_submissions" USING btree ("category");--> statement-breakpoint
CREATE INDEX "idx_feedback_priority" ON "feedback_submissions" USING btree ("priority");--> statement-breakpoint
CREATE INDEX "idx_feedback_created" ON "feedback_submissions" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "fixflo_sync_state_organization_id_idx" ON "fixflo_sync_state" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "fixflo_webhook_logs_organization_id_idx" ON "fixflo_webhook_logs" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "fixflo_webhook_logs_event_type_idx" ON "fixflo_webhook_logs" USING btree ("event_type");--> statement-breakpoint
CREATE INDEX "fixflo_webhook_logs_processing_status_idx" ON "fixflo_webhook_logs" USING btree ("processing_status");--> statement-breakpoint
CREATE INDEX "inspection_entries_inspection_id_idx" ON "inspection_entries" USING btree ("inspection_id");--> statement-breakpoint
CREATE INDEX "inspection_entries_offline_id_idx" ON "inspection_entries" USING btree ("offline_id");--> statement-breakpoint
CREATE INDEX "inspection_gallery_assignments_inspection_id_idx" ON "inspection_gallery_assignments" USING btree ("inspection_id");--> statement-breakpoint
CREATE INDEX "inspection_gallery_assignments_image_id_idx" ON "inspection_gallery_assignments" USING btree ("gallery_image_id");--> statement-breakpoint
CREATE INDEX "inspection_gallery_assignments_dest_idx" ON "inspection_gallery_assignments" USING btree ("inspection_id","section_ref","field_key");--> statement-breakpoint
CREATE UNIQUE INDEX "inspection_gallery_assignments_unique_uidx" ON "inspection_gallery_assignments" USING btree ("gallery_image_id","section_ref","field_key");--> statement-breakpoint
CREATE INDEX "inspection_gallery_images_inspection_id_idx" ON "inspection_gallery_images" USING btree ("inspection_id");--> statement-breakpoint
CREATE INDEX "inspection_gallery_images_org_id_idx" ON "inspection_gallery_images" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inspection_gallery_images_insp_url_uidx" ON "inspection_gallery_images" USING btree ("inspection_id","object_url");--> statement-breakpoint
CREATE INDEX "inspection_templates_platform_template_id_idx" ON "inspection_templates" USING btree ("platform_template_id");--> statement-breakpoint
CREATE INDEX "inspections_organization_id_idx" ON "inspections" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "inspections_tenant_id_idx" ON "inspections" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "idx_kb_docs_active" ON "knowledge_base_documents" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "idx_kb_docs_category" ON "knowledge_base_documents" USING btree ("category");--> statement-breakpoint
CREATE INDEX "maintenance_doc_attachments_org_idx" ON "maintenance_document_attachments" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "maintenance_doc_attachments_quote_idx" ON "maintenance_document_attachments" USING btree ("quote_id");--> statement-breakpoint
CREATE INDEX "maintenance_doc_attachments_invoice_idx" ON "maintenance_document_attachments" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "maintenance_doc_attachments_storage_idx" ON "maintenance_document_attachments" USING btree ("storage_key");--> statement-breakpoint
CREATE UNIQUE INDEX "maintenance_document_sequences_org_type_year_uidx" ON "maintenance_document_sequences" USING btree ("organization_id","document_type","year");--> statement-breakpoint
CREATE INDEX "maintenance_invoice_lines_invoice_idx" ON "maintenance_invoice_lines" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "maintenance_invoice_payments_invoice_idx" ON "maintenance_invoice_payments" USING btree ("invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "maintenance_invoice_share_tokens_hash_uidx" ON "maintenance_invoice_share_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "maintenance_invoices_org_idx" ON "maintenance_invoices" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "maintenance_invoices_work_order_idx" ON "maintenance_invoices" USING btree ("work_order_id");--> statement-breakpoint
CREATE INDEX "maintenance_invoices_org_property_idx" ON "maintenance_invoices" USING btree ("organization_id","property_id");--> statement-breakpoint
CREATE INDEX "maintenance_invoices_org_block_idx" ON "maintenance_invoices" USING btree ("organization_id","block_id");--> statement-breakpoint
CREATE UNIQUE INDEX "maintenance_invoices_org_number_uidx" ON "maintenance_invoices" USING btree ("organization_id","invoice_number");--> statement-breakpoint
CREATE UNIQUE INDEX "maintenance_job_feedback_token_uidx" ON "maintenance_job_feedback" USING btree ("token");--> statement-breakpoint
CREATE UNIQUE INDEX "maintenance_job_feedback_wo_uidx" ON "maintenance_job_feedback" USING btree ("work_order_id");--> statement-breakpoint
CREATE INDEX "maintenance_job_feedback_org_idx" ON "maintenance_job_feedback" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "maintenance_price_book_items_org_idx" ON "maintenance_price_book_items" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "maintenance_price_book_items_org_active_idx" ON "maintenance_price_book_items" USING btree ("organization_id","active");--> statement-breakpoint
CREATE UNIQUE INDEX "maintenance_price_book_items_org_sku_uidx" ON "maintenance_price_book_items" USING btree ("organization_id","sku") WHERE sku IS NOT NULL AND length(trim(sku)) > 0;--> statement-breakpoint
CREATE INDEX "maintenance_quote_lines_quote_idx" ON "maintenance_quote_lines" USING btree ("quote_id");--> statement-breakpoint
CREATE INDEX "maintenance_quote_share_tokens_quote_idx" ON "maintenance_quote_share_tokens" USING btree ("quote_id");--> statement-breakpoint
CREATE UNIQUE INDEX "maintenance_quote_share_tokens_hash_uidx" ON "maintenance_quote_share_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "maintenance_quotes_org_idx" ON "maintenance_quotes" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "maintenance_quotes_work_order_idx" ON "maintenance_quotes" USING btree ("work_order_id");--> statement-breakpoint
CREATE INDEX "maintenance_quotes_org_status_idx" ON "maintenance_quotes" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "maintenance_quotes_org_property_idx" ON "maintenance_quotes" USING btree ("organization_id","property_id");--> statement-breakpoint
CREATE INDEX "maintenance_quotes_org_block_idx" ON "maintenance_quotes" USING btree ("organization_id","block_id");--> statement-breakpoint
CREATE UNIQUE INDEX "maintenance_quotes_org_number_version_uidx" ON "maintenance_quotes" USING btree ("organization_id","quote_number","version_number");--> statement-breakpoint
CREATE INDEX "maintenance_request_messages_request_idx" ON "maintenance_request_messages" USING btree ("maintenance_request_id","created_at");--> statement-breakpoint
CREATE INDEX "maintenance_request_messages_org_idx" ON "maintenance_request_messages" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "notifications_user_id_idx" ON "notifications" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "notifications_user_read_idx" ON "notifications" USING btree ("user_id","is_read");--> statement-breakpoint
CREATE INDEX "notifications_organization_id_idx" ON "notifications" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "organization_room_categories_org_name_uq" ON "organization_room_categories" USING btree ("organization_id","name_normalized");--> statement-breakpoint
CREATE INDEX "organization_room_categories_org_idx" ON "organization_room_categories" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "platform_inspection_templates_name_scope_uidx" ON "platform_inspection_templates" USING btree ("name","scope");--> statement-breakpoint
CREATE INDEX "idx_property_deposits_org_property" ON "property_deposits" USING btree ("organization_id","property_id");--> statement-breakpoint
CREATE INDEX "idx_property_deposits_assignment" ON "property_deposits" USING btree ("tenant_assignment_id");--> statement-breakpoint
CREATE INDEX "idx_property_expenses_org_property" ON "property_expenses" USING btree ("organization_id","property_id");--> statement-breakpoint
CREATE INDEX "property_rooms_property_sort_idx" ON "property_rooms" USING btree ("property_id","sort_order");--> statement-breakpoint
CREATE INDEX "property_rooms_org_idx" ON "property_rooms" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "property_rooms_category_idx" ON "property_rooms" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "reapit_connections_customer_id_idx" ON "reapit_connections" USING btree ("reapit_customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reapit_entity_mappings_reapit_uidx" ON "reapit_entity_mappings" USING btree ("organization_id","entity_type","reapit_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reapit_entity_mappings_local_uidx" ON "reapit_entity_mappings" USING btree ("organization_id","inspect360_table","inspect360_id","entity_type");--> statement-breakpoint
CREATE INDEX "reapit_entity_mappings_org_idx" ON "reapit_entity_mappings" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "reapit_jobs_status_run_after_idx" ON "reapit_jobs" USING btree ("status","run_after");--> statement-breakpoint
CREATE INDEX "reapit_sync_runs_org_idx" ON "reapit_sync_runs" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "reapit_webhook_events_org_idx" ON "reapit_webhook_events" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "reapit_webhook_events_status_idx" ON "reapit_webhook_events" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_rent_periods_org_property" ON "rent_periods" USING btree ("organization_id","property_id");--> statement-breakpoint
CREATE INDEX "idx_rent_periods_assignment" ON "rent_periods" USING btree ("tenant_assignment_id");--> statement-breakpoint
CREATE INDEX "idx_rent_periods_due" ON "rent_periods" USING btree ("due_date","status");--> statement-breakpoint
CREATE UNIQUE INDEX "rent_periods_assignment_start_uidx" ON "rent_periods" USING btree ("tenant_assignment_id","period_start");--> statement-breakpoint
CREATE UNIQUE INDEX "rent_reminder_log_claim_uidx" ON "rent_reminder_log" USING btree ("rent_period_id","reminder_type","scheduled_for_date","trigger");--> statement-breakpoint
CREATE INDEX "idx_rent_reminder_log_org" ON "rent_reminder_log" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "IDX_session_expire" ON "sessions" USING btree ("expire");--> statement-breakpoint
CREATE UNIQUE INDEX "sms_delivery_log_claim_uidx" ON "sms_delivery_log" USING btree ("organization_id","event_type","event_key");--> statement-breakpoint
CREATE INDEX "idx_sms_delivery_log_org" ON "sms_delivery_log" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_subscriptions_org" ON "subscriptions" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_subscriptions_period_end" ON "subscriptions" USING btree ("current_period_end");--> statement-breakpoint
CREATE INDEX "team_categories_team_id_idx" ON "team_categories" USING btree ("team_id");--> statement-breakpoint
CREATE INDEX "team_member_availability_member_idx" ON "team_member_availability" USING btree ("team_member_id");--> statement-breakpoint
CREATE INDEX "team_member_availability_org_idx" ON "team_member_availability" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "team_member_availability_member_weekday_uidx" ON "team_member_availability" USING btree ("team_member_id","weekday");--> statement-breakpoint
CREATE INDEX "team_member_unavailability_member_idx" ON "team_member_unavailability" USING btree ("team_member_id");--> statement-breakpoint
CREATE INDEX "team_member_unavailability_org_idx" ON "team_member_unavailability" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "team_members_team_id_idx" ON "team_members" USING btree ("team_id");--> statement-breakpoint
CREATE INDEX "team_members_user_id_idx" ON "team_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "team_members_contact_id_idx" ON "team_members" USING btree ("contact_id");--> statement-breakpoint
CREATE INDEX "teams_organization_id_idx" ON "teams" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "template_inventory_links_template_id_idx" ON "template_inventory_links" USING btree ("template_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_maintenance_confirmations_chat_uidx" ON "tenant_maintenance_confirmations" USING btree ("chat_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_maintenance_confirmations_submit_uidx" ON "tenant_maintenance_confirmations" USING btree ("organization_id","submit_id");--> statement-breakpoint
CREATE INDEX "idx_topup_orders_org" ON "topup_orders" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "work_order_accept_tokens_wo_idx" ON "work_order_accept_tokens" USING btree ("work_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "work_order_accept_tokens_hash_uidx" ON "work_order_accept_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "work_order_assignment_attempts_wo_idx" ON "work_order_assignment_attempts" USING btree ("work_order_id");--> statement-breakpoint
CREATE INDEX "work_order_assignment_attempts_member_idx" ON "work_order_assignment_attempts" USING btree ("team_member_id");--> statement-breakpoint
CREATE INDEX "work_order_certificates_work_order_id_idx" ON "work_order_certificates" USING btree ("work_order_id");--> statement-breakpoint
CREATE INDEX "work_order_certificates_organization_id_idx" ON "work_order_certificates" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "wo_completion_checklist_responses_wo_id_idx" ON "work_order_completion_checklist_responses" USING btree ("work_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wo_completion_checklist_responses_wo_item_uidx" ON "work_order_completion_checklist_responses" USING btree ("work_order_id","item_id");--> statement-breakpoint
CREATE INDEX "work_order_events_wo_idx" ON "work_order_events" USING btree ("work_order_id");--> statement-breakpoint
CREATE INDEX "hmo_assessments_property_idx" ON "hmo_assessments" USING btree ("organization_id","property_id");--> statement-breakpoint
CREATE INDEX "hmo_audit_org_entity_idx" ON "hmo_audit_events" USING btree ("organization_id","entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "hmo_cases_org_status_idx" ON "hmo_cases" USING btree ("organization_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "hmo_cases_org_ref_uidx" ON "hmo_cases" USING btree ("organization_id","case_reference");--> statement-breakpoint
CREATE INDEX "hmo_findings_assessment_idx" ON "hmo_findings" USING btree ("assessment_id");--> statement-breakpoint
CREATE INDEX "hmo_findings_fingerprint_idx" ON "hmo_findings" USING btree ("organization_id","fingerprint");--> statement-breakpoint
CREATE INDEX "hmo_jobs_org_idx" ON "hmo_jobs" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hmo_jobs_idempotency_uidx" ON "hmo_jobs" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "hmo_licence_versions_licence_idx" ON "hmo_licence_versions" USING btree ("licence_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hmo_licence_versions_licence_hash_uidx" ON "hmo_licence_versions" USING btree ("licence_id","content_hash");--> statement-breakpoint
CREATE INDEX "hmo_licence_versions_org_hash_idx" ON "hmo_licence_versions" USING btree ("organization_id","content_hash");--> statement-breakpoint
CREATE INDEX "hmo_licences_org_property_idx" ON "hmo_licences" USING btree ("organization_id","property_id");--> statement-breakpoint
CREATE INDEX "hmo_licences_expiry_idx" ON "hmo_licences" USING btree ("expiry_date");--> statement-breakpoint
CREATE INDEX "hmo_occupancy_snapshots_property_idx" ON "hmo_occupancy_snapshots" USING btree ("organization_id","property_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hmo_property_profiles_org_property_uidx" ON "hmo_property_profiles" USING btree ("organization_id","property_id");--> statement-breakpoint
CREATE INDEX "hmo_property_profiles_org_idx" ON "hmo_property_profiles" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "hmo_room_profiles_property_idx" ON "hmo_room_profiles" USING btree ("organization_id","property_id");--> statement-breakpoint
CREATE INDEX "hmo_rule_versions_code_status_idx" ON "hmo_rule_versions" USING btree ("rule_code","status");--> statement-breakpoint
CREATE UNIQUE INDEX "hmo_tasks_idempotency_uidx" ON "hmo_tasks" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "hmo_tasks_case_idx" ON "hmo_tasks" USING btree ("case_id");--> statement-breakpoint
CREATE UNIQUE INDEX "feature_admin_members_email_uidx" ON "feature_admin_members" USING btree ("email");--> statement-breakpoint
CREATE INDEX "feature_admin_members_user_idx" ON "feature_admin_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "feature_admin_members_status_idx" ON "feature_admin_members" USING btree ("membership_status");--> statement-breakpoint
CREATE INDEX "feedback_attachments_request_idx" ON "feedback_attachments" USING btree ("feedback_request_id");--> statement-breakpoint
CREATE INDEX "feedback_attachments_message_idx" ON "feedback_attachments" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "feedback_audit_request_idx" ON "feedback_audit_events" USING btree ("feedback_request_id");--> statement-breakpoint
CREATE INDEX "feedback_audit_created_idx" ON "feedback_audit_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "feedback_messages_request_idx" ON "feedback_messages" USING btree ("feedback_request_id");--> statement-breakpoint
CREATE INDEX "feedback_messages_created_idx" ON "feedback_messages" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "feedback_requests_reference_uidx" ON "feedback_requests" USING btree ("reference");--> statement-breakpoint
CREATE INDEX "feedback_requests_reporter_idx" ON "feedback_requests" USING btree ("reporter_user_id");--> statement-breakpoint
CREATE INDEX "feedback_requests_org_idx" ON "feedback_requests" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "feedback_requests_status_idx" ON "feedback_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "feedback_requests_type_idx" ON "feedback_requests" USING btree ("type");--> statement-breakpoint
CREATE INDEX "feedback_requests_created_idx" ON "feedback_requests" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "feedback_requests_assigned_idx" ON "feedback_requests" USING btree ("assigned_to_user_id");--> statement-breakpoint
CREATE INDEX "communication_actions_case_idx" ON "communication_actions" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX "communication_actions_org_idx" ON "communication_actions" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "communication_approvals_case_idx" ON "communication_approvals" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX "communication_approvals_org_idx" ON "communication_approvals" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "communication_audit_case_idx" ON "communication_audit_events" USING btree ("case_id","created_at");--> statement-breakpoint
CREATE INDEX "communication_audit_org_idx" ON "communication_audit_events" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "communication_case_links_uidx" ON "communication_case_links" USING btree ("case_id","entity_type","entity_id","relationship");--> statement-breakpoint
CREATE INDEX "communication_case_links_entity_idx" ON "communication_case_links" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "communication_case_links_org_idx" ON "communication_case_links" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "communication_cases_org_reference_uidx" ON "communication_cases" USING btree ("organization_id","reference");--> statement-breakpoint
CREATE INDEX "communication_cases_org_status_idx" ON "communication_cases" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "communication_cases_org_owner_idx" ON "communication_cases" USING btree ("organization_id","owner_user_id");--> statement-breakpoint
CREATE INDEX "communication_cases_org_team_idx" ON "communication_cases" USING btree ("organization_id","owner_team_id");--> statement-breakpoint
CREATE INDEX "communication_cases_org_property_idx" ON "communication_cases" USING btree ("organization_id","property_id");--> statement-breakpoint
CREATE INDEX "communication_cases_org_tenant_idx" ON "communication_cases" USING btree ("organization_id","tenant_id");--> statement-breakpoint
CREATE INDEX "communication_cases_org_updated_idx" ON "communication_cases" USING btree ("organization_id","updated_at");--> statement-breakpoint
CREATE INDEX "communication_cases_org_priority_idx" ON "communication_cases" USING btree ("organization_id","priority");--> statement-breakpoint
CREATE UNIQUE INDEX "communication_categories_org_key_uidx" ON "communication_categories" USING btree ("organization_id","key");--> statement-breakpoint
CREATE INDEX "communication_categories_org_idx" ON "communication_categories" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "communication_channel_events_uidx" ON "communication_channel_events" USING btree ("provider","external_event_id");--> statement-breakpoint
CREATE INDEX "communication_channel_events_status_idx" ON "communication_channel_events" USING btree ("processing_status");--> statement-breakpoint
CREATE UNIQUE INDEX "communication_document_sequences_uidx" ON "communication_document_sequences" USING btree ("organization_id","year");--> statement-breakpoint
CREATE INDEX "communication_messages_case_idx" ON "communication_messages" USING btree ("case_id","created_at");--> statement-breakpoint
CREATE INDEX "communication_messages_org_idx" ON "communication_messages" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "communication_sla_case_idx" ON "communication_sla_events" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX "communication_sla_org_idx" ON "communication_sla_events" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "arrears_case_events_case_idx" ON "arrears_case_events" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX "arrears_case_events_org_idx" ON "arrears_case_events" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "arrears_cases_org_status_idx" ON "arrears_cases" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "arrears_cases_account_idx" ON "arrears_cases" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "bank_transactions_org_match_idx" ON "bank_transactions" USING btree ("organization_id","match_state");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_transactions_source_uidx" ON "bank_transactions" USING btree ("organization_id","source_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_transactions_fp_uidx" ON "bank_transactions" USING btree ("organization_id","fingerprint");--> statement-breakpoint
CREATE INDEX "financial_audit_events_org_idx" ON "financial_audit_events" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "financial_audit_events_entity_idx" ON "financial_audit_events" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "payment_plans_account_idx" ON "payment_plans" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "payment_plans_org_idx" ON "payment_plans" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "plan_instalments_plan_idx" ON "plan_instalments" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "reconciliation_links_run_idx" ON "reconciliation_links" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "reconciliation_links_org_idx" ON "reconciliation_links" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "reconciliation_runs_org_idx" ON "reconciliation_runs" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "rent_accounts_tenancy_uidx" ON "rent_accounts" USING btree ("tenancy_id");--> statement-breakpoint
CREATE INDEX "rent_accounts_org_idx" ON "rent_accounts" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "rent_accounts_org_property_idx" ON "rent_accounts" USING btree ("organization_id","property_id");--> statement-breakpoint
CREATE INDEX "rent_accounts_org_status_idx" ON "rent_accounts" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "rent_adjustments_account_idx" ON "rent_adjustments" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "rent_adjustments_org_status_idx" ON "rent_adjustments" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "rent_allocations_receipt_idx" ON "rent_allocations" USING btree ("receipt_id");--> statement-breakpoint
CREATE INDEX "rent_allocations_charge_idx" ON "rent_allocations" USING btree ("charge_id");--> statement-breakpoint
CREATE INDEX "rent_allocations_org_idx" ON "rent_allocations" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "rent_charges_account_due_idx" ON "rent_charges" USING btree ("account_id","due_date");--> statement-breakpoint
CREATE INDEX "rent_charges_org_status_idx" ON "rent_charges" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "rent_charges_org_due_idx" ON "rent_charges" USING btree ("organization_id","due_date");--> statement-breakpoint
CREATE UNIQUE INDEX "rent_charges_period_uidx" ON "rent_charges" USING btree ("account_id","schedule_version_id","period_start","type");--> statement-breakpoint
CREATE UNIQUE INDEX "rent_charges_idem_uidx" ON "rent_charges" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "rent_notification_events_dedupe_uidx" ON "rent_notification_events" USING btree ("organization_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "rent_notification_events_org_idx" ON "rent_notification_events" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "rent_receipts_org_status_idx" ON "rent_receipts" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "rent_receipts_account_idx" ON "rent_receipts" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "rent_receipts_idem_uidx" ON "rent_receipts" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "rent_receipts_external_uidx" ON "rent_receipts" USING btree ("organization_id","external_id");--> statement-breakpoint
CREATE INDEX "rent_reviews_org_status_idx" ON "rent_reviews" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "rent_reviews_account_idx" ON "rent_reviews" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "rent_schedule_versions_account_idx" ON "rent_schedule_versions" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "rent_schedule_versions_org_idx" ON "rent_schedule_versions" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "rent_schedule_versions_idem_uidx" ON "rent_schedule_versions" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "statement_snapshots_account_idx" ON "statement_snapshots" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "statement_snapshots_org_idx" ON "statement_snapshots" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "messaging_attachments_message_idx" ON "messaging_attachments" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "messaging_conversations_org_last_idx" ON "messaging_conversations" USING btree ("organization_id","last_message_at");--> statement-breakpoint
CREATE UNIQUE INDEX "messaging_conversations_direct_key_uidx" ON "messaging_conversations" USING btree ("organization_id","direct_key");--> statement-breakpoint
CREATE UNIQUE INDEX "messaging_conversations_mr_uidx" ON "messaging_conversations" USING btree ("maintenance_request_id");--> statement-breakpoint
CREATE INDEX "messaging_conversations_org_type_last_idx" ON "messaging_conversations" USING btree ("organization_id","type","last_message_at");--> statement-breakpoint
CREATE INDEX "messaging_messages_conv_created_idx" ON "messaging_messages" USING btree ("conversation_id","created_at");--> statement-breakpoint
CREATE INDEX "messaging_messages_org_idx" ON "messaging_messages" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "messaging_messages_client_id_uidx" ON "messaging_messages" USING btree ("sender_id","client_message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "messaging_participants_conv_user_uidx" ON "messaging_participants" USING btree ("conversation_id","user_id");--> statement-breakpoint
CREATE INDEX "messaging_participants_user_idx" ON "messaging_participants" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "messaging_reactions_uidx" ON "messaging_reactions" USING btree ("message_id","user_id","emoji");--> statement-breakpoint
CREATE INDEX "messaging_reactions_message_idx" ON "messaging_reactions" USING btree ("message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "messaging_receipts_uidx" ON "messaging_receipts" USING btree ("message_id","user_id");--> statement-breakpoint
CREATE INDEX "messaging_receipts_user_idx" ON "messaging_receipts" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "whatsapp_connections_org_phone_uidx" ON "whatsapp_connections" USING btree ("organization_id","phone_number_id");--> statement-breakpoint
CREATE UNIQUE INDEX "whatsapp_connections_phone_uidx" ON "whatsapp_connections" USING btree ("phone_number_id");--> statement-breakpoint
CREATE UNIQUE INDEX "whatsapp_message_statuses_wamid_status_uidx" ON "whatsapp_message_statuses" USING btree ("wamid","status");--> statement-breakpoint
CREATE INDEX "whatsapp_message_statuses_org_idx" ON "whatsapp_message_statuses" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "whatsapp_messages_wamid_uidx" ON "whatsapp_messages" USING btree ("wamid");--> statement-breakpoint
CREATE INDEX "whatsapp_messages_org_idx" ON "whatsapp_messages" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "whatsapp_messages_connection_idx" ON "whatsapp_messages" USING btree ("connection_id");--> statement-breakpoint
CREATE INDEX "idx_billing_analytics_name" ON "billing_analytics_events" USING btree ("event_name","created_at");--> statement-breakpoint
CREATE INDEX "idx_billing_audit_org" ON "billing_audit_log" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_billing_audit_action" ON "billing_audit_log" USING btree ("action");--> statement-breakpoint
CREATE UNIQUE INDEX "uidx_billing_plan_prices_ver_plan_cycle" ON "billing_plan_prices" USING btree ("version_id","plan_code","cycle");--> statement-breakpoint
CREATE INDEX "idx_billing_plan_prices_version" ON "billing_plan_prices" USING btree ("version_id");--> statement-breakpoint
CREATE INDEX "idx_billing_plans_tab" ON "billing_plans" USING btree ("tab");--> statement-breakpoint
CREATE INDEX "idx_billing_price_version_items_ver" ON "billing_price_version_items" USING btree ("version_id");--> statement-breakpoint
CREATE INDEX "idx_billing_price_versions_status" ON "billing_price_versions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_billing_subscriptions_status" ON "billing_subscriptions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_billing_subscriptions_stripe" ON "billing_subscriptions" USING btree ("stripe_subscription_id");--> statement-breakpoint
CREATE INDEX "idx_billing_webhook_events_type" ON "billing_webhook_events" USING btree ("event_type");--> statement-breakpoint
CREATE INDEX "idx_channel_deals_customer" ON "channel_deals" USING btree ("customer_organization_id");--> statement-breakpoint
CREATE INDEX "idx_channel_deals_partner" ON "channel_deals" USING btree ("channel_partner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_commission_source_key" ON "commission_ledger" USING btree ("source_economic_event_key");--> statement-breakpoint
CREATE INDEX "idx_commission_partner_period" ON "commission_ledger" USING btree ("partner_id","earning_period_ym");--> statement-breakpoint
CREATE INDEX "idx_commission_customer" ON "commission_ledger" USING btree ("customer_organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_partner_admin_grant" ON "partner_admin_grants" USING btree ("admin_user_id","grant_key");--> statement-breakpoint
CREATE INDEX "idx_partner_applications_status" ON "partner_applications" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_partner_applications_org" ON "partner_applications" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_partner_applications_org_pending" ON "partner_applications" USING btree ("organization_id") WHERE "partner_applications"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "idx_partner_audit_partner" ON "partner_audit_events" USING btree ("partner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_partner_users" ON "partner_users" USING btree ("partner_id","user_id");--> statement-breakpoint
CREATE INDEX "idx_partners_status" ON "partners" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_partners_sponsor" ON "partners" USING btree ("sponsor_partner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_payout_alloc_ledger" ON "payout_allocations" USING btree ("ledger_entry_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_payout_item_bank_ref" ON "payout_items" USING btree ("bank_transaction_ref");--> statement-breakpoint
CREATE INDEX "idx_payout_items_batch" ON "payout_items" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "idx_referral_attr_partner" ON "referral_attributions" USING btree ("partner_id");--> statement-breakpoint
CREATE INDEX "idx_referral_clicks_partner" ON "referral_clicks" USING btree ("partner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ivy_proposals_idempotency" ON "ivy_action_proposals" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "idx_ivy_proposals_org_status" ON "ivy_action_proposals" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "idx_ivy_audit_org" ON "ivy_audit_events" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_ivy_audit_entity" ON "ivy_audit_events" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "idx_ivy_briefings_org" ON "ivy_briefings" USING btree ("organization_id","generated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ivy_budget_proposal" ON "ivy_budget_reservations" USING btree ("organization_id","proposal_id");--> statement-breakpoint
CREATE INDEX "idx_ivy_budget_scope" ON "ivy_budget_reservations" USING btree ("organization_id","budget_scope","status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ivy_case_affected_assignment" ON "ivy_case_affected_assignments" USING btree ("case_id","tenant_assignment_id");--> statement-breakpoint
CREATE INDEX "idx_ivy_case_affected_tenant" ON "ivy_case_affected_assignments" USING btree ("organization_id","tenant_assignment_id");--> statement-breakpoint
CREATE INDEX "idx_ivy_compliance_evidence_obligation" ON "ivy_compliance_evidence" USING btree ("obligation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ivy_compliance_evidence_ref" ON "ivy_compliance_evidence" USING btree ("organization_id","evidence_ref");--> statement-breakpoint
CREATE INDEX "idx_ivy_compliance_obligation_due" ON "ivy_compliance_obligations" USING btree ("organization_id","state","due_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ivy_compliance_obligation_scope" ON "ivy_compliance_obligations" USING btree ("organization_id",COALESCE("property_id", ''),COALESCE("block_id", ''),"obligation_type");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ivy_compliance_rule_version" ON "ivy_compliance_rules" USING btree (COALESCE("organization_id", ''),"jurisdiction","obligation_type","version");--> statement-breakpoint
CREATE INDEX "idx_ivy_compliance_rule_effective" ON "ivy_compliance_rules" USING btree ("organization_id","obligation_type","effective_from");--> statement-breakpoint
CREATE INDEX "idx_ivy_conversations_user" ON "ivy_conversations" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "idx_ivy_decisions_org_status" ON "ivy_decisions" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "idx_ivy_decisions_due" ON "ivy_decisions" USING btree ("due_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ivy_email_settings_user" ON "ivy_email_settings" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "idx_ivy_email_settings_org" ON "ivy_email_settings" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ivy_emergency_escalation_key" ON "ivy_emergency_escalations" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "idx_ivy_emergency_due" ON "ivy_emergency_escalations" USING btree ("status","acknowledgement_due_at");--> statement-breakpoint
CREATE INDEX "idx_ivy_emergency_case" ON "ivy_emergency_escalations" USING btree ("case_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ivy_events_idempotency" ON "ivy_events" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "idx_ivy_events_org" ON "ivy_events" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_ivy_events_case" ON "ivy_events" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX "idx_ivy_events_outbox" ON "ivy_events" USING btree ("outbox_status","outbox_next_attempt_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ivy_executions_idempotency" ON "ivy_executions" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "idx_ivy_executions_proposal" ON "ivy_executions" USING btree ("proposal_id");--> statement-breakpoint
CREATE INDEX "idx_ivy_jobs_org_status" ON "ivy_jobs" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "idx_ivy_jobs_next_run" ON "ivy_jobs" USING btree ("next_run_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ivy_jobs_active_case_type" ON "ivy_jobs" USING btree ("organization_id","case_id","job_type") WHERE "ivy_jobs"."case_id" IS NOT NULL AND "ivy_jobs"."status" NOT IN ('completed', 'cancelled', 'dead_letter');--> statement-breakpoint
CREATE INDEX "idx_ivy_messages_conversation" ON "ivy_messages" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "idx_ivy_metrics_org_period" ON "ivy_metric_snapshots" USING btree ("organization_id","period_start","metric_key");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ivy_monitor_alerts_key" ON "ivy_monitor_alerts" USING btree ("organization_id","record_type","record_id","alert_kind","window_key");--> statement-breakpoint
CREATE INDEX "idx_ivy_monitor_alerts_org_status" ON "ivy_monitor_alerts" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "idx_ivy_monitor_alerts_org_severity" ON "ivy_monitor_alerts" USING btree ("organization_id","severity");--> statement-breakpoint
CREATE INDEX "idx_ivy_monitor_alerts_due" ON "ivy_monitor_alerts" USING btree ("due_at");--> statement-breakpoint
CREATE INDEX "idx_ivy_monitor_runs_org" ON "ivy_monitor_runs" USING btree ("organization_id","started_at");--> statement-breakpoint
CREATE INDEX "idx_ivy_policies_org" ON "ivy_policies" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_ivy_policies_org_version" ON "ivy_policies" USING btree ("organization_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ivy_policy_scope_version" ON "ivy_policies" USING btree ("organization_id",COALESCE("portfolio_id", ''),COALESCE("workflow_type", ''),"version");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ivy_provider_effect_key" ON "ivy_provider_effects" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "idx_ivy_provider_effect_case" ON "ivy_provider_effects" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX "idx_ivy_provider_effect_status" ON "ivy_provider_effects" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "idx_ivy_rent_suppression_period" ON "ivy_rent_reminder_suppressions" USING btree ("organization_id","rent_period_id","active_until");--> statement-breakpoint
CREATE INDEX "idx_ivy_stages_case" ON "ivy_stage_instances" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX "idx_ivy_stages_org" ON "ivy_stage_instances" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ivy_workflow_type_version" ON "ivy_workflow_definitions" USING btree ("workflow_type","version","organization_id");--> statement-breakpoint
CREATE INDEX "idx_operational_cases_org" ON "operational_cases" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_operational_cases_org_state" ON "operational_cases" USING btree ("organization_id","state");--> statement-breakpoint
CREATE INDEX "idx_operational_cases_property" ON "operational_cases" USING btree ("property_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_operational_case_maintenance" ON "operational_cases" USING btree ("organization_id","linked_maintenance_id") WHERE "operational_cases"."linked_maintenance_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_operational_case_compliance" ON "operational_cases" USING btree ("organization_id","linked_compliance_id") WHERE "operational_cases"."linked_compliance_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_block_locations_block" ON "block_locations" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "idx_block_locations_org" ON "block_locations" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_block_locations_parent" ON "block_locations" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "idx_bm_stakeholder_block" ON "block_stakeholder_roles" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "idx_bm_stakeholder_org" ON "block_stakeholder_roles" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_bm_audit_org" ON "bm_audit_events" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_bm_audit_block" ON "bm_audit_events" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "idx_bm_audit_entity" ON "bm_audit_events" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "idx_bm_co_sec_block" ON "bm_company_secretarial_items" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "idx_bm_evidence_packs_org" ON "bm_evidence_packs" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_bm_evidence_packs_block" ON "bm_evidence_packs" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "idx_bm_kyc_block" ON "bm_ownership_kyc_reviews" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "idx_bm_project_variations_project" ON "bm_project_variations" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_bm_projects_block" ON "bm_projects" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "idx_bm_restricted_attachments_entity" ON "bm_restricted_attachments" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "idx_bm_sales_packs_block" ON "bm_sales_packs" USING btree ("block_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_building_doc_version" ON "building_document_versions" USING btree ("document_id","version_number");--> statement-breakpoint
CREATE INDEX "idx_building_doc_versions_doc" ON "building_document_versions" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "idx_building_documents_block" ON "building_documents" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "idx_client_packs_org" ON "client_packs" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "idx_insurance_policies_block" ON "insurance_policies" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "idx_lease_registers_block" ON "lease_registers" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "idx_legal_cases_block" ON "legal_cases" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "idx_mobilisation_items_plan" ON "mobilisation_items" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "idx_mobilisation_plans_block" ON "mobilisation_plans" USING btree ("block_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ppm_occurrence" ON "ppm_occurrences" USING btree ("plan_id","scheduled_window_start");--> statement-breakpoint
CREATE INDEX "idx_ppm_occurrences_plan" ON "ppm_occurrences" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "idx_ppm_plans_block" ON "ppm_plans" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "idx_risk_register_block" ON "risk_register_items" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "idx_sc_apportionment_block" ON "sc_apportionment_previews" USING btree ("block_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sc_balance_source" ON "sc_balances" USING btree ("organization_id","source_id","source_version");--> statement-breakpoint
CREATE INDEX "idx_sc_balances_block" ON "sc_balances" USING btree ("block_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sc_budget_source" ON "sc_budget_lines" USING btree ("organization_id","source_id","source_version");--> statement-breakpoint
CREATE INDEX "idx_sc_budget_block" ON "sc_budget_lines" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "idx_sc_demand_preview_block" ON "sc_demand_previews" USING btree ("block_id");--> statement-breakpoint
CREATE INDEX "idx_sc_reserve_drawdowns_reserve" ON "sc_reserve_drawdown_approvals" USING btree ("reserve_id");--> statement-breakpoint
CREATE INDEX "idx_sc_reserves_block" ON "sc_reserves" USING btree ("block_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sc_year_end_period" ON "sc_year_end_statements" USING btree ("organization_id","block_id","period_label");--> statement-breakpoint
CREATE INDEX "idx_sc_year_end_block" ON "sc_year_end_statements" USING btree ("block_id");