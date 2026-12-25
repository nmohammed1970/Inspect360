import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "../db";
import { billingQuotes, billingSubscriptions, ivyCostLedger } from "@shared/billingCatalogSchema";
import { organizations } from "@shared/schema";
import { BillingError } from "./billingErrors";
import * as catalog from "./catalogService";

/** Planning assumptions, in millionths of a pound. Admin only: never send these to customers. */
const COST_DEFAULTS = {
  smsSegmentMicros: 40_000, // £0.04 per SMS segment
  aiReportMicros: 350_000, // £0.35 per AI inspection report
  platformUnitMonthMicros: 200_000, // £0.20 per unit per month: IVY, hosting, support
  targetMarginPercent: 70,
};
export type CostAssumptions = typeof COST_DEFAULTS;
const configKey = (name: string) => `cost_${name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`;

export async function getCostAssumptions(): Promise<CostAssumptions> {
  const result = { ...COST_DEFAULTS };
  for (const name of Object.keys(COST_DEFAULTS) as Array<keyof CostAssumptions>) {
    const value = Number(await catalog.getConfigValue(configKey(name), String(COST_DEFAULTS[name])));
    if (Number.isInteger(value) && value >= 0) result[name] = value;
  }
  return result;
}

export async function updateCostAssumptions(input: Partial<Record<keyof CostAssumptions, unknown>>, actorId: string) {
  const before = await getCostAssumptions();
  const next = { ...before };
  for (const name of Object.keys(COST_DEFAULTS) as Array<keyof CostAssumptions>) {
    if (input[name] === undefined) continue;
    const value = input[name];
    const max = name === "targetMarginPercent" ? 100 : 1_000_000_000;
    if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > max) {
      throw new BillingError(400, `${name} must be a whole number between 0 and ${max}`);
    }
    next[name] = value as number;
  }
  for (const name of Object.keys(next) as Array<keyof CostAssumptions>) {
    await catalog.setConfigValue(configKey(name), String(next[name]));
  }
  await catalog.writeBillingAudit({
    actorType: "admin",
    actorId,
    action: "cost_assumptions.updated",
    before,
    after: next,
  });
  return next;
}

export type CostEvent = {
  organizationId: string;
  workflowType: "sms" | "ai_inspection" | "ask";
  /** Unique per billable event, so a retry never counts the cost twice. */
  sourceRef?: string;
  workflowId?: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  smsSegments?: number;
  outcome?: string;
};

/**
 * Records what serving a customer cost. IVY chat keeps its token counts, but its money cost is part
 * of the per-unit platform assumption. Never throws: cost tracking must not break the product.
 */
export async function recordCostEvent(event: CostEvent) {
  try {
    const costs = await getCostAssumptions();
    const costMicros =
      event.workflowType === "sms"
        ? (event.smsSegments || 0) * costs.smsSegmentMicros
        : event.workflowType === "ai_inspection"
          ? costs.aiReportMicros
          : null;
    await db
      .insert(ivyCostLedger)
      .values({ ...event, costMicros })
      .onConflictDoNothing({ target: ivyCostLedger.sourceRef });
  } catch (error) {
    console.error("[billing] cost event not recorded:", error);
  }
}

/** Revenue against estimated cost for each paying managed-unit customer in one calendar month (UTC). */
export async function buildMarginReport(month?: string) {
  const key = month || new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) throw new BillingError(400, "Use a month like 2026-12");
  const from = new Date(`${key}-01T00:00:00.000Z`);
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  const costs = await getCostAssumptions();

  const subs = await db
    .select({ sub: billingSubscriptions, name: organizations.name })
    .from(billingSubscriptions)
    .leftJoin(organizations, eq(organizations.id, billingSubscriptions.organizationId))
    .where(and(eq(billingSubscriptions.pricingModel, "managed_unit"), eq(billingSubscriptions.status, "active")));
  const usage = await db
    .select({
      organizationId: ivyCostLedger.organizationId,
      workflowType: ivyCostLedger.workflowType,
      costMicros: sql<number>`coalesce(sum(${ivyCostLedger.costMicros}), 0)::float8`,
      events: sql<number>`count(*)::int`,
      smsSegments: sql<number>`coalesce(sum(${ivyCostLedger.smsSegments}), 0)::int`,
    })
    .from(ivyCostLedger)
    .where(and(gte(ivyCostLedger.createdAt, from), lt(ivyCostLedger.createdAt, to)))
    .groupBy(ivyCostLedger.organizationId, ivyCostLedger.workflowType);
  const topups = await db
    .select({
      organizationId: billingQuotes.organizationId,
      netMinor: sql<number>`coalesce(sum(${billingQuotes.afterAmountMinor}), 0)::int`,
    })
    .from(billingQuotes)
    .where(
      and(
        eq(billingQuotes.status, "applied"),
        sql`${billingQuotes.kind} in ('inspection_topup', 'sms_topup', 'auto_topup')`,
        gte(billingQuotes.updatedAt, from),
        lt(billingQuotes.updatedAt, to),
      ),
    )
    .groupBy(billingQuotes.organizationId);

  const rows = subs
    .filter(({ sub }) => sub.stripeSubscriptionId)
    .map(({ sub, name }) => {
      const mine = usage.filter((u) => u.organizationId === sub.organizationId);
      const ofType = (type: string) => mine.find((u) => u.workflowType === type);
      const subscriptionMinor = Math.round((sub.amountMinorFrozen || 0) / (sub.cycle === "yearly" ? 12 : 1));
      const topupMinor = topups.find((t) => t.organizationId === sub.organizationId)?.netMinor || 0;
      const revenueMinor = subscriptionMinor + topupMinor;
      const platformMicros = (sub.subscribedCapacity || 0) * costs.platformUnitMonthMicros;
      const usageMicros = mine.reduce((sum, u) => sum + u.costMicros, 0);
      const costMinor = Math.round((platformMicros + usageMicros) / 10_000);
      const marginPercent =
        revenueMinor > 0 ? Math.round(((revenueMinor - costMinor) / revenueMinor) * 1000) / 10 : null;
      return {
        organizationId: sub.organizationId,
        organizationName: name,
        capacity: sub.subscribedCapacity,
        subscriptionMinor,
        topupMinor,
        revenueMinor,
        aiReports: ofType("ai_inspection")?.events || 0,
        smsSegments: ofType("sms")?.smsSegments || 0,
        costMinor,
        marginPercent,
        belowTarget: marginPercent !== null && marginPercent < costs.targetMarginPercent,
      };
    })
    .sort((a, b) => (a.marginPercent ?? 101) - (b.marginPercent ?? 101));
  return { month: key, assumptions: costs, rows };
}

export async function listRecentCostEvents() {
  return db.select().from(ivyCostLedger).orderBy(desc(ivyCostLedger.createdAt)).limit(200);
}
