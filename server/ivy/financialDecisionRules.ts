import { createHash } from "crypto";

export function assessInspectionFinding(text: string, evidenceMissing: boolean) {
  if (evidenceMissing) {
    return {
      category: "missing_evidence",
      severity: "high",
      action: "request_clarification",
    } as const;
  }
  const normalised = text.toLowerCase();
  if (/\b(loose|exposed|sparking|burnt)\b.{0,30}\b(socket|wire|electrical|plug)\b/.test(normalised)) {
    return {
      category: "electrical_safety",
      severity: "safety",
      action: "qualified_review",
    } as const;
  }
  if (/\b(damp|mould|mold)\b/.test(normalised)) {
    return {
      category: "damp_mould",
      severity: "high",
      action: "correlate_or_investigate",
    } as const;
  }
  return {
    category: "routine_defect",
    severity: "medium",
    action: "create_or_link_work",
  } as const;
}

export function calculateQuoteVariance(totalMinor: number, comparatorMinor: number | null) {
  if (!comparatorMinor || comparatorMinor <= 0) return null;
  return Math.round(((totalMinor - comparatorMinor) / comparatorMinor) * 1000) / 10;
}

export function evaluateQuoteAuthority(input: {
  totalMinor: number;
  perCaseCapMinor: number;
  aggregateCapMinor: number;
  alreadyReservedMinor: number;
  autoApprovalEnabled: boolean;
  quoteExpired: boolean;
}) {
  if (!input.autoApprovalEnabled) return { eligible: false, reason: "auto_approval_disabled" };
  if (input.quoteExpired) return { eligible: false, reason: "quote_expired" };
  if (input.totalMinor > input.perCaseCapMinor) {
    return { eligible: false, reason: "per_case_cap_exceeded" };
  }
  if (
    input.aggregateCapMinor > 0 &&
    input.alreadyReservedMinor + input.totalMinor > input.aggregateCapMinor
  ) {
    return { eligible: false, reason: "aggregate_cap_exceeded" };
  }
  return { eligible: true, reason: null };
}

export function validateInvoiceAgainstAuthorisation(input: {
  invoiceTotalMinor: number;
  authorisedTotalMinor: number;
  invoiceReference: string;
  existingReferences: string[];
  completionEvidenceVerified: boolean;
}) {
  const flags: string[] = [];
  if (input.existingReferences.includes(input.invoiceReference)) flags.push("duplicate_reference");
  if (input.invoiceTotalMinor !== input.authorisedTotalMinor) flags.push("amount_variance");
  if (!input.completionEvidenceVerified) flags.push("completion_evidence_missing");
  return { valid: flags.length === 0, flags };
}

export function quotePayloadHash(input: {
  quoteId: string;
  versionNumber: number;
  totalMinor: number;
  workOrderId: string;
}) {
  return createHash("sha256")
    .update(
      JSON.stringify({
        quoteId: input.quoteId,
        versionNumber: input.versionNumber,
        totalMinor: input.totalMinor,
        workOrderId: input.workOrderId,
      }),
    )
    .digest("hex");
}
