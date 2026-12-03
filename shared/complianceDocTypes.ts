/** Required compliance document types used for block/property compliance %. */
export const DEFAULT_COMPLIANCE_DOC_TYPES = [
  "Fire Safety Certificate",
  "Building Insurance",
  "Electrical Safety Certificate",
  "Gas Safety Certificate",
  "EPC Certificate",
  "HMO License",
  "Planning Permission",
] as const;

export type ComplianceDocForRate = {
  documentType: string;
  validFrom?: Date | string | null;
  expiryDate?: Date | string | null;
};

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * True when the document is actively in force on `now`:
 * - after (or on) validFrom when set
 * - before (or on) expiryDate when set
 * Missing validFrom is treated as already started (legacy rows / optional forms).
 * Missing expiryDate never expires.
 */
export function isComplianceDocCurrent(
  doc: ComplianceDocForRate,
  now: Date = new Date(),
): boolean {
  const today = startOfDay(now);
  if (doc.validFrom) {
    const from = startOfDay(new Date(doc.validFrom));
    if (from > today) return false;
  }
  if (!doc.expiryDate) return true;
  return startOfDay(new Date(doc.expiryDate)) >= today;
}

/**
 * Whether a calendar month overlaps the document's active coverage window.
 * Uses validFrom (not createdAt/updatedAt) as the start bound.
 */
export function isComplianceMonthCovered(opts: {
  year: number;
  monthIndex: number;
  validFrom?: Date | string | null;
  expiryDate?: Date | string | null;
}): boolean {
  const monthStart = new Date(opts.year, opts.monthIndex, 1);
  const monthEnd = new Date(opts.year, opts.monthIndex + 1, 0);
  if (opts.validFrom) {
    const from = startOfDay(new Date(opts.validFrom));
    if (from > monthEnd) return false;
  }
  if (opts.expiryDate) {
    const expiry = startOfDay(new Date(opts.expiryDate));
    if (expiry < monthStart) return false;
  }
  return true;
}

/**
 * Filter required types by a not-applicable exception list.
 * Empty / missing notApplicable → all requiredTypes stay applicable.
 */
export function filterApplicableComplianceTypes(
  requiredTypes: readonly string[] = DEFAULT_COMPLIANCE_DOC_TYPES,
  notApplicable: readonly string[] = [],
): string[] {
  if (!notApplicable.length) return [...requiredTypes];
  const blocked = new Set(notApplicable);
  return requiredTypes.filter((t) => !blocked.has(t));
}

/**
 * Share of required document types that have at least one currently active document.
 * Pass `applicableTypes` to exclude not-applicable types from the denominator.
 */
export function computeDocumentComplianceRate(
  docs: ComplianceDocForRate[],
  now: Date = new Date(),
  applicableTypes: readonly string[] = DEFAULT_COMPLIANCE_DOC_TYPES,
): number {
  const types = applicableTypes.length
    ? applicableTypes
    : DEFAULT_COMPLIANCE_DOC_TYPES;
  if (types.length === 0) return 100;
  const covered = types.filter((docType) =>
    docs.some((d) => d.documentType === docType && isComplianceDocCurrent(d, now)),
  );
  return Math.round((covered.length / types.length) * 100);
}
