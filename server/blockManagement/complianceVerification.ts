/** Compliance/safety remedial jobs created via BM compliance-to-job. */

export function isComplianceSourcedMaintenance(mr: {
  source?: string | null;
  aiAnalysisJson?: unknown;
  description?: string | null;
}): boolean {
  if (mr.source === "compliance_finding") return true;
  const aj = (mr.aiAnalysisJson || {}) as Record<string, unknown>;
  if (aj.source === "compliance_finding" || aj.complianceDocumentId) return true;
  if (typeof mr.description === "string" && /complianceDocumentId=/.test(mr.description)) {
    return true;
  }
  return false;
}

/** Block closing safety/compliance remedial work until evidence is verified. */
export function assertComplianceMaintenanceCloseable(
  mr: {
    source?: string | null;
    aiAnalysisJson?: unknown;
    description?: string | null;
    verificationStatus?: string | null;
  },
  intendedStatus?: string | null,
): { ok: true } | { ok: false; message: string } {
  if (!isComplianceSourcedMaintenance(mr)) return { ok: true };
  const vs = mr.verificationStatus || "none";
  if (vs === "verified") return { ok: true };
  if (intendedStatus === "completed" || intendedStatus === "closed") {
    return {
      ok: false,
      message:
        "Compliance safety actions cannot close until remedial evidence is verified. Approve completion evidence first.",
    };
  }
  return { ok: true };
}
