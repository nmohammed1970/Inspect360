import { eq } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import {
  operationalCases,
  workOrderCompletionChecklistResponses,
} from "@shared/schema";
import { getCurrentPolicy } from "./policyService";
import { resolveStage1Rules } from "./policyRules";
import { evaluateCompletionEvidence } from "./maintenanceCoordinationRules";

export async function assertMaintenanceClosureEvidence(input: {
  organizationId: string;
  caseId: string;
  verifierUserId?: string;
}) {
  const policy = await getCurrentPolicy(input.organizationId);
  if (!resolveStage1Rules(policy.rulesJson as Record<string, unknown>).evidenceClosureEnforced) {
    return;
  }
  const [caseRow] = await db
    .select()
    .from(operationalCases)
    .where(eq(operationalCases.id, input.caseId))
    .limit(1);
  if (!caseRow || caseRow.organizationId !== input.organizationId) {
    const error: any = new Error("Operational case not found");
    error.status = 404;
    throw error;
  }
  if (caseRow.caseType !== "maintenance") return;
  const workOrder = caseRow.linkedWorkOrderId
    ? await storage.getWorkOrder(caseRow.linkedWorkOrderId)
    : undefined;
  const maintenance = caseRow.linkedMaintenanceId
    ? await storage.getMaintenanceRequest(caseRow.linkedMaintenanceId)
    : undefined;
  const responses = workOrder
    ? await db
        .select()
        .from(workOrderCompletionChecklistResponses)
        .where(eq(workOrderCompletionChecklistResponses.workOrderId, workOrder.id))
    : [];
  const requiredIds = new Set(
    (workOrder?.completionChecklistSnapshotJson?.items || [])
      .filter((item) => item.required)
      .map((item) => item.id),
  );
  const answeredIds = new Set(
    responses
      .filter((response) => response.valueJson !== null || (response.photoUrls || []).length > 0)
      .map((response) => response.itemId),
  );
  const checklistComplete = [...requiredIds].every((id) => answeredIds.has(id));
  const photoCount =
    (maintenance?.photoUrls || []).length +
    responses.reduce((count, response) => count + (response.photoUrls || []).length, 0);
  const verifier = input.verifierUserId
    ? await storage.getUser(input.verifierUserId)
    : undefined;
  const authorisedVerifierId =
    verifier?.organizationId === input.organizationId &&
    ["owner", "compliance", "maintenance_admin", "clerk"].includes(String(verifier.role || ""))
      ? verifier.id
      : null;
  const result = evaluateCompletionEvidence({
    workMarkedComplete:
      Boolean(workOrder?.completedAt) ||
      ["completed", "closed", "resolved"].includes(String(maintenance?.status || "")),
    photoCount,
    checklistRequired: requiredIds.size > 0,
    checklistComplete,
    authorisedVerifierId,
  });
  if (!result.canClose) {
    const error: any = new Error(
      `Cannot close maintenance case; missing evidence: ${result.missing.join(", ")}`,
    );
    error.status = 409;
    error.missingEvidence = result.missing;
    throw error;
  }
}
