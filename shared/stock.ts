/**
 * External Inventory (block-management stock control): vocabulary, exact quantity arithmetic,
 * reorder rules and default permissions shared by the server and the client.
 *
 * Three different things must never be mixed up:
 * - Internal Inventory: the existing register of furniture and installed assets (asset_inventory).
 * - Installed plant: the same register, seen from Block Management as Assets & plant.
 * - External Inventory: quantities of consumables, spares and tools held in stores (this module).
 */

/** Quantities are whole thousandths of the base unit, so no arithmetic ever touches a fraction. */
export const QTY_SCALE = 1000;
/** Unit costs are whole ten-thousandths of the currency unit. */
export const COST_SCALE = 10_000;

/** "12.5" or 12.5 to 12500. Null when it is not a number with at most three decimals. */
export function toMilli(value: string | number): number | null {
  return parseScaled(value, 3);
}
export function toCost(value: string | number): number | null {
  return parseScaled(value, 4);
}
function parseScaled(value: string | number, decimals: number): number | null {
  const match = /^(-?)(\d{1,10})(?:\.(\d+))?$/.exec(String(value).trim());
  if (!match) return null;
  const fraction = (match[3] ?? "").replace(/0+$/, "");
  if (fraction.length > decimals) return null;
  const scaled = Number(match[2] + fraction.padEnd(decimals, "0"));
  return Number.isSafeInteger(scaled) ? (match[1] && scaled ? -scaled : scaled) : null;
}
export const fromMilli = (milli: number) => milli / QTY_SCALE;
export const fromCost = (cost: number) => cost / COST_SCALE;

/** Value in pennies of a quantity (thousandths) at a unit cost (ten-thousandths), rounded half up. */
export function valueMinor(qtyMilli: number, unitCost: number): number {
  const exact = BigInt(qtyMilli) * BigInt(unitCost) * 100n;
  const scale = BigInt(QTY_SCALE) * BigInt(COST_SCALE);
  const sign = exact < 0n ? -1n : 1n;
  return Number((exact * sign + scale / 2n) / scale) * Number(sign);
}

/** Moving weighted average of two known-cost quantities. */
export function averageCost(qtyA: number, costA: number, qtyB: number, costB: number): number {
  const total = BigInt(qtyA) + BigInt(qtyB);
  if (total <= 0n) return costB;
  return Number((BigInt(qtyA) * BigInt(costA) + BigInt(qtyB) * BigInt(costB) + total / 2n) / total);
}

/** Whether a quantity fits the item: discrete units need whole counts. */
export const fitsPrecision = (milli: number, precision: number) => milli % 10 ** (3 - precision) === 0;

export type StockPosition = {
  usable: number;
  quarantined: number;
  reserved: number;
  inbound: number;
  unmet: number;
};
export type ReorderPolicy = {
  enabled: boolean;
  reorderLevel: number;
  targetLevel: number;
  packSize?: number | null;
  minOrderQty?: number | null;
};
export type StockLevel = "out" | "low" | "healthy" | "unmonitored";

/**
 * Free = usable - reserved. Position = free + confirmed inbound - unmet demand.
 * Suggested order = target - position, raised to the minimum order and then to whole packs.
 */
export function assessStock(stock: StockPosition, policy: ReorderPolicy | null) {
  const free = stock.usable - stock.reserved;
  const position = free + stock.inbound - stock.unmet;
  const monitored = !!policy?.enabled;
  const level: StockLevel = !monitored ? "unmonitored" : free <= 0 ? "out" : free <= policy!.reorderLevel ? "low" : "healthy";
  const needsOrder = monitored && position <= policy!.reorderLevel;
  let suggested = needsOrder ? Math.max(0, policy!.targetLevel - position) : 0;
  if (suggested > 0) {
    suggested = Math.max(suggested, policy!.minOrderQty ?? 0);
    if (policy!.packSize) suggested = Math.ceil(suggested / policy!.packSize) * policy!.packSize;
  }
  return { onHand: stock.usable + stock.quarantined, free, position, level, needsOrder, suggested };
}

/** A sensible policy from real use: average daily use over the lead time plus half as much again. */
export function suggestPolicy(usedMilli: number, days: number, leadTimeDays: number, precision: number) {
  if (usedMilli <= 0 || days <= 0) return null;
  const step = 10 ** (3 - precision);
  const up = (value: number) => Math.ceil(value / step) * step;
  const daily = usedMilli / days;
  const reorderLevel = up(daily * leadTimeDays * 1.5);
  return { reorderLevel, targetLevel: Math.max(up(daily * (leadTimeDays * 1.5 + 30)), reorderLevel + step) };
}

export const STOCK_TYPES = { consumable: "Consumable", spare: "Spare part", tool: "Tool / returnable" } as const;
export type StockType = keyof typeof STOCK_TYPES;
export const TRACEABILITY_MODES = { none: "Not tracked", lot: "Batch / lot", serial: "Serial number" } as const;
export type TraceabilityMode = keyof typeof TRACEABILITY_MODES;
export const LOCATION_TYPES = { store: "Store", room: "Room", cabinet: "Cabinet", shelf: "Shelf", bin: "Bin", vehicle: "Vehicle", other: "Other" } as const;
export const ADJUST_REASONS = {
  opening: "Opening balance",
  damage: "Damaged",
  loss: "Lost",
  found: "Found",
  correction: "Correction",
  supplier_return: "Sent back to supplier",
  disposal: "Disposed of",
} as const;

export const MOVEMENT_TYPES = {
  receipt: "Received",
  opening: "Opening balance",
  reserve: "Reserved",
  release: "Reservation released",
  issue: "Issued",
  consume: "Used",
  consume_reversal: "Use corrected",
  return: "Returned",
  custody_write_off: "Custody written off",
  transfer_out: "Transfer sent",
  transfer_in: "Transfer received",
  transfer_loss: "Lost in transit",
  quarantine: "Quarantined",
  quarantine_release: "Released from quarantine",
  adjustment: "Adjusted",
  stocktake: "Stocktake",
  revalue: "Cost corrected",
} as const;
export type MovementType = keyof typeof MOVEMENT_TYPES;

export const ORDER_STATUSES = {
  draft: "Draft",
  submitted: "Awaiting approval",
  approved: "Approved",
  ordered: "Ordered",
  part_received: "Part received",
  received: "Received",
  rejected: "Rejected",
  cancelled: "Cancelled",
  closed: "Closed",
} as const;
export type OrderStatus = keyof typeof ORDER_STATUSES;
export const OPEN_ORDER_STATUSES: OrderStatus[] = ["draft", "submitted", "approved", "ordered", "part_received"];

export const COUNT_STATUSES = {
  scheduled: "Scheduled",
  counting: "Counting",
  review: "Awaiting review",
  posted: "Posted",
  stale: "Recount needed",
  cancelled: "Cancelled",
} as const;

export const EXCEPTION_KINDS = {
  out_of_stock: "Out of stock",
  low_stock: "Low stock",
  job_shortage: "Job waiting for stock",
  ppm_shortage: "Planned maintenance at risk",
  inbound_overdue: "Delivery overdue",
  transfer_overdue: "Transfer overdue",
  aged_reservation: "Old reservation",
  custody_open: "Materials not returned",
  count_due: "Stocktake due",
  count_stale: "Recount needed",
  expired_reserved: "Expired stock is reserved",
  quarantine_open: "Stock in quarantine",
  reconciliation: "Ledger difference",
} as const;
export type ExceptionKind = keyof typeof EXCEPTION_KINDS;

export const STOCK_ACTIONS = {
  "inventory.view": "See stock",
  "inventory.cost.view": "See costs",
  "inventory.audit.view": "See the audit trail",
  "inventory.export": "Export and print reports",
  "inventory.manage_catalogue": "Manage items",
  "inventory.manage_locations": "Manage owners and stores",
  "inventory.policy.manage": "Set reorder levels",
  "inventory.receive": "Receive stock",
  "inventory.request_material": "Ask for materials on a job",
  "inventory.reserve": "Reserve stock",
  "inventory.issue": "Issue stock",
  "inventory.consume": "Record use",
  "inventory.return": "Return stock",
  "inventory.transfer.dispatch": "Send transfers",
  "inventory.transfer.receive": "Receive transfers",
  "inventory.adjust.request": "Request adjustments and quarantine",
  "inventory.adjust.approve": "Approve adjustments",
  "inventory.stocktake.count": "Count stock",
  "inventory.stocktake.approve": "Approve stocktakes",
  "inventory.replenish.request": "Raise stock orders",
  "inventory.replenish.approve": "Approve stock orders",
  "inventory.replenish.record_order": "Record placed orders",
} as const;
export type StockAction = keyof typeof STOCK_ACTIONS;
const ALL = Object.keys(STOCK_ACTIONS) as StockAction[];

/** The app's existing roles. Tenants never get any stock action, whatever is configured. */
export const STOCK_ROLES = {
  owner: "Owner",
  maintenance_admin: "Maintenance admin",
  clerk: "Block manager / clerk",
  compliance: "Compliance",
  contractor: "Contractor (own jobs only)",
} as const;
export type StockRole = keyof typeof STOCK_ROLES;

const STORE_WORK: StockAction[] = [
  "inventory.view", "inventory.export", "inventory.receive", "inventory.request_material", "inventory.reserve",
  "inventory.issue", "inventory.consume", "inventory.return", "inventory.transfer.dispatch", "inventory.transfer.receive",
  "inventory.adjust.request", "inventory.stocktake.count", "inventory.replenish.request", "inventory.replenish.record_order",
];
export const DEFAULT_ROLE_ACTIONS: Record<StockRole, StockAction[]> = {
  owner: ALL,
  maintenance_admin: [...STORE_WORK, "inventory.cost.view", "inventory.audit.view", "inventory.manage_catalogue", "inventory.manage_locations", "inventory.policy.manage"],
  clerk: [...STORE_WORK, "inventory.cost.view", "inventory.policy.manage"],
  compliance: ["inventory.view", "inventory.export", "inventory.audit.view"],
  contractor: ["inventory.request_material", "inventory.issue", "inventory.consume", "inventory.return"],
};
/** Contractors work through their own jobs, so they can never be given store-wide rights. */
const CONTRACTOR_MAX = new Set<StockAction>(DEFAULT_ROLE_ACTIONS.contractor);

export type StockSettings = {
  /** Replaces the default list for a role. The owner's list cannot be reduced. */
  roleActions: Partial<Record<StockRole, StockAction[]>>;
  /** Highest order total (pennies) a role may approve. Null = no limit. Absent = may not approve. */
  approvalLimits: Partial<Record<StockRole, number | null>>;
  /** Allow a person to approve their own order, adjustment or count (single-person businesses). */
  allowSelfApproval: boolean;
  /** Days between stocktakes of each stocking place. 0 = no reminders. */
  countEveryDays: number;
  /** Days before an unused reservation or unreturned material is flagged. */
  agedAfterDays: number;
  /** IVY prepares draft orders. Drafts always wait for a person. */
  ivyDrafts: boolean;
  /** People told about an urgent job without stock, in order. Empty = owners and maintenance admins. */
  escalationUserIds: string[];
  /** Show store access instructions to a contractor who has stock to collect. */
  contractorsSeeAccess: boolean;
};
export const DEFAULT_STOCK_SETTINGS: StockSettings = {
  roleActions: {},
  approvalLimits: { owner: null },
  allowSelfApproval: false,
  countEveryDays: 90,
  agedAfterDays: 14,
  ivyDrafts: true,
  escalationUserIds: [],
  contractorsSeeAccess: false,
};

export function actionsForRole(role: string | null | undefined, settings: Pick<StockSettings, "roleActions">): Set<StockAction> {
  if (!role || !(role in STOCK_ROLES)) return new Set();
  if (role === "owner") return new Set(ALL);
  const chosen = settings.roleActions[role as StockRole] ?? DEFAULT_ROLE_ACTIONS[role as StockRole];
  const known = chosen.filter((action) => action in STOCK_ACTIONS);
  return new Set(role === "contractor" ? known.filter((action) => CONTRACTOR_MAX.has(action)) : known);
}

export const REPORTS = {
  "stock-levels": "Stock levels",
  reorder: "Reorder and stockouts",
  shortages: "Job and planned maintenance shortages",
  usage: "Usage and material cost",
  movements: "Movements and custody",
  orders: "Orders and deliveries",
  counts: "Stocktake variances and adjustments",
  blocks: "Block summary",
} as const;
export type ReportKey = keyof typeof REPORTS;
