import { storage } from "../storage";
import { subscriptionService } from "../subscriptionService";
import { BillingError } from "./billingErrors";
import { recordCostEvent } from "./costEvents";
import { maybeAutoTopup } from "./creditPacks";
import { getBalances } from "./creditRules";
import { commitManagedUnitCredit, ensureOperatorOnManagedUnit } from "./managedUnitService";
import { alertOwners } from "./ownerAlerts";

type ChargedInspection = {
  id: string;
  aiAnalysisStatus?: string | null;
};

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
