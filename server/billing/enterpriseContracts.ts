import { randomInt } from "node:crypto";
import { and, desc, eq, inArray, max, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import {
  billingQuotes,
  enterpriseContracts,
  type EnterpriseContract,
} from "@shared/billingCatalogSchema";
import { ENTERPRISE_MIN_UNITS, MAX_UNIT_INPUT, type BillingCycle } from "@shared/managedUnitPricing";
import { organizations } from "@shared/schema";
import { addBillingMonthsUtc, billingNowUtc } from "@shared/billingClock";
import { getUncachableStripeClient } from "../stripeClient";
import { countPricingAdmins } from "./adminPermissions";
import { BillingError } from "./billingErrors";
import { raiseBillingException } from "./billingExceptions";
import { getCostAssumptions, type CostAssumptions } from "./costEvents";
import { advanceEnquiry } from "./enterpriseEnquiries";
import { assertChangeable, openCheckoutForQuote, settleQuote, startImmediateChange } from "./managedUnitQuotes";
import { createManagedPrice, quotePriceKey } from "./managedUnitStripe";
import { hasLiveSubscription, loadSubscription, syncManagedSubscription, updateQuote } from "./managedUnitSubscription";
import { withOrgBillingLock } from "./orgLock";
import { alertOwners } from "./ownerAlerts";
import { getActivePricing, getContract } from "./pricingVersions";
import * as catalog from "./catalogService";

/**
 * CONFIDENTIAL negotiating targets for authorised pricing staff. Indicative only: never applied
 * automatically, and never returned by a public or customer endpoint.
 */
const SALES_GUIDE = [
  { units: 1000, monthlyMinor: 220_000 },
  { units: 2000, monthlyMinor: 370_000 },
  { units: 3000, monthlyMinor: 520_000 },
  { units: 5000, monthlyMinor: 820_000 },
  { units: 10000, monthlyMinor: 1_495_000 },
];
export const getSalesGuide = () => SALES_GUIDE;

const contractSchema = z
  .object({
    capacity: z.number().int().min(ENTERPRISE_MIN_UNITS, `Enterprise contracts start at ${ENTERPRISE_MIN_UNITS} units`).max(MAX_UNIT_INPUT),
    cycle: z.enum(["monthly", "yearly"]),
    amountMinor: z.number().int().min(100, "Enter a price").max(99_999_999),
    inspectionsPerUnitPerYear: z
      .number()
      .int()
      .min(0)
      .max(1000)
      .refine((n) => n % 4 === 0, "Inspections per unit per year must divide by 4"),
    smsPerUnitPerMonth: z.number().int().min(0).max(1000),
    paymentTerms: z.enum(["card", "invoice"]),
    invoiceDueDays: z.number().int().min(1).max(90).optional().nullable(),
    termMonths: z.number().int().min(1).max(120),
    customerNotes: z.string().trim().max(4000).optional().nullable(),
    internalNotes: z.string().trim().max(4000).optional().nullable(),
    validUntil: z.coerce.date().optional().nullable(),
  })
  .refine((c) => c.paymentTerms === "card" || c.invoiceDueDays, {
    path: ["invoiceDueDays"],
    message: "Enter the number of days to pay",
  });

function parseTerms(body: unknown) {
  const parsed = contractSchema.safeParse(body);
  if (!parsed.success) {
    throw new BillingError(400, parsed.error.issues[0].message, "INVALID_CONTRACT", {
      fields: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])),
    });
  }
  return { ...parsed.data, invoiceDueDays: parsed.data.paymentTerms === "invoice" ? parsed.data.invoiceDueDays : null };
}

/** Yearly economics if the customer uses their whole allowance. */
export function estimateContractMargin(
  terms: Pick<EnterpriseContract, "capacity" | "cycle" | "amountMinor" | "inspectionsPerUnitPerYear" | "smsPerUnitPerMonth">,
  costs: CostAssumptions,
) {
  const revenueMinor = terms.amountMinor * (terms.cycle === "yearly" ? 1 : 12);
  const costMinor = Math.round(
    (terms.capacity *
      (terms.smsPerUnitPerMonth * 12 * costs.smsSegmentMicros +
        terms.inspectionsPerUnitPerYear * costs.aiReportMicros +
        12 * costs.platformUnitMonthMicros)) /
      10_000,
  );
  const marginPercent = Math.round(((revenueMinor - costMinor) / revenueMinor) * 1000) / 10;
  return { revenueMinor, costMinor, marginPercent, belowTarget: marginPercent < costs.targetMarginPercent };
}

async function audit(contract: EnterpriseContract, action: string, actorType: "admin" | "user", actorId: string, before?: unknown) {
  await catalog.writeBillingAudit({
    actorType,
    actorId,
    organizationId: contract.organizationId,
    action: `enterprise_contract.${action}`,
    entityType: "enterprise_contract",
    entityId: contract.id,
    before,
    after: contract,
  });
}

export async function createContract(input: {
  organizationId: unknown;
  enquiryId?: unknown;
  terms: unknown;
  actorId: string;
}) {
  const terms = parseTerms(input.terms);
  const [org] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, String(input.organizationId || "")))
    .limit(1);
  if (!org) throw new BillingError(404, "Choose the customer's organisation");
  const [row] = await db
    .insert(enterpriseContracts)
    .values({
      ...terms,
      organizationId: org.id,
      enquiryId: typeof input.enquiryId === "string" ? input.enquiryId : null,
      reference: `ENT-${Date.now().toString(36).toUpperCase()}${randomInt(1000).toString().padStart(3, "0")}`,
      createdBy: input.actorId,
    })
    .returning();
  await audit(row, "created", "admin", input.actorId);
  return row;
}

async function lockContract(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], id: string) {
  const [row] = await tx.select().from(enterpriseContracts).where(eq(enterpriseContracts.id, id)).for("update");
  if (!row) throw new BillingError(404, "Contract not found");
  return row;
}

/** Drafts are edited in place. Anything already approved or sent becomes a new version. */
export async function reviseContract(input: { id: string; terms: unknown; actorId: string }) {
  const terms = parseTerms(input.terms);
  const { row, before } = await db.transaction(async (tx) => {
    const current = await lockContract(tx, input.id);
    if (current.status === "draft") {
      const [updated] = await tx
        .update(enterpriseContracts)
        .set({ ...terms, updatedAt: new Date() })
        .where(eq(enterpriseContracts.id, current.id))
        .returning();
      return { row: updated, before: current };
    }
    const [{ version }] = await tx
      .select({ version: max(enterpriseContracts.version) })
      .from(enterpriseContracts)
      .where(eq(enterpriseContracts.reference, current.reference));
    const [created] = await tx
      .insert(enterpriseContracts)
      .values({
        ...terms,
        reference: current.reference,
        version: (version || current.version) + 1,
        organizationId: current.organizationId,
        enquiryId: current.enquiryId,
        createdBy: input.actorId,
      })
      .returning();
    return { row: created, before: current };
  });
  await audit(row, "revised", "admin", input.actorId, before);
  return row;
}

async function moveContract(
  id: string,
  from: string[],
  set: Partial<typeof enterpriseContracts.$inferInsert>,
  check?: (contract: EnterpriseContract) => Promise<void> | void,
) {
  return db.transaction(async (tx) => {
    const current = await lockContract(tx, id);
    if (!from.includes(current.status)) {
      throw new BillingError(409, `This contract is ${current.status}, so that is no longer possible`);
    }
    await check?.(current);
    const [row] = await tx
      .update(enterpriseContracts)
      .set({ ...set, updatedAt: new Date() })
      .where(eq(enterpriseContracts.id, id))
      .returning();
    return row;
  });
}

export async function approveContract(id: string, actorId: string) {
  const needsSecondPerson = (await countPricingAdmins()) > 1;
  const row = await moveContract(id, ["draft"], { status: "approved", approvedBy: actorId, approvedAt: new Date() }, (c) => {
    if (needsSecondPerson && c.createdBy === actorId) {
      throw new BillingError(403, "Another pricing administrator must approve a contract you created", "SECOND_APPROVER");
    }
  });
  await audit(row, "approved", "admin", actorId);
  return row;
}

export async function sendContract(id: string, actorId: string) {
  const row = await moveContract(id, ["approved"], { status: "sent", sentAt: new Date() }, (c) => {
    if (c.validUntil && c.validUntil <= billingNowUtc()) throw new BillingError(409, "This contract offer has expired");
  });
  await db
    .update(enterpriseContracts)
    .set({ status: "withdrawn", updatedAt: new Date() })
    .where(
      and(
        eq(enterpriseContracts.organizationId, row.organizationId),
        ne(enterpriseContracts.id, row.id),
        inArray(enterpriseContracts.status, ["approved", "sent"]),
      ),
    );
  await audit(row, "sent", "admin", actorId);
  await advanceEnquiry(row.enquiryId, "proposal_sent", actorId);
  await alertOwners(row.organizationId, {
    type: `enterprise_offer:${row.id}`,
    title: "Your enterprise offer is ready",
    message: `Review offer ${row.reference} for ${row.capacity.toLocaleString("en-GB")} units in Billing.`,
  });
  return row;
}

export async function withdrawContract(id: string, actorId: string) {
  const row = await moveContract(id, ["draft", "approved", "sent"], { status: "withdrawn" });
  await audit(row, "withdrawn", "admin", actorId);
  return row;
}

export async function listContracts() {
  const costs = await getCostAssumptions();
  const rows = await db
    .select({ contract: enterpriseContracts, organizationName: organizations.name })
    .from(enterpriseContracts)
    .leftJoin(organizations, eq(organizations.id, enterpriseContracts.organizationId))
    .orderBy(desc(enterpriseContracts.createdAt))
    .limit(200);
  return rows.map(({ contract, organizationName }) => ({
    ...contract,
    organizationName,
    margin: estimateContractMargin(contract, costs),
  }));
}

/** The offer waiting for this customer, without anything written for internal eyes. */
export async function getOfferForCustomer(organizationId: string) {
  const [row] = await db
    .select()
    .from(enterpriseContracts)
    .where(and(eq(enterpriseContracts.organizationId, organizationId), inArray(enterpriseContracts.status, ["sent", "accepted"])))
    .orderBy(desc(enterpriseContracts.sentAt))
    .limit(1);
  if (!row || (row.status === "sent" && row.validUntil && row.validUntil <= billingNowUtc())) return null;
  return {
    id: row.id,
    reference: row.reference,
    version: row.version,
    status: row.status,
    capacity: row.capacity,
    cycle: row.cycle,
    amountMinor: row.amountMinor,
    inspectionsPerUnitPerYear: row.inspectionsPerUnitPerYear,
    smsPerUnitPerMonth: row.smsPerUnitPerMonth,
    paymentTerms: row.paymentTerms,
    invoiceDueDays: row.invoiceDueDays,
    termMonths: row.termMonths,
    customerNotes: row.customerNotes,
    validUntil: row.validUntil,
  };
}

async function loadCustomerContract(organizationId: string, id: string) {
  const contract = await getContract(id);
  if (!contract || contract.organizationId !== organizationId) throw new BillingError(404, "Offer not found");
  return contract;
}

export async function declineOffer(input: { organizationId: string; contractId: string; actorId: string }) {
  await loadCustomerContract(input.organizationId, input.contractId);
  const row = await moveContract(input.contractId, ["sent"], { status: "rejected" });
  await audit(row, "declined", "user", input.actorId);
  return { status: "rejected" as const };
}

/**
 * Customer acceptance. Card contracts take effect once paid; invoice-terms contracts take effect
 * now, because an administrator has already approved those terms. Until then nothing changes.
 */
export async function acceptOffer(input: {
  organizationId: string;
  contractId: string;
  version: unknown;
  consent: unknown;
  actorId: string;
  email: string;
  successUrl: string;
  cancelUrl: string;
}): Promise<{ status: string; url?: string | null }> {
  if (input.consent !== true) throw new BillingError(400, "Confirm that you accept the terms", "CONSENT_REQUIRED");
  const contract = await loadCustomerContract(input.organizationId, input.contractId);
  if (contract.version !== input.version) throw new BillingError(409, "This offer has been updated. Review it again.", "QUOTE_STALE");
  if (contract.validUntil && contract.validUntil <= billingNowUtc()) {
    throw new BillingError(409, "This offer has expired. Ask your account manager for a new one.", "QUOTE_STALE");
  }
  const { syncManagedUnits, ensureOperatorOnManagedUnit } = await import("./managedUnitService");
  await ensureOperatorOnManagedUnit(input.organizationId);
  const activeUnits = (await syncManagedUnits(input.organizationId)).billableCount;
  if (activeUnits > contract.capacity) {
    throw new BillingError(409, `You have ${activeUnits} active units but this offer covers ${contract.capacity}.`, "ACTIVE_UNITS_EXCEED_CAPACITY");
  }

  const stripe = await getUncachableStripeClient();
  const outcome = await withOrgBillingLock(input.organizationId, async (tx) => {
    const current = await lockContract(tx, contract.id);
    if (current.status !== "sent") throw new BillingError(409, `This offer is already ${current.status}`, "QUOTE_STALE");
    const sub = await loadSubscription(tx, input.organizationId);
    if (!sub || sub.pricingModel !== "managed_unit") throw new BillingError(400, "This workspace is not on managed-unit pricing");
    const live = hasLiveSubscription(sub);
    if (live) assertChangeable(sub);
    const cycle = contract.cycle as BillingCycle;
    const now = billingNowUtc();
    const [quote] = await tx
      .insert(billingQuotes)
      .values({
        organizationId: input.organizationId,
        kind: "enterprise",
        cycle,
        beforeCapacity: sub.subscribedCapacity,
        afterCapacity: contract.capacity,
        beforeAmountMinor: sub.amountMinorFrozen,
        afterAmountMinor: contract.amountMinor,
        totalMinor: contract.amountMinor,
        pricingVersionId: (await getActivePricing(tx)).id,
        enterpriseContractId: contract.id,
        createdBy: input.actorId,
        status: "review",
        payloadJson: { effect: live ? "now" : "checkout", prorationDate: Math.floor(now.getTime() / 1000) },
      })
      .returning();
    await tx
      .update(enterpriseContracts)
      .set({ status: "accepted", acceptedBy: input.actorId, acceptedAt: new Date(), updatedAt: new Date() })
      .where(eq(enterpriseContracts.id, contract.id));

    const invoiceDueDays = contract.paymentTerms === "invoice" ? contract.invoiceDueDays! : null;
    if (live) {
      await startImmediateChange(tx, stripe, sub, quote, input.actorId, invoiceDueDays);
      return { quoteId: quote.id };
    }
    if (invoiceDueDays === null) {
      const session = await openCheckoutForQuote(tx, stripe, {
        sub,
        quote,
        email: input.email,
        actorId: input.actorId,
        successUrl: input.successUrl,
        cancelUrl: input.cancelUrl,
        sessionExpiresAt: new Date(now.getTime() + 23 * 60 * 60 * 1000),
      });
      return { url: session.url };
    }
    const customer =
      sub.stripeCustomerId ??
      (
        await stripe.customers.create(
          { email: input.email, metadata: { organizationId: input.organizationId } },
          { idempotencyKey: `customer-${input.organizationId}` },
        )
      ).id;
    const price = await createManagedPrice(
      stripe,
      contract.amountMinor,
      {
        organizationId: input.organizationId,
        capacity: contract.capacity,
        cycle,
        quoteId: quote.id,
        pricingVersionId: quote.pricingVersionId,
        contractId: contract.id,
      },
      quotePriceKey(quote),
    );
    const created = await stripe.subscriptions.create(
      {
        customer,
        items: [{ price: price.id }],
        collection_method: "send_invoice",
        days_until_due: invoiceDueDays,
        metadata: { billingV2: "true", managedUnit: "true", organizationId: input.organizationId, quoteId: quote.id },
      },
      { idempotencyKey: `enterprise-subscription-${quote.id}` },
    );
    await updateQuote(tx, quote.id, {
      status: "pending_payment",
      providerPriceId: price.id,
      acceptedBy: input.actorId,
      acceptedAt: new Date(),
    });
    return { quoteId: quote.id, subscriptionId: created.id };
  });

  await audit((await getContract(contract.id))!, "accepted", "user", input.actorId);
  await advanceEnquiry(contract.enquiryId, "accepted", null);
  if (outcome.url) return { status: "pending_payment", url: outcome.url };
  if (outcome.subscriptionId) {
    await syncManagedSubscription(input.organizationId, { stripeSubscriptionId: outcome.subscriptionId });
  }
  const settled = await settleQuote(input.organizationId, outcome.quoteId!);
  return { status: settled.status, url: settled.paymentUrl };
}

/** Flags contracts whose committed term ends within 60 days, so renewal is agreed in time. */
export async function flagEndingContracts() {
  const now = billingNowUtc();
  const rows = await db.select().from(enterpriseContracts).where(eq(enterpriseContracts.status, "active"));
  for (const contract of rows) {
    if (!contract.activatedAt) continue;
    const endsAt = addBillingMonthsUtc(contract.activatedAt, contract.termMonths);
    if (endsAt.getTime() - now.getTime() > 60 * 24 * 60 * 60 * 1000) continue;
    await raiseBillingException({
      organizationId: contract.organizationId,
      type: "contract_term_ending",
      dedupeKey: `contract_term_ending:${contract.id}`,
      message: `Contract ${contract.reference} reaches the end of its term on ${endsAt.toISOString().slice(0, 10)}.`,
      details: { contractId: contract.id },
    });
  }
}
