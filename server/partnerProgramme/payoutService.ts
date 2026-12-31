import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import {
  commissionLedger,
  partners,
  payoutAllocations,
  payoutBatches,
  payoutItems,
  referralAttributions,
} from "@shared/partnerProgrammeSchema";
import { adminUsers, organizations, users } from "@shared/schema";
import { billingSubscriptions } from "@shared/billingCatalogSchema";
import { getActivePolicyVersion } from "./config";
import { writePartnerAudit } from "./audit";

export async function createDraftPayoutBatch(periodYm: string, adminId?: string) {
  const policy = await getActivePolicyVersion();
  const minPayout = policy?.minPayoutMinor ?? 2500;
  const currency = policy?.payoutCurrency ?? "GBP";

  const openRows = await db
    .select()
    .from(commissionLedger)
    .where(
      and(
        eq(commissionLedger.allocationStatus, "open"),
        eq(commissionLedger.currency, currency),
        eq(commissionLedger.payoutDueYm, periodYm),
      ),
    );

  const byPartner = new Map<string, typeof openRows>();
  for (const row of openRows) {
    const list = byPartner.get(row.partnerId) || [];
    list.push(row);
    byPartner.set(row.partnerId, list);
  }

  const [batch] = await db
    .insert(payoutBatches)
    .values({
      periodYm,
      currency,
      state: "DRAFT",
      createdByAdminId: adminId || null,
    })
    .returning();

  let total = 0;
  for (const [partnerId, rows] of byPartner) {
    const [partner] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
    if (!partner || partner.status !== "active" || partner.payoutHold || !partner.payoutVerified) {
      continue;
    }
    if (partner.currency !== "GBP" && currency === "GBP") continue;

    const net = rows.reduce((s, r) => s + r.commissionMinor, 0);
    if (net < minPayout) continue;

    const [item] = await db
      .insert(payoutItems)
      .values({
        batchId: batch.id,
        partnerId,
        netCommissionMinor: net,
        vatMinor: 0,
        grossMinor: net,
        paymentStatus: "ELIGIBLE",
      })
      .returning();

    for (const row of rows) {
      await db.insert(payoutAllocations).values({
        ledgerEntryId: row.id,
        payoutItemId: item.id,
        allocatedMinor: row.commissionMinor,
      });
      await db
        .update(commissionLedger)
        .set({ allocationStatus: "allocated" })
        .where(eq(commissionLedger.id, row.id));
    }
    total += net;
  }

  const [updated] = await db
    .update(payoutBatches)
    .set({ totalNetMinor: total })
    .where(eq(payoutBatches.id, batch.id))
    .returning();

  await writePartnerAudit({
    actorType: "admin",
    actorId: adminId,
    action: "payout_batch.created",
    entityType: "payout_batch",
    entityId: batch.id,
    after: updated,
  });

  return updated;
}

export async function submitBatchForReview(batchId: string, adminId: string) {
  const [batch] = await db.select().from(payoutBatches).where(eq(payoutBatches.id, batchId)).limit(1);
  if (!batch || batch.state !== "DRAFT") {
    const err: any = new Error("Batch must be DRAFT");
    err.status = 400;
    throw err;
  }
  const [updated] = await db
    .update(payoutBatches)
    .set({ state: "REVIEW", reviewedByAdminId: adminId })
    .where(eq(payoutBatches.id, batchId))
    .returning();
  return updated;
}

export async function approveBatch(batchId: string, adminId: string) {
  const [batch] = await db.select().from(payoutBatches).where(eq(payoutBatches.id, batchId)).limit(1);
  if (!batch || (batch.state !== "REVIEW" && batch.state !== "DRAFT")) {
    const err: any = new Error("Batch not approvable");
    err.status = 400;
    throw err;
  }
  if (batch.createdByAdminId && batch.createdByAdminId === adminId) {
    const err: any = new Error("Maker cannot approve their own batch");
    err.status = 403;
    err.code = "MAKER_CHECKER";
    throw err;
  }
  const [updated] = await db
    .update(payoutBatches)
    .set({ state: "APPROVED", approvedByAdminId: adminId, approvedAt: new Date() })
    .where(eq(payoutBatches.id, batchId))
    .returning();
  await db
    .update(payoutItems)
    .set({ paymentStatus: "APPROVED" })
    .where(eq(payoutItems.batchId, batchId));
  return updated;
}

const refuse = (status: number, message: string, code?: string) => Object.assign(new Error(message), { status, code });

/** Export marks RELEASED but not PAID. Only an approved batch can go to the bank; it can be exported again. */
export async function markBatchExported(batchId: string, checksum: string, adminId?: string) {
  const [updated] = await db
    .update(payoutBatches)
    .set({ state: "RELEASED", exportChecksum: checksum, releasedAt: new Date() })
    .where(and(eq(payoutBatches.id, batchId), inArray(payoutBatches.state, ["APPROVED", "RELEASED"])))
    .returning();
  if (!updated) throw refuse(409, "Another admin must approve this batch before it can be exported", "NOT_APPROVED");
  await db
    .update(payoutItems)
    .set({ paymentStatus: "IN_FLIGHT" })
    .where(and(eq(payoutItems.batchId, batchId), eq(payoutItems.paymentStatus, "APPROVED")));
  await writePartnerAudit({
    actorType: "admin",
    actorId: adminId,
    action: "payout_batch.exported",
    entityType: "payout_batch",
    entityId: batchId,
    after: { checksum },
  });
  return updated;
}

export async function confirmItemPaid(
  itemId: string,
  bankTransactionRef: string,
  adminId?: string,
) {
  const [item] = await db.select().from(payoutItems).where(eq(payoutItems.id, itemId)).limit(1);
  if (!item) {
    const err: any = new Error("Item not found");
    err.status = 404;
    throw err;
  }
  if (item.paymentStatus === "PAID") return item;
  if (item.paymentStatus !== "IN_FLIGHT") {
    throw refuse(409, "This batch must be approved and exported before a payment is confirmed", "NOT_APPROVED");
  }
  const [updated] = await db
    .update(payoutItems)
    .set({
      paymentStatus: "PAID",
      bankTransactionRef,
      paidAt: new Date(),
    })
    .where(eq(payoutItems.id, itemId))
    .returning();
  await writePartnerAudit({
    actorType: "admin",
    actorId: adminId,
    partnerId: item.partnerId,
    action: "payout_item.paid",
    entityType: "payout_item",
    entityId: itemId,
    after: { bankTransactionRef },
  });
  return updated;
}

export async function listBatches() {
  return db.select().from(payoutBatches).orderBy(sql`${payoutBatches.createdAt} desc`);
}

export async function listBatchItems(batchId: string) {
  return db.select().from(payoutItems).where(eq(payoutItems.batchId, batchId));
}

async function enrichCommissionPayoutRows(
  rows: (typeof commissionLedger.$inferSelect)[],
) {
  const partnerIds = [...new Set(rows.map((r) => r.partnerId))];
  const customerOrgIds = [
    ...new Set(rows.map((r) => r.customerOrganizationId).filter(Boolean)),
  ] as string[];

  const partnerRows =
    partnerIds.length === 0
      ? []
      : await db.select().from(partners).where(inArray(partners.id, partnerIds));
  const orgRows =
    customerOrgIds.length === 0
      ? []
      : await db.select().from(organizations).where(inArray(organizations.id, customerOrgIds));
  const approverIds = [...new Set(rows.map((r) => r.payoutApprovedByAdminId).filter(Boolean))] as string[];
  const approvers = approverIds.length
    ? await db
        .select({ id: adminUsers.id, firstName: adminUsers.firstName, lastName: adminUsers.lastName })
        .from(adminUsers)
        .where(inArray(adminUsers.id, approverIds))
    : [];
  const approverName = new Map(approvers.map((a) => [a.id, `${a.firstName} ${a.lastName}`.trim()]));
  const attrRows =
    customerOrgIds.length === 0
      ? []
      : await db
          .select()
          .from(referralAttributions)
          .where(inArray(referralAttributions.customerOrganizationId, customerOrgIds));
  const ownerIds = [...new Set(orgRows.map((o) => o.ownerId).filter(Boolean))] as string[];
  const ownerRows =
    ownerIds.length === 0
      ? []
      : await db.select().from(users).where(inArray(users.id, ownerIds));
  const subRows =
    customerOrgIds.length === 0
      ? []
      : await db
          .select()
          .from(billingSubscriptions)
          .where(inArray(billingSubscriptions.organizationId, customerOrgIds));

  const partnerById = new Map(partnerRows.map((p) => [p.id, p]));
  const orgById = new Map(orgRows.map((o) => [o.id, o]));
  const attrByOrgId = new Map(attrRows.map((a) => [a.customerOrganizationId, a]));
  const ownerById = new Map(ownerRows.map((u) => [u.id, u]));
  const subByOrgId = new Map(subRows.map((s) => [s.organizationId, s]));

  return rows.map((row) => {
    const partner = partnerById.get(row.partnerId);
    const org = orgById.get(row.customerOrganizationId);
    const attr = attrByOrgId.get(row.customerOrganizationId);
    const owner = org?.ownerId ? ownerById.get(org.ownerId) : null;
    const sub = subByOrgId.get(row.customerOrganizationId);
    const customerName =
      (org?.name && org.name.trim()) ||
      (org?.brandingName && org.brandingName.trim()) ||
      null;
    const contactName = owner
      ? [owner.firstName, owner.lastName]
          .map((p) => (p || "").trim())
          .filter(Boolean)
          .join(" ") || null
      : null;
    const planCode =
      sub?.planCode && sub.planCode !== "pending" ? sub.planCode : null;

    return {
      ...row,
      payoutApprovedByName: approverName.get(row.payoutApprovedByAdminId ?? "") ?? null,
      customerOrganizationName: customerName,
      customerContactName: contactName,
      customerContactEmail: owner?.email || null,
      customerPlanCode: planCode,
      customerSubscriptionStatus: sub?.status || null,
      referralRegisteredAt: attr?.registeredAt || null,
      partner: partner
        ? {
            id: partner.id,
            legalName: partner.legalName,
            email: partner.email,
            publicCode: partner.publicCode,
            status: partner.status,
            payoutVerified: partner.payoutVerified,
            payoutHold: partner.payoutHold,
            bankDetailsJson: partner.bankDetailsJson
              ? {
                  accountName: partner.bankDetailsJson.accountName,
                  accountLast4: partner.bankDetailsJson.accountLast4,
                  sortCodeLast4: partner.bankDetailsJson.sortCodeLast4,
                }
              : null,
          }
        : null,
    };
  });
}

/** Pending commission rows waiting for a simple admin mark-as-paid. */
export async function listPendingCommissionPayouts() {
  const rows = await db
    .select()
    .from(commissionLedger)
    .where(inArray(commissionLedger.allocationStatus, ["open", "held"]))
    .orderBy(sql`${commissionLedger.createdAt} desc`)
    .limit(500);

  return enrichCommissionPayoutRows(rows);
}

/** Paid commission rows for the admin Done payouts tab. */
export async function listPaidCommissionPayouts() {
  const rows = await db
    .select()
    .from(commissionLedger)
    .where(eq(commissionLedger.allocationStatus, "paid"))
    .orderBy(desc(commissionLedger.paidAt), sql`${commissionLedger.createdAt} desc`)
    .limit(500);

  return enrichCommissionPayoutRows(rows);
}

const UNPAID = ["open", "held"];

/** First of the two people. Whoever approves cannot also mark it as paid. */
export async function approveLedgerEntry(ledgerEntryId: string, adminId: string) {
  const [approved] = await db
    .update(commissionLedger)
    .set({ payoutApprovedByAdminId: adminId, payoutApprovedAt: new Date() })
    .where(
      and(
        eq(commissionLedger.id, ledgerEntryId),
        inArray(commissionLedger.allocationStatus, UNPAID),
        isNull(commissionLedger.payoutApprovedByAdminId),
      ),
    )
    .returning();
  if (!approved) throw refuse(409, "This commission is already approved, paid or in a payout batch");
  await writePartnerAudit({
    actorType: "admin",
    actorId: adminId,
    partnerId: approved.partnerId,
    action: "commission.approved",
    entityType: "commission_ledger",
    entityId: ledgerEntryId,
    after: { commissionMinor: approved.commissionMinor },
  });
  return approved;
}

export async function markLedgerEntryPaid(
  ledgerEntryId: string,
  input: { proofUrl?: string | null; comment?: string | null },
  adminId: string,
) {
  const [before] = await db
    .select()
    .from(commissionLedger)
    .where(eq(commissionLedger.id, ledgerEntryId))
    .limit(1);
  if (!before) {
    const err: any = new Error("Commission entry not found");
    err.status = 404;
    throw err;
  }
  if (before.allocationStatus === "paid") {
    return before;
  }
  if (before.allocationStatus !== "open" && before.allocationStatus !== "held") {
    const err: any = new Error("Only open or held commission can be marked paid");
    err.status = 400;
    throw err;
  }

  if (!before.payoutApprovedByAdminId) {
    throw refuse(409, "Another admin must approve this commission before it can be marked as paid", "NOT_APPROVED");
  }
  if (before.payoutApprovedByAdminId === adminId) {
    throw refuse(403, "You approved this commission, so a different admin must mark it as paid", "MAKER_CHECKER");
  }

  const comment = String(input.comment || "").trim();
  const proofUrl = String(input.proofUrl || "").trim() || null;

  const [updated] = await db
    .update(commissionLedger)
    .set({
      allocationStatus: "paid",
      payoutProofUrl: proofUrl,
      payoutComment: comment || null,
      paidAt: new Date(),
      paidByAdminId: adminId,
    })
    .where(and(eq(commissionLedger.id, ledgerEntryId), inArray(commissionLedger.allocationStatus, UNPAID)))
    .returning();
  if (!updated) throw refuse(409, "This commission was changed by someone else. Reload and try again");

  await writePartnerAudit({
    actorType: "admin",
    actorId: adminId,
    partnerId: before.partnerId,
    action: "commission.marked_paid",
    entityType: "commission_ledger",
    entityId: ledgerEntryId,
    before,
    after: updated,
  });

  return updated;
}
