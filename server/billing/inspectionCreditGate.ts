import { and, eq, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { inspections } from "@shared/schema";
import { refuseWhileRestarting } from "../backgroundWork";
import { db } from "../db";
import { storage } from "../storage";
import { subscriptionService } from "../subscriptionService";
import { getAiLimits, giveBackToAiCounter, takeFromAiCounter } from "./aiLimits";
import { raiseBillingException } from "./billingExceptions";
import { BillingError } from "./billingErrors";
import { recordCostEvent } from "./costEvents";
import { maybeAutoTopup } from "./creditPacks";
import { getBalances } from "./creditRules";
import { commitManagedUnitCredit, ensureOperatorOnManagedUnit } from "./managedUnitService";
import { alertOwners } from "./ownerAlerts";

type ChargedInspection = {
  id: string;
  aiAnalysisStatus?: string | null;
  aiAnalysisDonePoints?: string[] | null;
  creditsConsumed?: number | null;
};

const HELD_FOR_MS = 7 * 24 * 60 * 60 * 1000;
/** An analysis with no progress for this long was cut off, for example by a restart. */
const STALLED_AFTER_MS = 30 * 60 * 1000;
const COMPARISON_REPORT_CREDITS = 2;
const plural = (n: number) => `${n} AI inspection credit${n === 1 ? "" : "s"}`;

/**
 * Stops AI work before it costs anything when the company could not pay for it. Inspections already
 * analysed in the last week but not completed yet still need their credit, so those are set aside.
 */
export async function assertInspectionAiCredits(organizationId: string, inspection: ChargedInspection) {
  if ((inspection.creditsConsumed ?? 0) > 0) return;
  const sub = await ensureOperatorOnManagedUnit(organizationId);
  const needed =
    sub?.pricingModel === "managed_unit"
      ? 1
      : Math.max(1, subscriptionService.calculateInspectionCredits(await storage.getInspectionImageCount(inspection.id)));
  const [{ held }] = await db
    .select({ held: sql<number>`count(*)::int` })
    .from(inspections)
    .where(
      and(
        eq(inspections.organizationId, organizationId),
        ne(inspections.id, inspection.id),
        inArray(inspections.aiAnalysisStatus, ["processing", "completed"]),
        sql`coalesce(${inspections.creditsConsumed}, 0) = 0`,
        gte(inspections.updatedAt, new Date(Date.now() - HELD_FOR_MS)),
      ),
    );
  await assertCredits(organizationId, needed, "AI analysis", held);
}

const POINT_ANALYSES_PER_DAY = 10;

/** The same checks for analysing a single inspection point. */
export async function startPointAnalysis(organizationId: string, inspection: ChargedInspection, fieldKey: string) {
  await assertInspectionAiCredits(organizationId, inspection);
  const scope = `point:${inspection.id}:${fieldKey}`.slice(0, 160);
  const day = new Date().toISOString().slice(0, 10);
  if ((await takeFromAiCounter(scope, day, 1, POINT_ANALYSES_PER_DAY)) === null) {
    throw new BillingError(
      429,
      `This point has already been analysed ${POINT_ANALYSES_PER_DAY} times today. Edit the notes yourself, or try again tomorrow.`,
      "AI_ANALYSIS_LIMIT",
    );
  }
}

/** For AI help that is not tied to one inspection. */
export async function assertSomeInspectionCredits(organizationId: string) {
  await assertCredits(organizationId, 1, "AI analysis", 0);
}

export async function assertComparisonCredits(organizationId: string) {
  refuseWhileRestarting();
  await assertCredits(organizationId, COMPARISON_REPORT_CREDITS, "A comparison report", 0);
}

async function assertCredits(organizationId: string, needed: number, what: string, held: number) {
  const { inspection: available } = await getBalances(organizationId);
  if (available >= needed + held) return;
  const setAside = held && available ? `, with ${Math.min(held, available)} set aside for inspections already analysed` : "";
  throw new BillingError(
    402,
    `${what} needs ${plural(needed)} and you have ${available}${setAside}. Buy more credits in Billing to use AI.`,
    "INSUFFICIENT_CREDITS",
    { error: "insufficient_credits" },
  );
}

const analysisCounter = (inspectionId: string) => `inspection:${inspectionId}`;
const ALL_TIME = "all";

/**
 * Claims a full AI analysis of one inspection: one run at a time, enough credits, and the
 * re-analysis limit. Returns the points an earlier unfinished run already did.
 */
export async function startInspectionAnalysis(
  organizationId: string,
  inspection: ChargedInspection,
  totalFields: number,
  /** Go back over the points a finished run could not analyse, and leave the rest alone. */
  retryFailed = false,
): Promise<string[]> {
  refuseWhileRestarting();
  const unfinished =
    inspection.aiAnalysisStatus === "failed" ||
    inspection.aiAnalysisStatus === "processing" ||
    (retryFailed && inspection.aiAnalysisStatus === "completed");
  const donePoints = (unfinished && inspection.aiAnalysisDonePoints) || [];
  // Claimed before the credit check, so analyses started at the same moment see each other.
  const [claimed] = await db
    .update(inspections)
    .set({
      aiAnalysisStatus: "processing",
      aiAnalysisProgress: 0,
      aiAnalysisTotalFields: totalFields,
      aiAnalysisError: null,
      aiAnalysisDonePoints: donePoints,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(inspections.id, inspection.id),
        or(
          isNull(inspections.aiAnalysisStatus),
          ne(inspections.aiAnalysisStatus, "processing"),
          lt(inspections.updatedAt, new Date(Date.now() - STALLED_AFTER_MS)),
        ),
      ),
    )
    .returning({ id: inspections.id });
  if (!claimed) {
    throw new BillingError(409, "AI analysis is already in progress for this inspection", undefined, { status: "processing" });
  }
  try {
    await assertInspectionAiCredits(organizationId, inspection);
    const { analysesPerInspection } = await getAiLimits();
    if ((await takeFromAiCounter(analysisCounter(inspection.id), ALL_TIME, 1, analysesPerInspection)) === null) {
      throw new BillingError(
        429,
        `This inspection has already been analysed ${analysesPerInspection} times, which is the most allowed. You can still edit the notes yourself.`,
        "AI_ANALYSIS_LIMIT",
      );
    }
  } catch (error) {
    const before = inspection.aiAnalysisStatus;
    await db
      .update(inspections)
      .set({ aiAnalysisStatus: before === "processing" ? "failed" : before })
      .where(eq(inspections.id, inspection.id));
    throw error;
  }
  return donePoints;
}

/** An analysis that failed does not count towards the re-analysis limit. */
export async function failInspectionAnalysis(inspectionId: string, message: string) {
  await storage.updateInspection(inspectionId, { aiAnalysisStatus: "failed", aiAnalysisError: message } as any);
  await giveBackInspectionAnalysis(inspectionId);
}

export const giveBackInspectionAnalysis = (inspectionId: string) =>
  giveBackToAiCounter(analysisCounter(inspectionId), ALL_TIME, 1);

/** Charges for a comparison report that finished. The report stays if the credits went elsewhere meanwhile. */
export async function chargeComparisonReport(organizationId: string, reportId: string) {
  try {
    await subscriptionService.consumeCredits(
      organizationId,
      COMPARISON_REPORT_CREDITS,
      "comparison",
      reportId,
      "Comparison report generation for property",
    );
    void afterCreditsUsed(organizationId);
  } catch (error) {
    console.error(`[billing] comparison report ${reportId} not charged:`, error);
    await raiseBillingException({
      organizationId,
      type: "uncharged_comparison_report",
      dedupeKey: `uncharged_comparison_report:${reportId}`,
      message: "A comparison report finished and no credits could be taken for it.",
      details: { reportId },
    });
  }
}

/**
 * Charges for completing an inspection and returns what to store on it. Every completion route uses
 * this. Managed-unit customers pay one credit per AI report, however many photos it has, and nothing
 * when AI was not used; everyone else pays by photo count.
 * Throws a 402 BillingError when the balance is short, so the inspection stays open.
 */
export async function chargeInspectionCompletion(organizationId: string, inspection: ChargedInspection) {
  const imagesCount = await storage.getInspectionImageCount(inspection.id);
  const sub = await ensureOperatorOnManagedUnit(organizationId);
  let creditsConsumed = 0;
  try {
    if (sub?.pricingModel === "managed_unit") {
      if (inspection.aiAnalysisStatus === "completed") {
        creditsConsumed = await chargeManagedReport(organizationId, inspection.id);
      }
    } else {
      creditsConsumed = subscriptionService.calculateInspectionCredits(imagesCount);
      await subscriptionService.consumeInspectionCredits(organizationId, creditsConsumed, inspection.id);
      void afterCreditsUsed(organizationId);
    }
  } catch (error: any) {
    if (error?.code !== "INSUFFICIENT_CREDITS") throw error;
    const { inspection: available } = await getBalances(organizationId);
    throw new BillingError(
      402,
      `This inspection needs ${Math.max(1, creditsConsumed)} AI inspection credit${creditsConsumed > 1 ? "s" : ""} and you have ${available}. Buy more credits in Billing to complete it.`,
      "INSUFFICIENT_CREDITS",
      { error: "insufficient_credits" },
    );
  }
  return { creditsConsumed, imagesCount };
}

async function chargeManagedReport(organizationId: string, inspectionId: string): Promise<number> {
  const scope = `inspection:${inspectionId}`;
  const result = await commitManagedUnitCredit({ organizationId, reportScopeId: scope });
  if (!result.duplicate) {
    await recordCostEvent({ organizationId, workflowType: "ai_inspection", workflowId: inspectionId, sourceRef: scope });
    void afterCreditsUsed(organizationId);
  }
  return result.credits;
}

/** AI analysis that finishes after the inspection was already completed still uses a credit. */
export async function chargeLateAnalysis(organizationId: string, inspectionId: string) {
  const sub = await ensureOperatorOnManagedUnit(organizationId);
  if (sub?.pricingModel !== "managed_unit") return 0;
  return chargeManagedReport(organizationId, inspectionId);
}

/** Automatic top-up when it is switched on, otherwise a low-balance alert. Never blocks the work. */
export async function afterCreditsUsed(organizationId: string) {
  try {
    const { reason } = await maybeAutoTopup(organizationId);
    if (reason === "balance_ok" || !reason) return;
    const { inspection } = await getBalances(organizationId);
    if (inspection > 5) return;
    await alertOwners(organizationId, {
      type: "low_inspection_credits",
      title: "AI inspection credits are running low",
      message: `You have ${inspection} AI inspection credit${inspection === 1 ? "" : "s"} left. Buy more in Billing.`,
    });
  } catch (error) {
    console.error("[billing] post-charge checks failed:", error);
  }
}
