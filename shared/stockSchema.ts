/**
 * External Inventory tables. The ledger (stock_movements) is append-only and authoritative;
 * stock_balances is its projection and is only ever changed together with a ledger row.
 */
import { sql } from "drizzle-orm";
import {
  boolean, check, customType, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, varchar,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { toCost, toMilli, type StockSettings } from "./stock";

/** numeric(14,3) in the database, whole thousandths in code. */
const qty = customType<{ data: number; driverData: string }>({
  dataType: () => "numeric(14,3)",
  fromDriver: (value) => toMilli(value)!,
  toDriver: (value) => (value / 1000).toFixed(3),
});
/** numeric(14,4) in the database, whole ten-thousandths in code. */
const cost = customType<{ data: number; driverData: string }>({
  dataType: () => "numeric(14,4)",
  fromDriver: (value) => toCost(value)!,
  toDriver: (value) => (value / 10_000).toFixed(4),
});
const id = () => varchar("id").primaryKey().default(sql`gen_random_uuid()`);
const org = () => varchar("organization_id").notNull();
/** Always UTC, whatever time zone the database session uses. */
const utcNow = sql`timezone('utc', now())`;
const created = () => timestamp("created_at").notNull().default(utcNow);
const updated = () => timestamp("updated_at").notNull().default(utcNow);

export const stockSettings = pgTable("stock_settings", {
  organizationId: varchar("organization_id").primaryKey(),
  settings: jsonb("settings").$type<Partial<StockSettings>>().notNull().default({}),
  updatedBy: varchar("updated_by"),
  updatedAt: updated(),
});

/** Who legally owns the stock. Never pooled between clients. */
export const stockPools = pgTable("stock_pools", {
  id: id(),
  organizationId: org(),
  name: varchar("name", { length: 160 }).notNull(),
  clientContactId: varchar("client_contact_id"),
  currency: varchar("currency", { length: 3 }).notNull().default("GBP"),
  status: varchar("status", { length: 16 }).notNull().default("active"),
  createdBy: varchar("created_by"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [uniqueIndex("uq_stock_pools_name").on(t.organizationId, sql`lower(${t.name})`)]);

/** The blocks an owner's stock may be used for. */
export const stockPoolBlocks = pgTable("stock_pool_blocks", {
  poolId: varchar("pool_id").notNull().references(() => stockPools.id),
  blockId: varchar("block_id").notNull(),
  organizationId: org(),
}, (t) => [primaryKey({ columns: [t.poolId, t.blockId] }), index("idx_stock_pool_blocks_block").on(t.blockId)]);

export const stockLocations = pgTable("stock_locations", {
  id: id(),
  organizationId: org(),
  poolId: varchar("pool_id").notNull().references(() => stockPools.id),
  /** Null = a central store of the same owner. */
  blockId: varchar("block_id"),
  /** The building location (block_locations) this store is in. */
  blockLocationId: varchar("block_location_id"),
  parentId: varchar("parent_id").references((): AnyPgColumn => stockLocations.id),
  code: varchar("code", { length: 64 }).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  type: varchar("type", { length: 16 }).notNull().default("store"),
  /** Only leaves hold stock; parents are read-only totals. */
  stockable: boolean("stockable").notNull().default(true),
  responsibleUserId: varchar("responsible_user_id"),
  accessNotes: text("access_notes"),
  scanCode: varchar("scan_code", { length: 40 }).notNull().unique(),
  lastCountedAt: timestamp("last_counted_at"),
  status: varchar("status", { length: 16 }).notNull().default("active"),
  createdBy: varchar("created_by"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [
  uniqueIndex("uq_stock_locations_code").on(t.organizationId, sql`upper(${t.code})`),
  index("idx_stock_locations_pool").on(t.poolId, t.status),
  index("idx_stock_locations_block").on(t.blockId),
  index("idx_stock_locations_parent").on(t.parentId),
]);

export const stockItems = pgTable("stock_items", {
  id: id(),
  organizationId: org(),
  sku: varchar("sku", { length: 64 }).notNull(),
  name: varchar("name", { length: 200 }).notNull(),
  category: varchar("category", { length: 80 }).notNull(),
  stockType: varchar("stock_type", { length: 16 }).notNull().default("consumable"),
  baseUnit: varchar("base_unit", { length: 24 }).notNull().default("each"),
  /** Decimal places the base unit allows, 0 to 3. */
  precision: integer("precision").notNull().default(0),
  purchaseUnit: varchar("purchase_unit", { length: 24 }),
  purchaseQty: qty("purchase_qty"),
  description: text("description"),
  photoUrl: text("photo_url"),
  manufacturer: varchar("manufacturer", { length: 160 }),
  model: varchar("model", { length: 160 }),
  partNumber: varchar("part_number", { length: 160 }),
  supplierSku: varchar("supplier_sku", { length: 160 }),
  barcode: varchar("barcode", { length: 80 }),
  scanCode: varchar("scan_code", { length: 40 }).notNull().unique(),
  supplierId: varchar("supplier_id"),
  alternateSupplierIds: text("alternate_supplier_ids").array().notNull().default(sql`'{}'::text[]`),
  leadTimeDays: integer("lead_time_days"),
  estimatedUnitCost: cost("estimated_unit_cost"),
  /** Asset categories (Internal Inventory) this item fits. */
  compatibleCategories: text("compatible_categories").array().notNull().default(sql`'{}'::text[]`),
  critical: boolean("critical").notNull().default(false),
  /** A person must confirm suitability before issue. */
  safetyCheck: boolean("safety_check").notNull().default(false),
  handlingNotes: text("handling_notes"),
  traceability: varchar("traceability", { length: 16 }).notNull().default("none"),
  expiryRequired: boolean("expiry_required").notNull().default(false),
  status: varchar("status", { length: 16 }).notNull().default("active"),
  version: integer("version").notNull().default(1),
  createdBy: varchar("created_by"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [
  uniqueIndex("uq_stock_items_sku").on(t.organizationId, sql`upper(${t.sku})`),
  uniqueIndex("uq_stock_items_barcode").on(t.organizationId, t.barcode).where(sql`${t.barcode} is not null`),
  index("idx_stock_items_status").on(t.organizationId, t.status, t.category),
  check("ck_stock_items_precision", sql`${t.precision} between 0 and 3`),
]);

export const stockLots = pgTable("stock_lots", {
  id: id(),
  organizationId: org(),
  poolId: varchar("pool_id").notNull().references(() => stockPools.id),
  itemId: varchar("item_id").notNull().references(() => stockItems.id),
  code: varchar("code", { length: 80 }).notNull(),
  expiresAt: timestamp("expires_at"),
  /** active | recalled */
  status: varchar("status", { length: 16 }).notNull().default("active"),
  notes: text("notes"),
  createdAt: created(),
}, (t) => [uniqueIndex("uq_stock_lots_code").on(t.poolId, t.itemId, sql`upper(${t.code})`), index("idx_stock_lots_expiry").on(t.expiresAt)]);

export const stockPolicies = pgTable("stock_policies", {
  id: id(),
  organizationId: org(),
  poolId: varchar("pool_id").notNull().references(() => stockPools.id),
  itemId: varchar("item_id").notNull().references(() => stockItems.id),
  locationId: varchar("location_id").notNull().references(() => stockLocations.id),
  enabled: boolean("enabled").notNull().default(true),
  reorderLevel: qty("reorder_level").notNull(),
  targetLevel: qty("target_level").notNull(),
  packSize: qty("pack_size"),
  minOrderQty: qty("min_order_qty"),
  leadTimeDays: integer("lead_time_days"),
  supplierId: varchar("supplier_id"),
  critical: boolean("critical").notNull().default(false),
  ownerUserId: varchar("owner_user_id"),
  version: integer("version").notNull().default(1),
  updatedBy: varchar("updated_by"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [
  uniqueIndex("uq_stock_policies").on(t.itemId, t.locationId),
  check("ck_stock_policies_levels", sql`${t.reorderLevel} >= 0 and (not ${t.enabled} or ${t.targetLevel} > ${t.reorderLevel})`),
]);

export const stockBalances = pgTable("stock_balances", {
  id: id(),
  organizationId: org(),
  poolId: varchar("pool_id").notNull().references(() => stockPools.id),
  itemId: varchar("item_id").notNull().references(() => stockItems.id),
  locationId: varchar("location_id").notNull().references(() => stockLocations.id),
  lotId: varchar("lot_id").references(() => stockLots.id),
  usable: qty("usable").notNull().default(0),
  quarantined: qty("quarantined").notNull().default(0),
  reserved: qty("reserved").notNull().default(0),
  /** How much of the stock has a known cost, and its moving average. The rest is unknown, not free. */
  valuedQty: qty("valued_qty").notNull().default(0),
  unitCost: cost("unit_cost").notNull().default(0),
  version: integer("version").notNull().default(0),
  /** Changes only when stock physically moves, so a count knows if it is out of date. */
  physicalVersion: integer("physical_version").notNull().default(0),
  updatedAt: updated(),
}, (t) => [
  uniqueIndex("uq_stock_balances").on(t.itemId, t.locationId, sql`coalesce(${t.lotId}, '')`),
  index("idx_stock_balances_org").on(t.organizationId, t.poolId, t.locationId),
  check("ck_stock_balances", sql`${t.usable} >= 0 and ${t.quarantined} >= 0 and ${t.reserved} >= 0 and ${t.usable} >= ${t.reserved} and ${t.valuedQty} >= 0 and ${t.valuedQty} <= ${t.usable} + ${t.quarantined}`),
]);

/** One row per submitted command: a repeat returns the first result, a changed repeat is refused. */
export const stockOperations = pgTable("stock_operations", {
  organizationId: org(),
  operationId: varchar("operation_id", { length: 80 }).notNull(),
  command: varchar("command", { length: 40 }).notNull(),
  payloadHash: varchar("payload_hash", { length: 64 }).notNull(),
  result: jsonb("result"),
  actorUserId: varchar("actor_user_id"),
  createdAt: created(),
}, (t) => [primaryKey({ columns: [t.organizationId, t.operationId] })]);

export const stockMovements = pgTable("stock_movements", {
  id: id(),
  seq: integer("seq").generatedAlwaysAsIdentity(),
  organizationId: org(),
  operationId: varchar("operation_id", { length: 80 }).notNull(),
  type: varchar("type", { length: 24 }).notNull(),
  poolId: varchar("pool_id").notNull().references(() => stockPools.id),
  itemId: varchar("item_id").notNull().references(() => stockItems.id),
  balanceId: varchar("balance_id").notNull().references(() => stockBalances.id),
  locationId: varchar("location_id").notNull().references(() => stockLocations.id),
  lotId: varchar("lot_id"),
  usable: qty("usable").notNull().default(0),
  quarantined: qty("quarantined").notNull().default(0),
  reserved: qty("reserved").notNull().default(0),
  custody: qty("custody").notNull().default(0),
  transit: qty("transit").notNull().default(0),
  /** The part of this movement with a known cost. */
  valuedQty: qty("valued_qty").notNull().default(0),
  unitCost: cost("unit_cost"),
  workOrderId: varchar("work_order_id"),
  maintenanceRequestId: varchar("maintenance_request_id"),
  requirementId: varchar("requirement_id"),
  reservationId: varchar("reservation_id"),
  issueId: varchar("issue_id"),
  transferId: varchar("transfer_id"),
  orderLineId: varchar("order_line_id"),
  countId: varchar("count_id"),
  adjustmentId: varchar("adjustment_id"),
  reversalOf: varchar("reversal_of"),
  blockId: varchar("block_id"),
  assetId: varchar("asset_id"),
  supplierId: varchar("supplier_id"),
  costCentre: varchar("cost_centre", { length: 80 }),
  reference: varchar("reference", { length: 160 }),
  reason: varchar("reason", { length: 40 }),
  note: text("note"),
  evidenceUrls: text("evidence_urls").array(),
  /** Null = the system. */
  actorUserId: varchar("actor_user_id"),
  effectiveAt: timestamp("effective_at").notNull().default(utcNow),
  recordedAt: timestamp("recorded_at").notNull().default(utcNow),
}, (t) => [
  index("idx_stock_movements_org").on(t.organizationId, t.recordedAt),
  index("idx_stock_movements_item").on(t.itemId, t.locationId),
  index("idx_stock_movements_work_order").on(t.workOrderId),
  index("idx_stock_movements_asset").on(t.assetId),
  index("idx_stock_movements_balance").on(t.balanceId),
]);

/** What a job needs. Fulfilment is always worked out from reservations and issues. */
export const stockRequirements = pgTable("stock_requirements", {
  id: id(),
  organizationId: org(),
  maintenanceRequestId: varchar("maintenance_request_id").notNull(),
  workOrderId: varchar("work_order_id"),
  blockId: varchar("block_id").notNull(),
  poolId: varchar("pool_id").references(() => stockPools.id),
  itemId: varchar("item_id").notNull().references(() => stockItems.id),
  /** The store it is expected to come from. */
  locationId: varchar("location_id").references(() => stockLocations.id),
  assetId: varchar("asset_id"),
  qty: qty("qty").notNull(),
  needBy: timestamp("need_by"),
  /** manual | inspection | ppm */
  source: varchar("source", { length: 16 }).notNull().default("manual"),
  ppmOccurrenceId: varchar("ppm_occurrence_id"),
  /** open | closed | cancelled */
  status: varchar("status", { length: 16 }).notNull().default("open"),
  note: text("note"),
  version: integer("version").notNull().default(1),
  createdBy: varchar("created_by"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [
  uniqueIndex("uq_stock_requirements_ppm").on(t.ppmOccurrenceId, t.itemId).where(sql`${t.ppmOccurrenceId} is not null`),
  index("idx_stock_requirements_work_order").on(t.workOrderId),
  index("idx_stock_requirements_request").on(t.maintenanceRequestId),
  index("idx_stock_requirements_item").on(t.itemId, t.locationId, t.status),
  check("ck_stock_requirements_qty", sql`${t.qty} > 0`),
]);

export const stockReservations = pgTable("stock_reservations", {
  id: id(),
  organizationId: org(),
  requirementId: varchar("requirement_id").notNull().references(() => stockRequirements.id),
  workOrderId: varchar("work_order_id").notNull(),
  balanceId: varchar("balance_id").notNull().references(() => stockBalances.id),
  qty: qty("qty").notNull(),
  issued: qty("issued").notNull().default(0),
  released: qty("released").notNull().default(0),
  reviewAt: timestamp("review_at"),
  createdBy: varchar("created_by"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [
  index("idx_stock_reservations_work_order").on(t.workOrderId),
  index("idx_stock_reservations_requirement").on(t.requirementId),
  index("idx_stock_reservations_balance").on(t.balanceId),
  check("ck_stock_reservations", sql`${t.qty} > 0 and ${t.issued} >= 0 and ${t.released} >= 0 and ${t.issued} + ${t.released} <= ${t.qty}`),
]);

/** Material in a person's hands. issued = consumed + returned + written off + outstanding. */
export const stockIssues = pgTable("stock_issues", {
  id: id(),
  organizationId: org(),
  poolId: varchar("pool_id").notNull().references(() => stockPools.id),
  itemId: varchar("item_id").notNull().references(() => stockItems.id),
  balanceId: varchar("balance_id").notNull().references(() => stockBalances.id),
  requirementId: varchar("requirement_id").references(() => stockRequirements.id),
  reservationId: varchar("reservation_id").references(() => stockReservations.id),
  /** Null only for a tool checked out to a person. */
  workOrderId: varchar("work_order_id"),
  maintenanceRequestId: varchar("maintenance_request_id"),
  blockId: varchar("block_id"),
  assetId: varchar("asset_id"),
  qty: qty("qty").notNull(),
  consumed: qty("consumed").notNull().default(0),
  returned: qty("returned").notNull().default(0),
  /** The part of "returned" that came back damaged, so the job still needs a replacement. */
  returnedDamaged: qty("returned_damaged").notNull().default(0),
  writtenOff: qty("written_off").notNull().default(0),
  /** Known-cost quantity still outstanding, at the cost fixed when it was issued. */
  valuedLeft: qty("valued_left").notNull().default(0),
  unitCost: cost("unit_cost").notNull().default(0),
  currency: varchar("currency", { length: 3 }).notNull(),
  compatibilityConfirmed: boolean("compatibility_confirmed").notNull().default(false),
  issuedTo: varchar("issued_to"),
  /** Set when someone in authority let the job close before this was reconciled. */
  exceptionBy: varchar("exception_by"),
  exceptionNote: text("exception_note"),
  issuedBy: varchar("issued_by"),
  dueBackAt: timestamp("due_back_at"),
  issuedAt: timestamp("issued_at").notNull().default(utcNow),
}, (t) => [
  index("idx_stock_issues_work_order").on(t.workOrderId),
  index("idx_stock_issues_requirement").on(t.requirementId),
  index("idx_stock_issues_org").on(t.organizationId, t.issuedAt),
  check("ck_stock_issues", sql`${t.qty} > 0 and ${t.consumed} >= 0 and ${t.returned} >= 0 and ${t.writtenOff} >= 0 and ${t.returnedDamaged} <= ${t.returned} and ${t.consumed} + ${t.returned} + ${t.writtenOff} <= ${t.qty} and ${t.valuedLeft} >= 0`),
]);

export const stockTransfers = pgTable("stock_transfers", {
  id: id(),
  organizationId: org(),
  poolId: varchar("pool_id").notNull().references(() => stockPools.id),
  itemId: varchar("item_id").notNull().references(() => stockItems.id),
  fromBalanceId: varchar("from_balance_id").notNull().references(() => stockBalances.id),
  toLocationId: varchar("to_location_id").notNull().references(() => stockLocations.id),
  qty: qty("qty").notNull(),
  received: qty("received").notNull().default(0),
  /** Lost on the way, or physically brought back. */
  settled: qty("settled").notNull().default(0),
  valuedLeft: qty("valued_left").notNull().default(0),
  unitCost: cost("unit_cost").notNull().default(0),
  /** requested | dispatched | part_received | received | cancelled */
  status: varchar("status", { length: 16 }).notNull().default("requested"),
  expectedAt: timestamp("expected_at"),
  reason: text("reason"),
  discrepancyNote: text("discrepancy_note"),
  requestedBy: varchar("requested_by"),
  dispatchedBy: varchar("dispatched_by"),
  dispatchedAt: timestamp("dispatched_at"),
  receivedBy: varchar("received_by"),
  receivedAt: timestamp("received_at"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [
  index("idx_stock_transfers_org").on(t.organizationId, t.status),
  index("idx_stock_transfers_to").on(t.toLocationId, t.itemId),
  check("ck_stock_transfers", sql`${t.qty} > 0 and ${t.received} >= 0 and ${t.settled} >= 0 and ${t.received} + ${t.settled} <= ${t.qty}`),
]);

/** A replenishment request that becomes a recorded external order. Never pays or contacts anyone. */
export const stockOrders = pgTable("stock_orders", {
  id: id(),
  organizationId: org(),
  number: integer("number").notNull(),
  poolId: varchar("pool_id").notNull().references(() => stockPools.id),
  supplierId: varchar("supplier_id"),
  status: varchar("status", { length: 16 }).notNull().default("draft"),
  /** person | ivy */
  source: varchar("source", { length: 16 }).notNull().default("person"),
  /** The stock warning it answers. IVY proposes once per warning. */
  exceptionId: varchar("exception_id"),
  ivyDecisionId: varchar("ivy_decision_id"),
  version: integer("version").notNull().default(1),
  approvedVersion: integer("approved_version"),
  costCentre: varchar("cost_centre", { length: 80 }),
  externalRef: varchar("external_ref", { length: 160 }),
  invoiceRef: varchar("invoice_ref", { length: 160 }),
  expectedAt: timestamp("expected_at"),
  explanation: text("explanation"),
  notes: text("notes"),
  createdBy: varchar("created_by"),
  submittedBy: varchar("submitted_by"),
  submittedAt: timestamp("submitted_at"),
  decidedBy: varchar("decided_by"),
  decidedAt: timestamp("decided_at"),
  decisionReason: text("decision_reason"),
  orderedBy: varchar("ordered_by"),
  orderedAt: timestamp("ordered_at"),
  /** When the draft's figures were last worked out. */
  refreshedAt: timestamp("refreshed_at").notNull().default(utcNow),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [uniqueIndex("uq_stock_orders_number").on(t.organizationId, t.number), index("idx_stock_orders_status").on(t.organizationId, t.status)]);

export const stockOrderLines = pgTable("stock_order_lines", {
  id: id(),
  orderId: varchar("order_id").notNull().references(() => stockOrders.id),
  organizationId: org(),
  itemId: varchar("item_id").notNull().references(() => stockItems.id),
  locationId: varchar("location_id").notNull().references(() => stockLocations.id),
  /** Asked for; fixed as approved/ordered once those steps happen. */
  requested: qty("requested").notNull(),
  approved: qty("approved"),
  ordered: qty("ordered"),
  receivedUsable: qty("received_usable").notNull().default(0),
  receivedQuarantined: qty("received_quarantined").notNull().default(0),
  /** Refused at the door. Still owed by the supplier. */
  refused: qty("refused").notNull().default(0),
  cancelled: qty("cancelled").notNull().default(0),
  estimatedUnitCost: cost("estimated_unit_cost"),
  /** The figures behind the suggestion. */
  calculation: jsonb("calculation").$type<Record<string, unknown> | null>(),
  note: text("note"),
}, (t) => [
  uniqueIndex("uq_stock_order_lines").on(t.orderId, t.itemId, t.locationId),
  index("idx_stock_order_lines_item").on(t.itemId, t.locationId),
  check("ck_stock_order_lines", sql`${t.requested} > 0 and ${t.receivedUsable} >= 0 and ${t.receivedQuarantined} >= 0 and ${t.cancelled} >= 0 and ${t.refused} >= 0 and (${t.ordered} is null or ${t.receivedUsable} + ${t.receivedQuarantined} + ${t.cancelled} <= ${t.ordered})`),
]);

export const stockCounts = pgTable("stock_counts", {
  id: id(),
  organizationId: org(),
  poolId: varchar("pool_id").notNull().references(() => stockPools.id),
  locationId: varchar("location_id").notNull().references(() => stockLocations.id),
  status: varchar("status", { length: 16 }).notNull().default("counting"),
  scheduledFor: timestamp("scheduled_for"),
  startedAt: timestamp("started_at"),
  countedBy: varchar("counted_by"),
  submittedAt: timestamp("submitted_at"),
  reviewedBy: varchar("reviewed_by"),
  postedAt: timestamp("posted_at"),
  note: text("note"),
  createdBy: varchar("created_by"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [
  index("idx_stock_counts_org").on(t.organizationId, t.status),
  uniqueIndex("uq_stock_counts_open").on(t.locationId).where(sql`${t.status} in ('counting', 'review')`),
]);

export const stockCountLines = pgTable("stock_count_lines", {
  id: id(),
  countId: varchar("count_id").notNull().references(() => stockCounts.id),
  balanceId: varchar("balance_id").notNull().references(() => stockBalances.id),
  expectedUsable: qty("expected_usable").notNull(),
  expectedQuarantined: qty("expected_quarantined").notNull(),
  physicalVersion: integer("physical_version").notNull(),
  /** Null = not counted, never zero. */
  countedUsable: qty("counted_usable"),
  countedQuarantined: qty("counted_quarantined"),
  reason: text("reason"),
  evidenceUrls: text("evidence_urls").array(),
}, (t) => [uniqueIndex("uq_stock_count_lines").on(t.countId, t.balanceId)]);

export const stockAdjustments = pgTable("stock_adjustments", {
  id: id(),
  organizationId: org(),
  balanceId: varchar("balance_id").notNull().references(() => stockBalances.id),
  /** usable | quarantined */
  bucket: varchar("bucket", { length: 16 }).notNull(),
  delta: qty("delta").notNull(),
  reason: varchar("reason", { length: 24 }).notNull(),
  note: text("note"),
  evidenceUrls: text("evidence_urls").array(),
  unitCost: cost("unit_cost"),
  reversalOf: varchar("reversal_of"),
  /** pending | posted | rejected */
  status: varchar("status", { length: 16 }).notNull().default("pending"),
  requestedBy: varchar("requested_by"),
  decidedBy: varchar("decided_by"),
  decidedAt: timestamp("decided_at"),
  decisionNote: text("decision_note"),
  createdAt: created(),
}, (t) => [index("idx_stock_adjustments_org").on(t.organizationId, t.status)]);

/** One open row per problem. It closes when the problem goes away and a new one starts a new episode. */
export const stockExceptions = pgTable("stock_exceptions", {
  id: id(),
  organizationId: org(),
  dedupeKey: varchar("dedupe_key", { length: 160 }).notNull(),
  kind: varchar("kind", { length: 24 }).notNull(),
  /** medium | high | urgent */
  severity: varchar("severity", { length: 16 }).notNull().default("medium"),
  status: varchar("status", { length: 16 }).notNull().default("open"),
  poolId: varchar("pool_id"),
  itemId: varchar("item_id"),
  locationId: varchar("location_id"),
  blockId: varchar("block_id"),
  workOrderId: varchar("work_order_id"),
  maintenanceRequestId: varchar("maintenance_request_id"),
  recordId: varchar("record_id"),
  assigneeUserId: varchar("assignee_user_id"),
  title: varchar("title", { length: 300 }).notNull(),
  detail: text("detail"),
  facts: jsonb("facts").$type<Record<string, unknown>>().notNull().default({}),
  dueAt: timestamp("due_at"),
  acknowledgedBy: varchar("acknowledged_by"),
  snoozedUntil: timestamp("snoozed_until"),
  openedAt: timestamp("opened_at").notNull().default(utcNow),
  refreshedAt: timestamp("refreshed_at").notNull().default(utcNow),
  resolvedAt: timestamp("resolved_at"),
}, (t) => [
  uniqueIndex("uq_stock_exceptions_open").on(t.organizationId, t.dedupeKey).where(sql`${t.status} = 'open'`),
  index("idx_stock_exceptions_org").on(t.organizationId, t.status, t.kind),
  index("idx_stock_exceptions_item").on(t.itemId, t.locationId),
]);

/** Makes sending a notification safe to retry. */
export const stockNotifications = pgTable("stock_notifications", {
  organizationId: org(),
  eventKey: varchar("event_key", { length: 160 }).notNull(),
  userId: varchar("user_id").notNull(),
  createdAt: created(),
}, (t) => [primaryKey({ columns: [t.eventKey, t.userId] })]);

/** Work captured offline that could not be posted as it stood. */
export const stockDrafts = pgTable("stock_drafts", {
  id: id(),
  organizationId: org(),
  operationId: varchar("operation_id", { length: 80 }).notNull(),
  command: varchar("command", { length: 40 }).notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  label: text("label"),
  problem: text("problem"),
  /** review | posted | discarded */
  status: varchar("status", { length: 16 }).notNull().default("review"),
  capturedAt: timestamp("captured_at"),
  createdBy: varchar("created_by").notNull(),
  resolvedBy: varchar("resolved_by"),
  resolvedAt: timestamp("resolved_at"),
  createdAt: created(),
}, (t) => [uniqueIndex("uq_stock_drafts").on(t.organizationId, t.operationId), index("idx_stock_drafts_status").on(t.organizationId, t.status)]);

/** Materials each visit of a planned maintenance plan needs. */
export const ppmPlanMaterials = pgTable("ppm_plan_materials", {
  id: id(),
  organizationId: org(),
  planId: varchar("plan_id").notNull(),
  itemId: varchar("item_id").notNull().references(() => stockItems.id),
  qty: qty("qty").notNull(),
  locationId: varchar("location_id").references(() => stockLocations.id),
  note: text("note"),
  createdAt: created(),
}, (t) => [uniqueIndex("uq_ppm_plan_materials").on(t.planId, t.itemId), check("ck_ppm_plan_materials", sql`${t.qty} > 0`)]);

export type StockItem = typeof stockItems.$inferSelect;
export type StockLocation = typeof stockLocations.$inferSelect;
export type StockBalance = typeof stockBalances.$inferSelect;
export type StockMovement = typeof stockMovements.$inferSelect;
export type StockRequirement = typeof stockRequirements.$inferSelect;
export type StockIssue = typeof stockIssues.$inferSelect;
export type StockException = typeof stockExceptions.$inferSelect;
