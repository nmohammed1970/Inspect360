import { and, eq, inArray } from "drizzle-orm";
import { db } from "../../../db";
import {
  assetInventory,
  maintenanceInvoices,
  maintenanceQuotes,
} from "@shared/schema";
import {
  arrearsCases,
  bankTransactions,
  rentAccounts,
  rentCharges,
  rentReceipts,
} from "@shared/rentSchema";
import { listOverdueRentPeriodsForOrganization } from "../../../propertyFinanceService";
import type { MonitorCandidate } from "../../monitorService";
import { asDate, daysBetween, expirySeverity, finding, propertyLabel, startOfDay } from "../helpers";
import type { ScanContext } from "../types";

export async function scanQuotesAndInvoices(ctx: ScanContext): Promise<MonitorCandidate[]> {
  if (!ctx.modules.maintenance) return [];
  const out: MonitorCandidate[] = [];
  const quotes = await db
    .select()
    .from(maintenanceQuotes)
    .where(eq(maintenanceQuotes.organizationId, ctx.organizationId));

  for (const quote of quotes) {
    const href = `/work-orders/${quote.workOrderId}/quotes/${quote.id}`;
    const place = propertyLabel(ctx, quote.propertyId);
    const base = {
      recordType: "quote",
      recordId: quote.id,
      module: "finance" as const,
      href,
      status: quote.status,
      relatedLabel: `${quote.quoteReference} · ${place}`,
      propertyId: quote.propertyId,
      blockId: quote.blockId,
      dueAt: quote.validUntil,
      updatedAt: quote.updatedAt,
    };
    if (quote.status === "sent" || quote.status === "customer_changes_requested") {
      out.push(finding({
        ...base,
        alertKind: "quote_awaiting_approval",
        severity: "medium",
        title: `Quote awaiting decision · ${quote.quoteReference}`,
        reason: `Quote ${quote.quoteReference} at ${place} is ${quote.status.replaceAll("_", " ")}.`,
        recommendedAction: "Review the quote and record the decision.",
      }));
    }
    const until = asDate(quote.validUntil) || asDate(quote.expiresAt);
    if (until && until < ctx.now && !["accepted", "converted", "cancelled", "superseded"].includes(quote.status)) {
      out.push(finding({
        ...base,
        alertKind: "quote_expired",
        severity: "medium",
        title: `Quote expired · ${quote.quoteReference}`,
        reason: `Quote ${quote.quoteReference} passed its validity date.`,
        recommendedAction: "Issue a revised quote or close the expired one.",
        windowKey: "overdue",
      }));
    }
  }

  const invoices = await db
    .select()
    .from(maintenanceInvoices)
    .where(eq(maintenanceInvoices.organizationId, ctx.organizationId));
  for (const invoice of invoices) {
    if (invoice.status === "void") continue;
    const href = `/work-orders/${invoice.workOrderId}/invoices/${invoice.id}`;
    const place = propertyLabel(ctx, invoice.propertyId);
    const due = asDate(invoice.dueAt);
    if (invoice.status === "draft") {
      out.push(finding({
        recordType: "invoice",
        recordId: invoice.id,
        alertKind: "draft_unsent",
        module: "finance",
        severity: "low",
        title: `Draft invoice · ${invoice.invoiceReference}`,
        reason: `Invoice ${invoice.invoiceReference} at ${place} has not been sent.`,
        recommendedAction: "Review and send the invoice.",
        href,
        status: invoice.status,
        relatedLabel: place,
        propertyId: invoice.propertyId,
        blockId: invoice.blockId,
        updatedAt: invoice.updatedAt,
      }));
    }
    if (invoice.status === "sent" && invoice.paymentStatus !== "paid") {
      const overdue = !!due && due < ctx.now;
      out.push(finding({
        recordType: "invoice",
        recordId: invoice.id,
        alertKind: overdue ? "invoice_overdue" : "invoice_unpaid",
        module: "finance",
        severity: overdue ? "high" : "medium",
        title: `${overdue ? "Overdue" : "Unpaid"} invoice · ${invoice.invoiceReference}`,
        reason: `Invoice ${invoice.invoiceReference} at ${place} is ${invoice.paymentStatus.replaceAll("_", " ")}.`,
        recommendedAction: "Chase payment or record the receipt.",
        href,
        status: invoice.paymentStatus,
        relatedLabel: place,
        dueAt: due,
        propertyId: invoice.propertyId,
        blockId: invoice.blockId,
        windowKey: overdue ? "overdue" : "immediate",
        updatedAt: invoice.updatedAt,
      }));
    }
  }
  return out;
}

export async function scanRent(ctx: ScanContext): Promise<MonitorCandidate[]> {
  if (!ctx.modules.rentals) return [];
  const out: MonitorCandidate[] = [];
  const accounts = await db
    .select()
    .from(rentAccounts)
    .where(eq(rentAccounts.organizationId, ctx.organizationId));

  if (accounts.length > 0) {
    const charges = await db
      .select()
      .from(rentCharges)
      .where(and(
        eq(rentCharges.organizationId, ctx.organizationId),
        inArray(rentCharges.status, ["due", "part_paid", "overdue", "scheduled"]),
      ));
    const accountById = new Map(accounts.map((row) => [row.id, row]));
    const lateByAccount = new Map<string, number>();

    for (const charge of charges) {
      const account = accountById.get(charge.accountId);
      if (!account) continue;
      const due = asDate(charge.dueDate);
      const outstanding = Math.max(0, charge.amountMinor - charge.allocatedMinor);
      if (outstanding <= 0) continue;
      const place = propertyLabel(ctx, account.propertyId);
      const days = due ? daysBetween(startOfDay(due), startOfDay(ctx.now)) : 0;
      const overdue = charge.status === "overdue" || (!!due && due < ctx.now);
      if (overdue) lateByAccount.set(account.id, (lateByAccount.get(account.id) || 0) + 1);
      const upcoming = !overdue && !!due && daysBetween(startOfDay(ctx.now), startOfDay(due)) <= 7;
      if (!overdue && charge.status !== "part_paid" && !upcoming) continue;
      out.push(finding({
        recordType: "rent_charge",
        recordId: charge.id,
        alertKind: overdue ? "rent_overdue" : charge.status === "part_paid" ? "rent_partial" : "rent_upcoming",
        module: "rent",
        severity: overdue && days >= 14 ? "urgent" : overdue ? "high" : "medium",
        title: overdue ? `Overdue rent at ${place}` : charge.status === "part_paid" ? `Part-paid rent at ${place}` : `Rent due soon at ${place}`,
        reason: overdue
          ? `Rent at ${place} is ${days} day${days === 1 ? "" : "s"} overdue.`
          : `Rent at ${place} is ${charge.status.replaceAll("_", " ")}.`,
        recommendedAction: overdue ? "Chase the outstanding balance." : "Confirm the payment is collected.",
        href: `/rent?accountId=${account.id}&chargeId=${charge.id}`,
        status: charge.status,
        relatedLabel: place,
        dueAt: due,
        propertyId: account.propertyId,
        blockId: ctx.propertyBlock.get(account.propertyId) ?? null,
        windowKey: overdue ? "overdue" : "upcoming",
        updatedAt: charge.updatedAt,
      }));
    }

    for (const [accountId, count] of lateByAccount) {
      if (count < 2) continue;
      const account = accountById.get(accountId);
      if (!account) continue;
      out.push(finding({
        recordType: "rent_account",
        recordId: account.id,
        alertKind: "repeated_late",
        module: "rent",
        severity: "high",
        title: `Repeated late rent at ${propertyLabel(ctx, account.propertyId)}`,
        reason: `${count} rent charges on this account are overdue.`,
        recommendedAction: "Review the arrears case and contact the tenant.",
        href: `/rent?accountId=${account.id}`,
        status: "overdue",
        relatedLabel: propertyLabel(ctx, account.propertyId),
        propertyId: account.propertyId,
        blockId: ctx.propertyBlock.get(account.propertyId) ?? null,
      }));
    }

    const cases = await db
      .select()
      .from(arrearsCases)
      .where(eq(arrearsCases.organizationId, ctx.organizationId));
    for (const row of cases) {
      if (row.status === "resolved") continue;
      const account = accountById.get(row.accountId);
      const place = propertyLabel(ctx, account?.propertyId);
      out.push(finding({
        recordType: "arrears_case",
        recordId: row.id,
        alertKind: "arrears_open",
        module: "rent",
        severity: row.status === "escalated" || row.status === "disputed" ? "high" : "medium",
        title: `Arrears case at ${place}`,
        reason: `The arrears case is ${row.status.replaceAll("_", " ")}.`,
        recommendedAction: "Open the arrears case and take the next collection action.",
        href: `/rent?tab=arrears&caseId=${row.id}&accountId=${row.accountId}`,
        status: row.status,
        relatedLabel: place,
        dueAt: row.nextActionAt || row.oldestDueDate,
        propertyId: account?.propertyId ?? null,
        blockId: account?.propertyId ? ctx.propertyBlock.get(account.propertyId) ?? null : null,
        assigneeUserId: row.assignedTo,
        updatedAt: row.updatedAt,
      }));
    }

    const unmatched = await db
      .select()
      .from(bankTransactions)
      .where(and(
        eq(bankTransactions.organizationId, ctx.organizationId),
        eq(bankTransactions.matchState, "unmatched"),
      ));
    for (const row of unmatched) {
      out.push(finding({
        recordType: "bank_transaction",
        recordId: row.id,
        alertKind: "unmatched_receipt",
        module: "rent",
        severity: "medium",
        title: "Unmatched bank receipt",
        reason: `A bank transaction${row.reference ? ` (${row.reference})` : ""} is not matched to a rent account.`,
        recommendedAction: "Reconcile the receipt against the correct tenancy.",
        href: `/rent?tab=reconciliation&txId=${row.id}`,
        status: row.matchState,
        relatedLabel: row.counterparty || row.reference || "Bank receipt",
        dueAt: row.valueDate,
        updatedAt: row.updatedAt,
      }));
    }

    const receipts = await db
      .select()
      .from(rentReceipts)
      .where(and(
        eq(rentReceipts.organizationId, ctx.organizationId),
        inArray(rentReceipts.status, ["pending", "failed"]),
      ));
    for (const row of receipts) {
      const account = row.accountId ? accountById.get(row.accountId) : null;
      const place = propertyLabel(ctx, account?.propertyId);
      out.push(finding({
        recordType: "rent_receipt",
        recordId: row.id,
        alertKind: row.status === "failed" ? "receipt_failed" : "receipt_pending",
        module: "rent",
        severity: row.status === "failed" ? "high" : "medium",
        title: row.status === "failed" ? `Failed rent receipt at ${place}` : `Pending rent receipt at ${place}`,
        reason: `A rent receipt is ${row.status}.`,
        recommendedAction: row.status === "failed" ? "Retry or replace the failed receipt." : "Confirm or reconcile the pending receipt.",
        href: row.accountId
          ? `/rent?tab=payments&receiptId=${row.id}&accountId=${row.accountId}`
          : `/rent?tab=payments&receiptId=${row.id}`,
        status: row.status,
        relatedLabel: place,
        propertyId: account?.propertyId ?? null,
        blockId: account?.propertyId ? ctx.propertyBlock.get(account.propertyId) ?? null : null,
        updatedAt: row.updatedAt,
      }));
    }
    return out;
  }

  const legacy = await listOverdueRentPeriodsForOrganization(ctx.organizationId);
  for (const row of legacy) {
    const place = propertyLabel(ctx, row.propertyId);
    out.push(finding({
      recordType: "rent_period",
      recordId: String(row.id),
      alertKind: "rent_arrears",
      module: "rent",
      severity: Number(row.daysOverdue) >= 14 ? "urgent" : "high",
      title: `Rent arrears · ${row.tenantName || place}`,
      reason: `${row.amountOutstanding} is overdue by ${row.daysOverdue} days at ${place}.`,
      recommendedAction: "Chase the outstanding rent.",
      href: row.propertyId ? `/properties/${row.propertyId}` : "/rent",
      status: "overdue",
      relatedLabel: place,
      dueAt: row.dueDate ? new Date(row.dueDate) : null,
      propertyId: row.propertyId ?? null,
      blockId: row.propertyId ? ctx.propertyBlock.get(row.propertyId) ?? null : null,
      windowKey: "overdue",
    }));
  }
  return out;
}

export async function scanAssets(ctx: ScanContext): Promise<MonitorCandidate[]> {
  const rows = await db
    .select()
    .from(assetInventory)
    .where(eq(assetInventory.organizationId, ctx.organizationId));
  const out: MonitorCandidate[] = [];
  for (const row of rows) {
    if (row.assetStatus === "retired") continue;
    const place = propertyLabel(ctx, row.propertyId);
    const href = `/asset-inventory?assetId=${row.id}`;
    const base = {
      recordType: "asset",
      recordId: row.id,
      module: "assets" as const,
      href,
      status: row.condition,
      relatedLabel: `${row.name} · ${place}`,
      propertyId: row.propertyId,
      blockId: row.blockId || (row.propertyId ? ctx.propertyBlock.get(row.propertyId) : null),
      updatedAt: row.lastMaintenanceDate,
    };
    const next = asDate(row.nextMaintenanceDate);
    if (next) {
      const days = daysBetween(startOfDay(ctx.now), startOfDay(next));
      if (days < 0) {
        out.push(finding({
          ...base,
          alertKind: "maintenance_overdue",
          severity: "high",
          title: `Asset maintenance overdue: ${row.name}`,
          reason: `${row.name} at ${place} is past its next maintenance date.`,
          recommendedAction: "Book the overdue service.",
          dueAt: next,
          windowKey: "overdue",
        }));
      } else if (days <= 30) {
        out.push(finding({
          ...base,
          alertKind: "maintenance_due",
          severity: days <= 7 ? "high" : "medium",
          title: `Asset service due: ${row.name}`,
          reason: `${row.name} at ${place} is due for service in ${days} days.`,
          recommendedAction: "Schedule the upcoming service.",
          dueAt: next,
          windowKey: "upcoming",
        }));
      }
    }
    if (row.condition === "poor" || row.condition === "needs_replacement") {
      out.push(finding({
        ...base,
        alertKind: row.condition,
        severity: row.condition === "needs_replacement" ? "high" : "medium",
        title: `${row.condition === "needs_replacement" ? "Replace" : "Poor condition"}: ${row.name}`,
        reason: `${row.name} at ${place} is marked ${row.condition.replaceAll("_", " ")}.`,
        recommendedAction: row.condition === "needs_replacement" ? "Arrange replacement." : "Inspect and repair the asset.",
      }));
    }
    const warranty = asDate(row.warrantyExpiryDate);
    if (warranty) {
      const days = daysBetween(startOfDay(ctx.now), startOfDay(warranty));
      if (days <= 30) {
        out.push(finding({
          ...base,
          alertKind: days < 0 ? "warranty_expired" : "warranty_expiring",
          severity: expirySeverity(days),
          title: `${days < 0 ? "Warranty expired" : "Warranty expiring"}: ${row.name}`,
          reason: days < 0
            ? `The warranty for ${row.name} has expired.`
            : `The warranty for ${row.name} expires in ${days} days.`,
          recommendedAction: "Review cover before the next repair.",
          dueAt: warranty,
        }));
      }
    }
    if (row.riskLevel === "high" || row.riskLevel === "critical") {
      out.push(finding({
        ...base,
        alertKind: "high_risk",
        severity: row.riskLevel === "critical" ? "urgent" : "high",
        title: `High-risk asset: ${row.name}`,
        reason: `${row.name} at ${place} is marked ${row.riskLevel} risk.`,
        recommendedAction: "Review the asset risk and outstanding actions.",
      }));
    }
    if (!row.propertyId && !row.blockId && !row.locationId && !String(row.location || "").trim()) {
      out.push(finding({
        ...base,
        alertKind: "missing_location",
        severity: "low",
        title: `Asset has no location: ${row.name}`,
        reason: `${row.name} is not assigned to a property, block, or location.`,
        recommendedAction: "Assign the asset to a location.",
      }));
    }
    if (!String(row.category || "").trim()) {
      out.push(finding({
        ...base,
        alertKind: "incomplete",
        severity: "low",
        title: `Incomplete asset record: ${row.name}`,
        reason: `${row.name} is missing a category.`,
        recommendedAction: "Complete the asset record.",
      }));
    }
  }
  return out;
}
