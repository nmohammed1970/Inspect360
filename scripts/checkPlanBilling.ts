/**
 * Lists inspection companies whose AI plan does not add up: charged for a different plan, credited
 * twice for one period, or running two subscriptions. READ-ONLY: changes nothing here or in Stripe.
 *
 * Run: npm run billing:check-plans
 */
import "dotenv/config";
import { eq, inArray, like } from "drizzle-orm";
import { db, pool } from "../server/db";
import { getUncachableStripeClient } from "../server/stripeClient";
import { isFixedPlanMetadata, termsOfPlan } from "../server/billing/planSubscription";
import { billingSubscriptions } from "../shared/billingCatalogSchema";
import { creditBatches, organizations } from "../shared/schema";

const pounds = (minor: number | null) => `£${((minor ?? 0) / 100).toFixed(2)}`;
const day = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

async function main() {
  const stripe = await getUncachableStripeClient();
  const subs = await db
    .select({ sub: billingSubscriptions, name: organizations.name })
    .from(billingSubscriptions)
    .innerJoin(organizations, eq(organizations.id, billingSubscriptions.organizationId))
    .where(like(billingSubscriptions.planCode, "ai_%"));
  const batches = subs.length
    ? await db.select().from(creditBatches).where(inArray(creditBatches.organizationId, subs.map((s) => s.sub.organizationId)))
    : [];

  let affected = 0;
  for (const { sub, name } of subs) {
    const problems: string[] = [];
    if (sub.stripeCustomerId) {
      try {
        const running = (await stripe.subscriptions.list({ customer: sub.stripeCustomerId, limit: 100 })).data.filter(
          (s) => s.id === sub.stripeSubscriptionId || isFixedPlanMetadata(s.metadata),
        );
        if (running.length > 1) problems.push(`has ${running.length} running subscriptions: ${running.map((s) => s.id).join(", ")}`);
        const current = running.find((s) => s.id === sub.stripeSubscriptionId);
        if (current) {
          const terms = termsOfPlan(current);
          if (terms.planCode !== sub.planCode || terms.cycle !== sub.cycle) {
            problems.push(
              `has the ${sub.planCode} (${sub.cycle}) plan but pays ${pounds(terms.amountMinor)} for ${terms.planCode} (${terms.cycle})`,
            );
          }
          if (sub.scheduledPlanCode && !current.schedule) {
            problems.push(`asked to move to ${sub.scheduledPlanCode}, which Stripe does not know about yet`);
          }
        } else if (sub.status !== "canceled") {
          problems.push(`is "${sub.status}" here but has no running subscription in Stripe`);
        }
      } catch (error: any) {
        problems.push(`could not be checked in Stripe: ${error.message}`);
      }
    }

    // Two grants closer together than the shortest billing month belong to the same period.
    const keys = new Map<string, number>();
    for (const batch of batches) {
      if (batch.organizationId !== sub.organizationId || batch.creditKind !== "inspection") continue;
      const key = String(batch.grantKey || batch.metadataJson?.grantKey || "");
      if (key.startsWith("plan_period:")) keys.set(key, batch.grantedQuantity);
    }
    const grants = [...keys]
      .map(([key, quantity]) => ({ subscription: key.split(":")[1], at: Number(key.split(":")[2]), quantity }))
      .sort((a, b) => a.at - b.at);
    grants.forEach((grant, i) => {
      const previous = grants.slice(0, i).reverse().find((g) => g.subscription === grant.subscription);
      if (previous && grant.at - previous.at < 27 * 86400) {
        problems.push(`was given ${grant.quantity} plan credits on ${day(grant.at)}, soon after ${previous.quantity} on ${day(previous.at)} (an upgrade, or credited twice)`);
      }
    });

    if (!problems.length) continue;
    affected += 1;
    console.log(`\n${name} [${sub.organizationId}]`);
    for (const problem of problems) console.log(`  - ${problem}`);
  }
  console.log(`\nChecked ${subs.length} inspection companies. ${affected} need a look. Nothing was changed.`);
}

main()
  .catch((error) => {
    console.error("Check failed:", error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
