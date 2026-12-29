import { and, eq } from "drizzle-orm";
import { stockExceptions } from "@shared/stockSchema";
import { EXCEPTION_KINDS, type ExceptionKind } from "@shared/stock";
import { db } from "../../../db";
import { exceptionHref } from "../../../stock/events";
import type { MonitorCandidate } from "../../monitorService";
import { finding } from "../helpers";
import type { ScanContext } from "../types";

const ACTIONS: Record<ExceptionKind, string> = {
  out_of_stock: "Review the draft order, or transfer stock from another store of the same owner.",
  low_stock: "Review the draft order.",
  job_shortage: "Reserve stock for the job, or arrange a transfer or order.",
  ppm_shortage: "Order or move the materials before the visit.",
  inbound_overdue: "Ask the supplier for a new date.",
  transfer_overdue: "Record what arrived, or settle the difference.",
  aged_reservation: "Release it if the job no longer needs it.",
  custody_open: "Record what was used, returned or lost.",
  count_due: "Start a stocktake.",
  count_stale: "Count this store again.",
  expired_reserved: "Release the reservation and choose other stock.",
  quarantine_open: "Check the stock, then release it or write it off.",
  reconciliation: "Check the movement history and correct the difference.",
};

/** External Inventory works out its own warnings; IVY reports them and never recalculates them. */
export async function scanInventory(ctx: ScanContext): Promise<MonitorCandidate[]> {
  if (!ctx.modules.inventory) return [];
  const open = await db.select().from(stockExceptions).where(and(eq(stockExceptions.organizationId, ctx.organizationId), eq(stockExceptions.status, "open")));
  return open
    .filter((row) => row.severity === "urgent" || !row.snoozedUntil || row.snoozedUntil <= ctx.now)
    .map((row) =>
      finding({
        recordType: "stock_exception",
        recordId: row.id,
        alertKind: row.kind,
        module: "inventory",
        severity: row.severity,
        title: row.title,
        reason: row.detail || EXCEPTION_KINDS[row.kind as ExceptionKind],
        recommendedAction: ACTIONS[row.kind as ExceptionKind],
        href: exceptionHref(row),
        status: "open",
        dueAt: row.dueAt,
        blockId: row.blockId,
        assigneeUserId: row.assigneeUserId,
        updatedAt: row.refreshedAt,
      }),
    );
}
