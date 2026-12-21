import type { MonitorCandidate } from "../monitorService";
import { safeScan } from "./helpers";
import { loadScanContext } from "./scanContext";
import { scanBlockManagement } from "./rules/blockManagement";
import { scanCommunications, scanHmo, scanMessages } from "./rules/commsHmo";
import { scanAssets, scanQuotesAndInvoices, scanRent } from "./rules/financeAssets";
import { scanManagement } from "./rules/management";
import { scanCompliance } from "./rules/compliance";
import { scanInspections, scanMaintenance, scanWorkOrders } from "./rules/operations";
import { scanComparisons, scanPortfolio } from "./rules/portfolio";

/**
 * Assist Inventory is not applicable: this codebase has no stock, reorder,
 * or inventory-request model. Do not emit stock alerts.
 */
export async function collectRegistryCandidates(
  organizationId: string,
): Promise<MonitorCandidate[]> {
  const ctx = await loadScanContext(organizationId);
  const batches = await Promise.all([
    safeScan("maintenance", () => scanMaintenance(ctx)),
    safeScan("work_orders", () => scanWorkOrders(ctx)),
    safeScan("inspections", () => scanInspections(ctx)),
    safeScan("compliance", () => scanCompliance(ctx)),
    safeScan("portfolio", () => scanPortfolio(ctx)),
    safeScan("comparisons", () => scanComparisons(ctx)),
    safeScan("quotes_invoices", () => scanQuotesAndInvoices(ctx)),
    safeScan("rent", () => scanRent(ctx)),
    safeScan("assets", () => scanAssets(ctx)),
    safeScan("communications", () => scanCommunications(ctx)),
    safeScan("messages", () => scanMessages(ctx)),
    safeScan("hmo", () => scanHmo(ctx)),
    safeScan("block_management", () => scanBlockManagement(ctx)),
    safeScan("management", () => scanManagement(ctx)),
  ]);
  return batches.flat();
}
