-- External Inventory: stock control for block-management stores.
-- Additive only. The module stays off until bm_inventory_enabled is turned on for an organisation.
-- To switch it off again, set the flag to false: history is kept. See docs/EXTERNAL_INVENTORY.md.

ALTER TABLE organizations ADD COLUMN IF NOT EXISTS bm_inventory_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "ppm_plan_materials" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"plan_id" varchar NOT NULL,
	"item_id" varchar NOT NULL,
	"qty" numeric(14,3) NOT NULL,
	"location_id" varchar,
	"note" text,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	CONSTRAINT "ck_ppm_plan_materials" CHECK ("ppm_plan_materials"."qty" > 0)
);

CREATE TABLE IF NOT EXISTS "stock_adjustments" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"balance_id" varchar NOT NULL,
	"bucket" varchar(16) NOT NULL,
	"delta" numeric(14,3) NOT NULL,
	"reason" varchar(24) NOT NULL,
	"note" text,
	"evidence_urls" text[],
	"unit_cost" numeric(14,4),
	"reversal_of" varchar,
	"status" varchar(16) DEFAULT 'pending' NOT NULL,
	"requested_by" varchar,
	"decided_by" varchar,
	"decided_at" timestamp,
	"decision_note" text,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS "stock_balances" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"pool_id" varchar NOT NULL,
	"item_id" varchar NOT NULL,
	"location_id" varchar NOT NULL,
	"lot_id" varchar,
	"usable" numeric(14,3) DEFAULT 0 NOT NULL,
	"quarantined" numeric(14,3) DEFAULT 0 NOT NULL,
	"reserved" numeric(14,3) DEFAULT 0 NOT NULL,
	"valued_qty" numeric(14,3) DEFAULT 0 NOT NULL,
	"unit_cost" numeric(14,4) DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"physical_version" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	CONSTRAINT "ck_stock_balances" CHECK ("stock_balances"."usable" >= 0 and "stock_balances"."quarantined" >= 0 and "stock_balances"."reserved" >= 0 and "stock_balances"."usable" >= "stock_balances"."reserved" and "stock_balances"."valued_qty" >= 0 and "stock_balances"."valued_qty" <= "stock_balances"."usable" + "stock_balances"."quarantined")
);

CREATE TABLE IF NOT EXISTS "stock_count_lines" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"count_id" varchar NOT NULL,
	"balance_id" varchar NOT NULL,
	"expected_usable" numeric(14,3) NOT NULL,
	"expected_quarantined" numeric(14,3) NOT NULL,
	"physical_version" integer NOT NULL,
	"counted_usable" numeric(14,3),
	"counted_quarantined" numeric(14,3),
	"reason" text,
	"evidence_urls" text[]
);

CREATE TABLE IF NOT EXISTS "stock_counts" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"pool_id" varchar NOT NULL,
	"location_id" varchar NOT NULL,
	"status" varchar(16) DEFAULT 'counting' NOT NULL,
	"scheduled_for" timestamp,
	"started_at" timestamp,
	"counted_by" varchar,
	"submitted_at" timestamp,
	"reviewed_by" varchar,
	"posted_at" timestamp,
	"note" text,
	"created_by" varchar,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp DEFAULT timezone('utc', now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS "stock_drafts" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"operation_id" varchar(80) NOT NULL,
	"command" varchar(40) NOT NULL,
	"payload" jsonb NOT NULL,
	"label" text,
	"problem" text,
	"status" varchar(16) DEFAULT 'review' NOT NULL,
	"captured_at" timestamp,
	"created_by" varchar NOT NULL,
	"resolved_by" varchar,
	"resolved_at" timestamp,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS "stock_exceptions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"dedupe_key" varchar(160) NOT NULL,
	"kind" varchar(24) NOT NULL,
	"severity" varchar(16) DEFAULT 'medium' NOT NULL,
	"status" varchar(16) DEFAULT 'open' NOT NULL,
	"pool_id" varchar,
	"item_id" varchar,
	"location_id" varchar,
	"block_id" varchar,
	"work_order_id" varchar,
	"maintenance_request_id" varchar,
	"record_id" varchar,
	"assignee_user_id" varchar,
	"title" varchar(300) NOT NULL,
	"detail" text,
	"facts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"due_at" timestamp,
	"acknowledged_by" varchar,
	"snoozed_until" timestamp,
	"opened_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"refreshed_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"resolved_at" timestamp
);

CREATE TABLE IF NOT EXISTS "stock_issues" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"pool_id" varchar NOT NULL,
	"item_id" varchar NOT NULL,
	"balance_id" varchar NOT NULL,
	"requirement_id" varchar,
	"reservation_id" varchar,
	"work_order_id" varchar,
	"maintenance_request_id" varchar,
	"block_id" varchar,
	"asset_id" varchar,
	"qty" numeric(14,3) NOT NULL,
	"consumed" numeric(14,3) DEFAULT 0 NOT NULL,
	"returned" numeric(14,3) DEFAULT 0 NOT NULL,
	"returned_damaged" numeric(14,3) DEFAULT 0 NOT NULL,
	"written_off" numeric(14,3) DEFAULT 0 NOT NULL,
	"valued_left" numeric(14,3) DEFAULT 0 NOT NULL,
	"unit_cost" numeric(14,4) DEFAULT 0 NOT NULL,
	"currency" varchar(3) NOT NULL,
	"compatibility_confirmed" boolean DEFAULT false NOT NULL,
	"issued_to" varchar,
	"exception_by" varchar,
	"exception_note" text,
	"issued_by" varchar,
	"due_back_at" timestamp,
	"issued_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	CONSTRAINT "ck_stock_issues" CHECK ("stock_issues"."qty" > 0 and "stock_issues"."consumed" >= 0 and "stock_issues"."returned" >= 0 and "stock_issues"."written_off" >= 0 and "stock_issues"."returned_damaged" <= "stock_issues"."returned" and "stock_issues"."consumed" + "stock_issues"."returned" + "stock_issues"."written_off" <= "stock_issues"."qty" and "stock_issues"."valued_left" >= 0)
);

CREATE TABLE IF NOT EXISTS "stock_items" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"sku" varchar(64) NOT NULL,
	"name" varchar(200) NOT NULL,
	"category" varchar(80) NOT NULL,
	"stock_type" varchar(16) DEFAULT 'consumable' NOT NULL,
	"base_unit" varchar(24) DEFAULT 'each' NOT NULL,
	"precision" integer DEFAULT 0 NOT NULL,
	"purchase_unit" varchar(24),
	"purchase_qty" numeric(14,3),
	"description" text,
	"photo_url" text,
	"manufacturer" varchar(160),
	"model" varchar(160),
	"part_number" varchar(160),
	"supplier_sku" varchar(160),
	"barcode" varchar(80),
	"scan_code" varchar(40) NOT NULL,
	"supplier_id" varchar,
	"alternate_supplier_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"lead_time_days" integer,
	"estimated_unit_cost" numeric(14,4),
	"compatible_categories" text[] DEFAULT '{}'::text[] NOT NULL,
	"critical" boolean DEFAULT false NOT NULL,
	"safety_check" boolean DEFAULT false NOT NULL,
	"handling_notes" text,
	"traceability" varchar(16) DEFAULT 'none' NOT NULL,
	"expiry_required" boolean DEFAULT false NOT NULL,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" varchar,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	CONSTRAINT "stock_items_scan_code_unique" UNIQUE("scan_code"),
	CONSTRAINT "ck_stock_items_precision" CHECK ("stock_items"."precision" between 0 and 3)
);

CREATE TABLE IF NOT EXISTS "stock_locations" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"pool_id" varchar NOT NULL,
	"block_id" varchar,
	"block_location_id" varchar,
	"parent_id" varchar,
	"code" varchar(64) NOT NULL,
	"name" varchar(160) NOT NULL,
	"type" varchar(16) DEFAULT 'store' NOT NULL,
	"stockable" boolean DEFAULT true NOT NULL,
	"responsible_user_id" varchar,
	"access_notes" text,
	"scan_code" varchar(40) NOT NULL,
	"last_counted_at" timestamp,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"created_by" varchar,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	CONSTRAINT "stock_locations_scan_code_unique" UNIQUE("scan_code")
);

CREATE TABLE IF NOT EXISTS "stock_lots" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"pool_id" varchar NOT NULL,
	"item_id" varchar NOT NULL,
	"code" varchar(80) NOT NULL,
	"expires_at" timestamp,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS "stock_movements" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" integer GENERATED ALWAYS AS IDENTITY (sequence name "stock_movements_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"organization_id" varchar NOT NULL,
	"operation_id" varchar(80) NOT NULL,
	"type" varchar(24) NOT NULL,
	"pool_id" varchar NOT NULL,
	"item_id" varchar NOT NULL,
	"balance_id" varchar NOT NULL,
	"location_id" varchar NOT NULL,
	"lot_id" varchar,
	"usable" numeric(14,3) DEFAULT 0 NOT NULL,
	"quarantined" numeric(14,3) DEFAULT 0 NOT NULL,
	"reserved" numeric(14,3) DEFAULT 0 NOT NULL,
	"custody" numeric(14,3) DEFAULT 0 NOT NULL,
	"transit" numeric(14,3) DEFAULT 0 NOT NULL,
	"valued_qty" numeric(14,3) DEFAULT 0 NOT NULL,
	"unit_cost" numeric(14,4),
	"work_order_id" varchar,
	"maintenance_request_id" varchar,
	"requirement_id" varchar,
	"reservation_id" varchar,
	"issue_id" varchar,
	"transfer_id" varchar,
	"order_line_id" varchar,
	"count_id" varchar,
	"adjustment_id" varchar,
	"reversal_of" varchar,
	"block_id" varchar,
	"asset_id" varchar,
	"supplier_id" varchar,
	"cost_centre" varchar(80),
	"reference" varchar(160),
	"reason" varchar(40),
	"note" text,
	"evidence_urls" text[],
	"actor_user_id" varchar,
	"effective_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"recorded_at" timestamp DEFAULT timezone('utc', now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS "stock_notifications" (
	"organization_id" varchar NOT NULL,
	"event_key" varchar(160) NOT NULL,
	"user_id" varchar NOT NULL,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	CONSTRAINT "stock_notifications_event_key_user_id_pk" PRIMARY KEY("event_key","user_id")
);

CREATE TABLE IF NOT EXISTS "stock_operations" (
	"organization_id" varchar NOT NULL,
	"operation_id" varchar(80) NOT NULL,
	"command" varchar(40) NOT NULL,
	"payload_hash" varchar(64) NOT NULL,
	"result" jsonb,
	"actor_user_id" varchar,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	CONSTRAINT "stock_operations_organization_id_operation_id_pk" PRIMARY KEY("organization_id","operation_id")
);

CREATE TABLE IF NOT EXISTS "stock_order_lines" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" varchar NOT NULL,
	"organization_id" varchar NOT NULL,
	"item_id" varchar NOT NULL,
	"location_id" varchar NOT NULL,
	"requested" numeric(14,3) NOT NULL,
	"approved" numeric(14,3),
	"ordered" numeric(14,3),
	"received_usable" numeric(14,3) DEFAULT 0 NOT NULL,
	"received_quarantined" numeric(14,3) DEFAULT 0 NOT NULL,
	"refused" numeric(14,3) DEFAULT 0 NOT NULL,
	"cancelled" numeric(14,3) DEFAULT 0 NOT NULL,
	"estimated_unit_cost" numeric(14,4),
	"calculation" jsonb,
	"note" text,
	CONSTRAINT "ck_stock_order_lines" CHECK ("stock_order_lines"."requested" > 0 and "stock_order_lines"."received_usable" >= 0 and "stock_order_lines"."received_quarantined" >= 0 and "stock_order_lines"."cancelled" >= 0 and "stock_order_lines"."refused" >= 0 and ("stock_order_lines"."ordered" is null or "stock_order_lines"."received_usable" + "stock_order_lines"."received_quarantined" + "stock_order_lines"."cancelled" <= "stock_order_lines"."ordered"))
);

CREATE TABLE IF NOT EXISTS "stock_orders" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"number" integer NOT NULL,
	"pool_id" varchar NOT NULL,
	"supplier_id" varchar,
	"status" varchar(16) DEFAULT 'draft' NOT NULL,
	"source" varchar(16) DEFAULT 'person' NOT NULL,
	"exception_id" varchar,
	"ivy_decision_id" varchar,
	"version" integer DEFAULT 1 NOT NULL,
	"approved_version" integer,
	"cost_centre" varchar(80),
	"external_ref" varchar(160),
	"invoice_ref" varchar(160),
	"expected_at" timestamp,
	"explanation" text,
	"notes" text,
	"created_by" varchar,
	"submitted_by" varchar,
	"submitted_at" timestamp,
	"decided_by" varchar,
	"decided_at" timestamp,
	"decision_reason" text,
	"ordered_by" varchar,
	"ordered_at" timestamp,
	"refreshed_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp DEFAULT timezone('utc', now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS "stock_policies" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"pool_id" varchar NOT NULL,
	"item_id" varchar NOT NULL,
	"location_id" varchar NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"reorder_level" numeric(14,3) NOT NULL,
	"target_level" numeric(14,3) NOT NULL,
	"pack_size" numeric(14,3),
	"min_order_qty" numeric(14,3),
	"lead_time_days" integer,
	"supplier_id" varchar,
	"critical" boolean DEFAULT false NOT NULL,
	"owner_user_id" varchar,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" varchar,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	CONSTRAINT "ck_stock_policies_levels" CHECK ("stock_policies"."reorder_level" >= 0 and (not "stock_policies"."enabled" or "stock_policies"."target_level" > "stock_policies"."reorder_level"))
);

CREATE TABLE IF NOT EXISTS "stock_pool_blocks" (
	"pool_id" varchar NOT NULL,
	"block_id" varchar NOT NULL,
	"organization_id" varchar NOT NULL,
	CONSTRAINT "stock_pool_blocks_pool_id_block_id_pk" PRIMARY KEY("pool_id","block_id")
);

CREATE TABLE IF NOT EXISTS "stock_pools" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"name" varchar(160) NOT NULL,
	"client_contact_id" varchar,
	"currency" varchar(3) DEFAULT 'GBP' NOT NULL,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"created_by" varchar,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp DEFAULT timezone('utc', now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS "stock_requirements" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"maintenance_request_id" varchar NOT NULL,
	"work_order_id" varchar,
	"block_id" varchar NOT NULL,
	"pool_id" varchar,
	"item_id" varchar NOT NULL,
	"location_id" varchar,
	"asset_id" varchar,
	"qty" numeric(14,3) NOT NULL,
	"need_by" timestamp,
	"source" varchar(16) DEFAULT 'manual' NOT NULL,
	"ppm_occurrence_id" varchar,
	"status" varchar(16) DEFAULT 'open' NOT NULL,
	"note" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" varchar,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	CONSTRAINT "ck_stock_requirements_qty" CHECK ("stock_requirements"."qty" > 0)
);

CREATE TABLE IF NOT EXISTS "stock_reservations" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"requirement_id" varchar NOT NULL,
	"work_order_id" varchar NOT NULL,
	"balance_id" varchar NOT NULL,
	"qty" numeric(14,3) NOT NULL,
	"issued" numeric(14,3) DEFAULT 0 NOT NULL,
	"released" numeric(14,3) DEFAULT 0 NOT NULL,
	"review_at" timestamp,
	"created_by" varchar,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	CONSTRAINT "ck_stock_reservations" CHECK ("stock_reservations"."qty" > 0 and "stock_reservations"."issued" >= 0 and "stock_reservations"."released" >= 0 and "stock_reservations"."issued" + "stock_reservations"."released" <= "stock_reservations"."qty")
);

CREATE TABLE IF NOT EXISTS "stock_settings" (
	"organization_id" varchar PRIMARY KEY NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_by" varchar,
	"updated_at" timestamp DEFAULT timezone('utc', now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS "stock_transfers" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" varchar NOT NULL,
	"pool_id" varchar NOT NULL,
	"item_id" varchar NOT NULL,
	"from_balance_id" varchar NOT NULL,
	"to_location_id" varchar NOT NULL,
	"qty" numeric(14,3) NOT NULL,
	"received" numeric(14,3) DEFAULT 0 NOT NULL,
	"settled" numeric(14,3) DEFAULT 0 NOT NULL,
	"valued_left" numeric(14,3) DEFAULT 0 NOT NULL,
	"unit_cost" numeric(14,4) DEFAULT 0 NOT NULL,
	"status" varchar(16) DEFAULT 'requested' NOT NULL,
	"expected_at" timestamp,
	"reason" text,
	"discrepancy_note" text,
	"requested_by" varchar,
	"dispatched_by" varchar,
	"dispatched_at" timestamp,
	"received_by" varchar,
	"received_at" timestamp,
	"created_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	"updated_at" timestamp DEFAULT timezone('utc', now()) NOT NULL,
	CONSTRAINT "ck_stock_transfers" CHECK ("stock_transfers"."qty" > 0 and "stock_transfers"."received" >= 0 and "stock_transfers"."settled" >= 0 and "stock_transfers"."received" + "stock_transfers"."settled" <= "stock_transfers"."qty")
);

ALTER TABLE "ppm_plan_materials" ADD CONSTRAINT "ppm_plan_materials_item_id_stock_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "ppm_plan_materials" ADD CONSTRAINT "ppm_plan_materials_location_id_stock_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "stock_locations"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_balance_id_stock_balances_id_fk" FOREIGN KEY ("balance_id") REFERENCES "stock_balances"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_pool_id_stock_pools_id_fk" FOREIGN KEY ("pool_id") REFERENCES "stock_pools"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_item_id_stock_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_location_id_stock_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "stock_locations"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_lot_id_stock_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "stock_lots"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_count_lines" ADD CONSTRAINT "stock_count_lines_count_id_stock_counts_id_fk" FOREIGN KEY ("count_id") REFERENCES "stock_counts"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_count_lines" ADD CONSTRAINT "stock_count_lines_balance_id_stock_balances_id_fk" FOREIGN KEY ("balance_id") REFERENCES "stock_balances"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_pool_id_stock_pools_id_fk" FOREIGN KEY ("pool_id") REFERENCES "stock_pools"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_location_id_stock_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "stock_locations"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_issues" ADD CONSTRAINT "stock_issues_pool_id_stock_pools_id_fk" FOREIGN KEY ("pool_id") REFERENCES "stock_pools"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_issues" ADD CONSTRAINT "stock_issues_item_id_stock_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_issues" ADD CONSTRAINT "stock_issues_balance_id_stock_balances_id_fk" FOREIGN KEY ("balance_id") REFERENCES "stock_balances"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_issues" ADD CONSTRAINT "stock_issues_requirement_id_stock_requirements_id_fk" FOREIGN KEY ("requirement_id") REFERENCES "stock_requirements"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_issues" ADD CONSTRAINT "stock_issues_reservation_id_stock_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "stock_reservations"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_locations" ADD CONSTRAINT "stock_locations_pool_id_stock_pools_id_fk" FOREIGN KEY ("pool_id") REFERENCES "stock_pools"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_locations" ADD CONSTRAINT "stock_locations_parent_id_stock_locations_id_fk" FOREIGN KEY ("parent_id") REFERENCES "stock_locations"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_pool_id_stock_pools_id_fk" FOREIGN KEY ("pool_id") REFERENCES "stock_pools"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_item_id_stock_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_pool_id_stock_pools_id_fk" FOREIGN KEY ("pool_id") REFERENCES "stock_pools"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_item_id_stock_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_balance_id_stock_balances_id_fk" FOREIGN KEY ("balance_id") REFERENCES "stock_balances"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_location_id_stock_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "stock_locations"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_order_lines" ADD CONSTRAINT "stock_order_lines_order_id_stock_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "stock_orders"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_order_lines" ADD CONSTRAINT "stock_order_lines_item_id_stock_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_order_lines" ADD CONSTRAINT "stock_order_lines_location_id_stock_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "stock_locations"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_orders" ADD CONSTRAINT "stock_orders_pool_id_stock_pools_id_fk" FOREIGN KEY ("pool_id") REFERENCES "stock_pools"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_policies" ADD CONSTRAINT "stock_policies_pool_id_stock_pools_id_fk" FOREIGN KEY ("pool_id") REFERENCES "stock_pools"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_policies" ADD CONSTRAINT "stock_policies_item_id_stock_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_policies" ADD CONSTRAINT "stock_policies_location_id_stock_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "stock_locations"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_pool_blocks" ADD CONSTRAINT "stock_pool_blocks_pool_id_stock_pools_id_fk" FOREIGN KEY ("pool_id") REFERENCES "stock_pools"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_requirements" ADD CONSTRAINT "stock_requirements_pool_id_stock_pools_id_fk" FOREIGN KEY ("pool_id") REFERENCES "stock_pools"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_requirements" ADD CONSTRAINT "stock_requirements_item_id_stock_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_requirements" ADD CONSTRAINT "stock_requirements_location_id_stock_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "stock_locations"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_requirement_id_stock_requirements_id_fk" FOREIGN KEY ("requirement_id") REFERENCES "stock_requirements"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_balance_id_stock_balances_id_fk" FOREIGN KEY ("balance_id") REFERENCES "stock_balances"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_pool_id_stock_pools_id_fk" FOREIGN KEY ("pool_id") REFERENCES "stock_pools"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_item_id_stock_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_from_balance_id_stock_balances_id_fk" FOREIGN KEY ("from_balance_id") REFERENCES "stock_balances"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_to_location_id_stock_locations_id_fk" FOREIGN KEY ("to_location_id") REFERENCES "stock_locations"("id") ON DELETE no action ON UPDATE no action;
CREATE UNIQUE INDEX IF NOT EXISTS "uq_ppm_plan_materials" ON "ppm_plan_materials" USING btree ("plan_id","item_id");
CREATE INDEX IF NOT EXISTS "idx_stock_adjustments_org" ON "stock_adjustments" USING btree ("organization_id","status");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_stock_balances" ON "stock_balances" USING btree ("item_id","location_id",coalesce("lot_id", ''));
CREATE INDEX IF NOT EXISTS "idx_stock_balances_org" ON "stock_balances" USING btree ("organization_id","pool_id","location_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_stock_count_lines" ON "stock_count_lines" USING btree ("count_id","balance_id");
CREATE INDEX IF NOT EXISTS "idx_stock_counts_org" ON "stock_counts" USING btree ("organization_id","status");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_stock_counts_open" ON "stock_counts" USING btree ("location_id") WHERE "stock_counts"."status" in ('counting', 'review');
CREATE UNIQUE INDEX IF NOT EXISTS "uq_stock_drafts" ON "stock_drafts" USING btree ("organization_id","operation_id");
CREATE INDEX IF NOT EXISTS "idx_stock_drafts_status" ON "stock_drafts" USING btree ("organization_id","status");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_stock_exceptions_open" ON "stock_exceptions" USING btree ("organization_id","dedupe_key") WHERE "stock_exceptions"."status" = 'open';
CREATE INDEX IF NOT EXISTS "idx_stock_exceptions_org" ON "stock_exceptions" USING btree ("organization_id","status","kind");
CREATE INDEX IF NOT EXISTS "idx_stock_exceptions_item" ON "stock_exceptions" USING btree ("item_id","location_id");
CREATE INDEX IF NOT EXISTS "idx_stock_issues_work_order" ON "stock_issues" USING btree ("work_order_id");
CREATE INDEX IF NOT EXISTS "idx_stock_issues_requirement" ON "stock_issues" USING btree ("requirement_id");
CREATE INDEX IF NOT EXISTS "idx_stock_issues_org" ON "stock_issues" USING btree ("organization_id","issued_at");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_stock_items_sku" ON "stock_items" USING btree ("organization_id",upper("sku"));
CREATE UNIQUE INDEX IF NOT EXISTS "uq_stock_items_barcode" ON "stock_items" USING btree ("organization_id","barcode") WHERE "stock_items"."barcode" is not null;
CREATE INDEX IF NOT EXISTS "idx_stock_items_status" ON "stock_items" USING btree ("organization_id","status","category");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_stock_locations_code" ON "stock_locations" USING btree ("organization_id",upper("code"));
CREATE INDEX IF NOT EXISTS "idx_stock_locations_pool" ON "stock_locations" USING btree ("pool_id","status");
CREATE INDEX IF NOT EXISTS "idx_stock_locations_block" ON "stock_locations" USING btree ("block_id");
CREATE INDEX IF NOT EXISTS "idx_stock_locations_parent" ON "stock_locations" USING btree ("parent_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_stock_lots_code" ON "stock_lots" USING btree ("pool_id","item_id",upper("code"));
CREATE INDEX IF NOT EXISTS "idx_stock_lots_expiry" ON "stock_lots" USING btree ("expires_at");
CREATE INDEX IF NOT EXISTS "idx_stock_movements_org" ON "stock_movements" USING btree ("organization_id","recorded_at");
CREATE INDEX IF NOT EXISTS "idx_stock_movements_item" ON "stock_movements" USING btree ("item_id","location_id");
CREATE INDEX IF NOT EXISTS "idx_stock_movements_work_order" ON "stock_movements" USING btree ("work_order_id");
CREATE INDEX IF NOT EXISTS "idx_stock_movements_asset" ON "stock_movements" USING btree ("asset_id");
CREATE INDEX IF NOT EXISTS "idx_stock_movements_balance" ON "stock_movements" USING btree ("balance_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_stock_order_lines" ON "stock_order_lines" USING btree ("order_id","item_id","location_id");
CREATE INDEX IF NOT EXISTS "idx_stock_order_lines_item" ON "stock_order_lines" USING btree ("item_id","location_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_stock_orders_number" ON "stock_orders" USING btree ("organization_id","number");
CREATE INDEX IF NOT EXISTS "idx_stock_orders_status" ON "stock_orders" USING btree ("organization_id","status");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_stock_policies" ON "stock_policies" USING btree ("item_id","location_id");
CREATE INDEX IF NOT EXISTS "idx_stock_pool_blocks_block" ON "stock_pool_blocks" USING btree ("block_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_stock_pools_name" ON "stock_pools" USING btree ("organization_id",lower("name"));
CREATE UNIQUE INDEX IF NOT EXISTS "uq_stock_requirements_ppm" ON "stock_requirements" USING btree ("ppm_occurrence_id","item_id") WHERE "stock_requirements"."ppm_occurrence_id" is not null;
CREATE INDEX IF NOT EXISTS "idx_stock_requirements_work_order" ON "stock_requirements" USING btree ("work_order_id");
CREATE INDEX IF NOT EXISTS "idx_stock_requirements_request" ON "stock_requirements" USING btree ("maintenance_request_id");
CREATE INDEX IF NOT EXISTS "idx_stock_requirements_item" ON "stock_requirements" USING btree ("item_id","location_id","status");
CREATE INDEX IF NOT EXISTS "idx_stock_reservations_work_order" ON "stock_reservations" USING btree ("work_order_id");
CREATE INDEX IF NOT EXISTS "idx_stock_reservations_requirement" ON "stock_reservations" USING btree ("requirement_id");
CREATE INDEX IF NOT EXISTS "idx_stock_reservations_balance" ON "stock_reservations" USING btree ("balance_id");
CREATE INDEX IF NOT EXISTS "idx_stock_transfers_org" ON "stock_transfers" USING btree ("organization_id","status");
CREATE INDEX IF NOT EXISTS "idx_stock_transfers_to" ON "stock_transfers" USING btree ("to_location_id","item_id");

-- Posted movements are history. Corrections are new movements, never edits.
CREATE OR REPLACE FUNCTION stock_movements_are_final() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Stock movements cannot be changed or removed';
END $$;
DROP TRIGGER IF EXISTS stock_movements_final ON stock_movements;
CREATE TRIGGER stock_movements_final BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION stock_movements_are_final();
