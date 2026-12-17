import { storage } from "../storage";
import { createHash } from "crypto";
import { assessInspectionFinding } from "./financialDecisionRules";
import { createOperationalCase, findCaseForEntity } from "./workflowService";
import { enqueueIvyEvent, outboxIdempotency } from "./outboxService";
import { isIvyEnabledForOrg } from "./policyService";

export function scheduleInspectionCoordination(inspectionId: string) {
  void coordinateCompletedInspection(inspectionId).catch((error) =>
    console.error("[ivy] inspection coordination failed", error),
  );
}

export async function coordinateCompletedInspection(inspectionId: string) {
  const inspection = await storage.getInspection(inspectionId);
  if (!inspection || !["completed", "reviewed"].includes(String(inspection.status))) {
    return { status: "ignored" as const };
  }
  if (!(await isIvyEnabledForOrg(inspection.organizationId))) {
    return { status: "disabled" as const };
  }
  const entries = await storage.getInspectionEntries(inspection.id);
  const relevant = entries.filter(
    (entry) =>
      entry.maintenanceFlag ||
      entry.markedForReview ||
      /\b(socket|wire|electrical|damp|mould|mold|alarm|defect|broken|damage)\b/i.test(
        `${entry.fieldKey} ${entry.note || ""} ${JSON.stringify(entry.valueJson || "")}`,
      ),
  );
  if (!relevant.length) return { status: "no_findings" as const };

  const assessments = relevant.map((entry) => {
    const text = `${entry.fieldKey} ${entry.note || ""} ${JSON.stringify(entry.valueJson || "")}`;
    const alarmField = /\b(smoke|fire).{0,20}alarm\b/i.test(text);
    const evidenceMissing =
      alarmField &&
      (entry.valueJson === null ||
        entry.valueJson === "" ||
        /\b(untested|unknown|not tested|blank)\b/i.test(text));
    return { entry, assessment: assessInspectionFinding(text, evidenceMissing) };
  });
  const severityRank: Record<string, number> = { low: 0, medium: 1, high: 2, urgent: 3, safety: 4 };
  const highest = [...assessments].sort(
    (a, b) => severityRank[b.assessment.severity] - severityRank[a.assessment.severity],
  )[0];
  const findingsVersion = createHash("sha256")
    .update(
      JSON.stringify(
        relevant
          .map((entry) => ({
            id: entry.id,
            updatedAt: entry.updatedAt?.toISOString() || null,
            value: entry.valueJson,
            note: entry.note,
            defects: entry.defectsJson,
          }))
          .sort((a, b) => a.id.localeCompare(b.id)),
      ),
    )
    .digest("hex")
    .slice(0, 24);

  let caseRow = await findCaseForEntity({
    organizationId: inspection.organizationId,
    inspectionId: inspection.id,
  });
  if (!caseRow) {
    caseRow = await createOperationalCase({
      organizationId: inspection.organizationId,
      caseType: "inspection",
      title: `Inspection findings · ${inspection.type}`,
      summary: assessments
        .map(({ entry, assessment }) => `${entry.sectionRef}: ${assessment.category}`)
        .join("; "),
      severity: highest.assessment.severity,
      propertyId: inspection.propertyId || undefined,
      blockId: inspection.blockId || undefined,
      linkedInspectionId: inspection.id,
      sourceRefs: assessments.map(({ entry }) => ({
        type: "inspection_entry",
        id: entry.id,
        label: entry.note || entry.fieldKey,
      })),
    });
  }
  await enqueueIvyEvent({
    organizationId: inspection.organizationId,
    eventType: "inspection.findings.coordinated",
    source: "inspection",
    sourceRecordId: inspection.id,
    caseId: caseRow.id,
    idempotencyKey: outboxIdempotency([
      "inspection-findings",
      inspection.id,
      findingsVersion,
    ]),
    payload: {
      findingCount: assessments.length,
      highestSeverity: highest.assessment.severity,
      actions: [...new Set(assessments.map(({ assessment }) => assessment.action))],
    },
  });
  return { status: "coordinated" as const, case: caseRow, assessments };
}
