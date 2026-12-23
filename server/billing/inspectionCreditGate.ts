import { eq } from "drizzle-orm";
import { db } from "../db";
import { billingSubscriptions } from "@shared/billingCatalogSchema";
import { commitManagedUnitCredit } from "./managedUnitService";
import { storage } from "../storage";

export async function tryManagedUnitInspectionCharge(input: {
  organizationId: string;
  inspectionId: string;
  aiAnalysisStatus?: string | null;
}): Promise<{
  handled: boolean;
  ok: boolean;
  credits: number;
  imagesCount: number;
  message?: string;
}> {
  const { ensureOperatorOnManagedUnit, isInspectionCompanyPlan } = await import("./managedUnitService");
  await ensureOperatorOnManagedUnit(input.organizationId);
  const [sub] = await db
    .select()
    .from(billingSubscriptions)
    .where(eq(billingSubscriptions.organizationId, input.organizationId))
    .limit(1);
  if (!sub || isInspectionCompanyPlan(sub.planCode) || sub.pricingModel !== "managed_unit") {
    return { handled: false, ok: true, credits: 0, imagesCount: 0 };
  }

  const imagesCount = await storage.getInspectionImageCount(input.inspectionId);
  if (input.aiAnalysisStatus !== "completed") {
    return { handled: true, ok: true, credits: 0, imagesCount };
  }

  try {
    const result = await commitManagedUnitCredit({
      organizationId: input.organizationId,
      reportScopeId: `inspection:${input.inspectionId}`,
    });
    return { handled: true, ok: true, credits: result.credits, imagesCount };
  } catch (err: any) {
    return {
      handled: true,
      ok: false,
      credits: 0,
      imagesCount,
      message: err?.message || "No AI inspection credits available",
    };
  }
}
