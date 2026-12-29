import { and, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { billingAuditLog, billingQuotes, billingSubscriptions, billingWebhookEvents } from "@shared/billingCatalogSchema";
import { creditBatches, organizations } from "@shared/schema";
import { billingNowUtc } from "@shared/billingClock";
import { db } from "../db";
import { getUncachableStripeClient } from "../stripeClient";
import { BillingError } from "./billingErrors";
import { stripeId, taxOf } from "./managedUnitStripe";

/** Everything in this file reads from Stripe. Nothing here charges, refunds or changes anything. */

const MAX_ROWS = 2000;
const CHECK_DAYS = 90;
const DAY_MS = 86_400_000;

/** Reads every page, up to a limit that protects the server from a very busy month. */
async function collect<T>(list: AsyncIterable<T>): Promise<{ items: T[]; truncated: boolean }> {
  const items: T[] = [];
  for await (const item of list) {
    if (items.length === MAX_ROWS) return { items, truncated: true };
    items.push(item);
  }
  return { items, truncated: false };
}

const unix = (date: Date) => Math.floor(date.getTime() / 1000);
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

/** Finds the workspace behind a Stripe customer, or behind the workspace id we put on our own payments. */
async function loadOwners() {
  const rows = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      older: organizations.stripeCustomerId,
      current: billingSubscriptions.stripeCustomerId,
    })
    .from(organizations)
    .leftJoin(billingSubscriptions, eq(billingSubscriptions.organizationId, organizations.id));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const byCustomer = new Map<string, (typeof rows)[number]>();
  for (const row of rows) if (row.older) byCustomer.set(row.older, row);
  for (const row of rows) if (row.current) byCustomer.set(row.current, row);
  return (customer: unknown, metadata?: Stripe.Metadata | null) =>
    byCustomer.get(stripeId(customer) ?? "") ?? byId.get(metadata?.organizationId ?? "") ?? null;
}

const invoiceMetadata = (invoice: Stripe.Invoice) => ({
  ...invoice.parent?.subscription_details?.metadata,
  ...invoice.metadata,
});

function monthRange(month: string | undefined) {
  const now = billingNowUtc();
  const text = month ?? now.toISOString().slice(0, 7);
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(text)) throw new BillingError(400, "Choose a valid month.", "invalid_month");
  const [year, number] = text.split("-").map(Number);
  return { month: text, start: new Date(Date.UTC(year, number - 1, 1)), end: new Date(Date.UTC(year, number, 1)) };
}

/** Invoices raised in one calendar month (UTC), with what was later refunded on each of them. */
export async function listInvoiceHistory(requestedMonth?: string) {
  const { month, start, end } = monthRange(requestedMonth);
  const stripe = await getUncachableStripeClient();
  const [ownerOf, invoices, refunds] = await Promise.all([
    loadOwners(),
    collect(stripe.invoices.list({ created: { gte: unix(start), lt: unix(end) }, limit: 100, expand: ["data.payments"] })),
    // A refund always comes after its invoice, so nothing before the month can matter.
    collect(stripe.refunds.list({ created: { gte: unix(start) }, limit: 100 })),
  ]);

  const refundedByPayment = new Map<string, number>();
  for (const refund of refunds.items) {
    const paymentIntentId = stripeId(refund.payment_intent);
    if (!paymentIntentId || refund.status === "failed" || refund.status === "canceled") continue;
    refundedByPayment.set(paymentIntentId, (refundedByPayment.get(paymentIntentId) ?? 0) + refund.amount);
  }

  return {
    month,
    truncated: invoices.truncated || refunds.truncated,
    invoices: invoices.items
      // Drafts have no number yet and can still change.
      .filter((invoice) => invoice.status !== "draft")
      .map((invoice) => {
        const owner = ownerOf(invoice.customer, invoiceMetadata(invoice));
        const vatMinor = taxOf(invoice);
        const paidBy = (invoice.payments?.data ?? []).map((p) => stripeId(p.payment.payment_intent) ?? "");
        return {
          id: invoice.id!,
          number: invoice.number,
          date: iso(invoice.created),
          organizationId: owner?.id ?? null,
          customer: owner?.name ?? invoice.customer_name ?? null,
          status: invoice.status,
          currency: invoice.currency,
          netMinor: invoice.total_excluding_tax ?? invoice.total - vatMinor,
          vatMinor,
          totalMinor: invoice.total,
          refundedMinor: [...new Set(paidBy)].reduce((sum, id) => sum + (refundedByPayment.get(id) ?? 0), 0),
          url: invoice.hosted_invoice_url ?? null,
        };
      }),
  };
}

/** Which of these paid invoices left a trace here. A confirmed checkout can be recorded without a webhook. */
async function recordedInvoices(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const creditInvoice = sql<string>`${creditBatches.metadataJson}->>'invoiceId'`;
  const found = await Promise.all([
    db
      .select({ id: billingAuditLog.entityId })
      .from(billingAuditLog)
      .where(and(eq(billingAuditLog.action, "invoice.paid"), inArray(billingAuditLog.entityId, ids))),
    db
      .select({ id: billingSubscriptions.lastPaidInvoiceId })
      .from(billingSubscriptions)
      .where(inArray(billingSubscriptions.lastPaidInvoiceId, ids)),
    // An automatic top-up saves its invoice before it is paid, so only a finished one counts.
    db
      .select({ id: billingQuotes.providerInvoiceId })
      .from(billingQuotes)
      .where(and(eq(billingQuotes.status, "applied"), inArray(billingQuotes.providerInvoiceId, ids))),
    db.select({ id: creditInvoice }).from(creditBatches).where(inArray(creditInvoice, ids)),
  ]);
  return new Set(found.flat().map((row) => row.id!));
}

/** The most we have recorded as refunded on each charge. Stripe always sends the running total. */
async function recordedRefunds(since: Date): Promise<Map<string, number>> {
  const charge = sql`${billingWebhookEvents.payloadJson}->'data'->'object'`;
  const rows = await db
    .select({ id: sql<string>`${charge}->>'id'`, amount: sql<string>`max((${charge}->>'amount_refunded')::numeric)` })
    .from(billingWebhookEvents)
    .where(
      and(
        eq(billingWebhookEvents.eventType, "charge.refunded"),
        isNotNull(billingWebhookEvents.processedAt),
        gte(billingWebhookEvents.createdAt, since),
      ),
    )
    .groupBy(sql`1`);
  return new Map(rows.map((row) => [row.id, Number(row.amount)]));
}

/** Payments and refunds of the last 90 days that Stripe has and we did not record. */
export async function findUnrecordedMoney(stripe: Stripe) {
  const since = new Date(billingNowUtc().getTime() - CHECK_DAYS * DAY_MS);
  const created = { gte: unix(since) };
  const [ownerOf, invoices, refunds, refundTotals] = await Promise.all([
    loadOwners(),
    collect(stripe.invoices.list({ status: "paid", created, limit: 100 })),
    collect(stripe.refunds.list({ created, limit: 100, expand: ["data.charge"] })),
    recordedRefunds(since),
  ]);
  const findings: Array<{ organizationId?: string; type: string; [key: string]: unknown }> = [];

  const paid = invoices.items.filter((invoice) => invoice.amount_paid > 0);
  const recorded = await recordedInvoices(paid.map((invoice) => invoice.id!));
  for (const invoice of paid) {
    if (recorded.has(invoice.id!)) continue;
    const metadata = invoiceMetadata(invoice);
    const owner = ownerOf(invoice.customer, metadata);
    // The Stripe account may also sell things that are not ours.
    if (!owner && metadata.billingV2 !== "true") continue;
    findings.push({
      organizationId: owner?.id,
      type: "payment_not_recorded",
      invoice: invoice.number ?? invoice.id,
      amountMinor: invoice.amount_paid,
      currency: invoice.currency,
      date: iso(invoice.created),
      url: invoice.hosted_invoice_url ?? null,
    });
  }

  const checked = new Set<string>();
  for (const refund of refunds.items) {
    const charge = refund.charge as Stripe.Charge | null;
    if (!charge || refund.status === "failed" || refund.status === "canceled" || checked.has(charge.id)) continue;
    checked.add(charge.id);
    const missing = charge.amount_refunded - (refundTotals.get(charge.id) ?? 0);
    const owner = ownerOf(charge.customer, charge.metadata);
    if (missing <= 0 || (!owner && charge.metadata?.billingV2 !== "true")) continue;
    findings.push({
      organizationId: owner?.id,
      type: "refund_not_recorded",
      charge: charge.id,
      amountMinor: missing,
      currency: charge.currency,
      date: iso(refund.created),
      url: charge.receipt_url ?? null,
    });
  }
  if (invoices.truncated || refunds.truncated) findings.push({ type: "check_incomplete", limit: MAX_ROWS });
  return findings;
}
