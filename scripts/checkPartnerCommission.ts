/**
 * Lists past partner commissions that look wrong: worked out on VAT, not taken back after a refund,
 * taken back too much, or taken away for something that never earned any.
 * READ-ONLY: changes nothing here or in Stripe.
 *
 * Run: npm run partner:check-commission
 */
import "dotenv/config";
import { eq } from "drizzle-orm";
import { db, pool } from "../server/db";
import { getUncachableStripeClient } from "../server/stripeClient";
import { stripeId } from "../server/billing/managedUnitStripe";
import { paidWithoutTaxMinor } from "../server/partnerProgramme/commissionMath";
import { commissionLedger, partners } from "../shared/partnerProgrammeSchema";
import { organizations } from "../shared/schema";

const pounds = (minor: number) => `${minor < 0 ? "-" : ""}£${(Math.abs(minor) / 100).toFixed(2)}`;
/** Yearly commission is split into 12 parts, and each can round by a penny. */
const ROUNDING = 12;

async function main() {
  const stripe = await getUncachableStripeClient();
  const rows = await db
    .select({ entry: commissionLedger, partner: partners.legalName, customer: organizations.name })
    .from(commissionLedger)
    .leftJoin(partners, eq(partners.id, commissionLedger.partnerId))
    .leftJoin(organizations, eq(organizations.id, commissionLedger.customerOrganizationId));

  const byInvoice = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = `${row.entry.providerInvoiceId}|${row.entry.customerOrganizationId}`;
    byInvoice.set(key, [...(byInvoice.get(key) ?? []), row]);
  }

  /** Share of the money actually paid on this invoice that has gone back to the customer. */
  const refundedShare = async (invoiceId: string) => {
    let paid = 0;
    let refunded = 0;
    for (const payment of (await stripe.invoicePayments.list({ invoice: invoiceId, limit: 100 })).data) {
      const intentId = stripeId(payment.payment?.payment_intent);
      if (!intentId) continue;
      const charge = (await stripe.paymentIntents.retrieve(intentId, { expand: ["latest_charge"] })).latest_charge;
      if (!charge || typeof charge === "string" || !charge.paid) continue;
      paid += charge.amount;
      refunded += charge.amount_refunded;
    }
    return paid > 0 ? refunded / paid : 0;
  };

  let wrong = 0;
  let difference = 0;
  let notInStripe = 0;
  for (const list of byInvoice.values()) {
    const { entry, partner, customer } = list[0];
    const invoiceId = entry.providerInvoiceId;
    if (!invoiceId) {
      notInStripe++;
      continue;
    }
    const sum = (type: string) => list.filter((r) => r.entry.entryType === type).reduce((n, r) => n + r.entry.commissionMinor, 0);
    const earned = sum("accrual");
    const takenBack = -sum("reversal");
    const problems: string[] = [];
    let shouldKeep = 0;

    if (!list.some((r) => r.entry.entryType === "accrual")) {
      problems.push(`${pounds(takenBack)} was taken back for a payment that never earned commission`);
    } else {
      try {
        const invoice = await stripe.invoices.retrieve(invoiceId);
        const eligible = list.filter((r) => r.entry.entryType === "accrual").reduce((n, r) => n + r.entry.eligibleAmountMinor, 0);
        const net = paidWithoutTaxMinor(invoice);
        const correct = eligible > net ? Math.round((earned * net) / eligible) : earned;
        if (earned - correct > ROUNDING) problems.push(`earned ${pounds(earned)} on ${pounds(eligible)}, but only ${pounds(net)} was paid without VAT`);
        const share = await refundedShare(invoiceId);
        shouldKeep = correct - Math.round(correct * share);
        if (share > 0 && Math.abs(earned - takenBack - shouldKeep) > ROUNDING) {
          problems.push(`${Math.round(share * 100)}% was refunded and ${pounds(takenBack)} of ${pounds(earned)} was taken back`);
        }
      } catch (error: any) {
        if (error?.code === "resource_missing") notInStripe++;
        else problems.push(`could not be checked in Stripe: ${error.message}`);
        shouldKeep = earned - takenBack;
      }
    }

    if (!problems.length) continue;
    wrong++;
    difference += earned - takenBack - shouldKeep;
    const paidOut = list.some((r) => r.entry.allocationStatus === "paid");
    console.log(`${partner ?? "Unknown partner"} for ${customer ?? "unknown customer"} (invoice ${invoiceId})`);
    for (const problem of problems) console.log(`  - ${problem}`);
    console.log(`  - commission now ${pounds(earned - takenBack)}, should be ${pounds(shouldKeep)}${paidOut ? ", and some of it is already paid" : ""}`);
  }

  const alone = rows.filter((r) => r.entry.allocationStatus === "paid" && !r.entry.payoutApprovedByAdminId).length;
  console.log(`\n${byInvoice.size} payments checked, ${wrong} to look at. Difference in total: ${pounds(difference)}.`);
  if (notInStripe) console.log(`${notInStripe} have no invoice in this Stripe account, so they were not checked.`);
  if (alone) console.log(`${alone} commissions were marked as paid with no second admin on record.`);
  console.log("Nothing was changed.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
