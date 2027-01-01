type AttentionHrefInput = {
  href?: string | null;
  recordType?: string | null;
  recordId?: string | null;
  propertyId?: string | null;
  blockId?: string | null;
  title?: string | null;
};

function withParam(href: string, key: string, value: string | null | undefined): string {
  if (!value) return href;
  const [path, query = ""] = href.split("?");
  const params = new URLSearchParams(query);
  if (!params.get(key)) params.set(key, value);
  const next = params.toString();
  return next ? `${path}?${next}` : path;
}

function hrefHasRecord(href: string, recordId: string): boolean {
  return href.includes(recordId);
}

function pathAndQuery(href: string): { path: string; params: URLSearchParams } {
  const [path, query = ""] = href.split("?");
  return { path, params: new URLSearchParams(query) };
}

function rewriteEditOrCreateHref(href: string): string {
  const { path, params } = pathAndQuery(href);

  const complianceEdit = path.match(/^\/compliance\/([^/]+)\/edit$/);
  if (complianceEdit) {
    return `/compliance?documentId=${encodeURIComponent(complianceEdit[1])}`;
  }

  if (path === "/compliance/new") {
    const next = new URLSearchParams();
    const propertyId = params.get("propertyId");
    const blockId = params.get("blockId");
    const missingType = params.get("missingType") || params.get("documentType");
    if (propertyId) next.set("propertyId", propertyId);
    if (blockId) next.set("blockId", blockId);
    if (missingType) next.set("missingType", missingType);
    const query = next.toString();
    return query ? `/compliance?${query}` : "/compliance";
  }

  const maintenanceEdit = path.match(/^\/maintenance\/([^/]+)(?:\/edit)?$/);
  if (
    maintenanceEdit &&
    !["work-orders", "feedback", "finance", "new"].includes(maintenanceEdit[1])
  ) {
    return `/maintenance?tab=requests&requestId=${encodeURIComponent(maintenanceEdit[1])}`;
  }

  const assetEdit = path.match(/^\/asset-inventory\/([^/]+)\/edit$/);
  if (assetEdit) {
    return `/asset-inventory?assetId=${encodeURIComponent(assetEdit[1])}`;
  }

  const contactEdit = path.match(/^\/contacts\/([^/]+)\/edit$/);
  if (contactEdit) {
    return `/contacts?contactId=${encodeURIComponent(contactEdit[1])}`;
  }

  const teamEdit = path.match(/^\/team\/([^/]+)\/edit$/);
  if (teamEdit) {
    return `/team?userId=${encodeURIComponent(teamEdit[1])}`;
  }

  return href;
}

function missingComplianceHref(input: AttentionHrefInput): string | null {
  const recordType = String(input.recordType || "");
  const recordId = String(input.recordId || "");
  const href = String(input.href || "");
  if (!href.startsWith("/compliance")) return null;
  if (recordType !== "property" && recordType !== "block") return null;
  const colon = recordId.indexOf(":");
  if (colon <= 0) return null;
  const entityId = recordId.slice(0, colon);
  const missingType = recordId.slice(colon + 1);
  if (!entityId || !missingType) return null;
  const key = recordType === "block" ? "blockId" : "propertyId";
  return `/compliance?${key}=${encodeURIComponent(entityId)}&missingType=${encodeURIComponent(missingType)}`;
}

/** Turn a list-page href into a link that opens the specific record. */
/** Inspection links open the capture screen, including links saved before that became the rule. */
function toInspectionCapture(href: string): string {
  const [path, query = ""] = href.split("?");
  const match = path.match(/^\/inspections\/([^/#]+)$/);
  if (!match || match[1] === "new") return href;
  return query ? `${path}/capture?${query}` : `${path}/capture`;
}

export function resolveAttentionHref(input: AttentionHrefInput): string {
  return toInspectionCapture(resolveAttentionHrefInner(input));
}

function resolveAttentionHrefInner(input: AttentionHrefInput): string {
  const href = rewriteEditOrCreateHref(String(input.href || "/ivy"));
  const recordType = String(input.recordType || "");
  const recordId = String(input.recordId || "");
  if (!recordId) return href;

  const missingHref = missingComplianceHref({ ...input, href });
  if (missingHref) return missingHref;

  if (recordType === "rent_charge") {
    return withParam(href.startsWith("/rent") ? href : "/rent", "chargeId", recordId);
  }
  if (recordType === "rent_account") {
    return `/rent?accountId=${encodeURIComponent(recordId)}`;
  }
  if (recordType === "arrears_case") {
    return withParam("/rent?tab=arrears", "caseId", recordId);
  }
  if (recordType === "bank_transaction") {
    return `/rent?tab=reconciliation&txId=${encodeURIComponent(recordId)}`;
  }
  if (recordType === "rent_receipt") {
    const base = href.startsWith("/rent") ? href : "/rent";
    return withParam(withParam(base, "tab", "payments"), "receiptId", recordId);
  }
  if (recordType === "hmo_case" && input.propertyId) {
    return `/properties/${input.propertyId}?tab=hmo&caseId=${encodeURIComponent(recordId)}`;
  }
  if (recordType === "hmo_task" && input.propertyId) {
    return `/properties/${input.propertyId}?tab=hmo&taskId=${encodeURIComponent(recordId)}`;
  }
  if (recordType === "hmo_finding" && input.propertyId) {
    const checkId = pathAndQuery(href).params.get("checkId");
    const params = new URLSearchParams({ tab: "hmo", findingId: recordId });
    if (checkId) params.set("checkId", checkId);
    return `/properties/${input.propertyId}?${params.toString()}`;
  }
  if (recordType === "hmo_licence" && input.propertyId) {
    return `/properties/${input.propertyId}?tab=hmo&licenceId=${encodeURIComponent(recordId)}`;
  }
  if (recordType === "ppm_occurrence" || recordType === "ppm_plan") {
    const key = recordType === "ppm_plan" ? "planId" : "occurrenceId";
    return withParam("/block-management/ppm", key, recordId);
  }
  if (recordType === "co_sec") {
    return `/block-management/legal?tab=cosec&filingId=${encodeURIComponent(recordId)}`;
  }
  if (recordType === "kyc") {
    return `/block-management/legal?tab=kyc&kycId=${encodeURIComponent(recordId)}`;
  }
  if (recordType === "insurance") {
    return `/block-management/risk/policy:${encodeURIComponent(recordId)}`;
  }
  if (recordType === "sc_drawdown") {
    return `/block-management/finance?tab=reserves&drawdownId=${encodeURIComponent(recordId)}`;
  }
  if (recordType === "sc_balance") {
    return `/block-management/finance?tab=receipts&balanceId=${encodeURIComponent(recordId)}`;
  }
  if (recordType === "maintenance_feedback") {
    return `/maintenance/feedback?feedbackId=${encodeURIComponent(recordId)}`;
  }
  if (recordType === "community_group") {
    return `/community-moderation?tab=groups&groupId=${encodeURIComponent(recordId)}`;
  }
  if (recordType === "community_flag") {
    return `/community-moderation?tab=flags&flagId=${encodeURIComponent(recordId)}`;
  }
  if (recordType === "compliance") {
    return `/compliance?documentId=${encodeURIComponent(recordId)}`;
  }
  if (
    recordType === "maintenance" ||
    recordType === "urgent_exception" ||
    recordType === "urgent_safety"
  ) {
    const hmoTitle = /HMO:/i.test(String(input.title || ""));
    if (input.propertyId && (hmoTitle || href.includes("tab=hmo"))) {
      const checkId =
        pathAndQuery(href).params.get("checkId") ||
        String(input.title || "").match(/\b([A-Z]{2,12}-\d{2})\b/i)?.[1] ||
        null;
      const params = new URLSearchParams({ tab: "hmo", findingId: recordId });
      if (checkId) params.set("checkId", checkId);
      return `/properties/${input.propertyId}?${params.toString()}`;
    }
    return `/maintenance?tab=requests&requestId=${encodeURIComponent(recordId)}`;
  }
  if (recordType === "decision") {
    return `/ivy/decisions?decisionId=${encodeURIComponent(recordId)}`;
  }
  if (recordType === "overdue_obligation") {
    if (href.startsWith("/inspections")) {
      return hrefHasRecord(href, recordId) ? href : `/inspections/${encodeURIComponent(recordId)}/capture`;
    }
    return `/compliance?documentId=${encodeURIComponent(recordId)}`;
  }
  if (recordType === "inspection" && !hrefHasRecord(href, recordId)) {
    return `/inspections/${encodeURIComponent(recordId)}/capture`;
  }
  if (recordType === "work_order" && !hrefHasRecord(href, recordId)) {
    return `/maintenance/work-orders/${encodeURIComponent(recordId)}`;
  }
  if (recordType === "asset") {
    return `/asset-inventory?assetId=${encodeURIComponent(recordId)}`;
  }
  if (recordType === "contact") {
    return `/contacts?contactId=${encodeURIComponent(recordId)}`;
  }
  if (recordType === "user" || recordType === "user_document") {
    const userId = recordType === "user" ? recordId : "";
    if (userId) return `/team?userId=${encodeURIComponent(userId)}`;
    if (href.includes("userId=")) return href;
    if (href.startsWith("/team")) return href;
  }

  return href;
}
