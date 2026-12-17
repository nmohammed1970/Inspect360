export type ComplianceEvidenceState =
  | "scheduled"
  | "evidence_received"
  | "verified"
  | "expired"
  | "unknown"
  | "not_applicable";

export function evidenceTransition(input: {
  current: ComplianceEvidenceState;
  event: "schedule" | "evidence_received" | "verify" | "expire" | "unknown" | "not_applicable";
  evidenceValid: boolean;
  authorisedVerifier: boolean;
}): ComplianceEvidenceState {
  if (input.event === "expire") {
    return input.current === "not_applicable" ? input.current : "expired";
  }
  if (input.event === "unknown") return "unknown";
  if (input.event === "not_applicable") {
    return input.authorisedVerifier &&
      ["scheduled", "evidence_received", "unknown"].includes(input.current)
      ? "not_applicable"
      : input.current;
  }
  if (input.event === "schedule") {
    return ["unknown", "expired"].includes(input.current)
      ? "scheduled"
      : input.current;
  }
  if (input.event === "evidence_received") {
    return ["scheduled", "unknown", "expired", "verified"].includes(input.current)
      ? "evidence_received"
      : input.current;
  }
  if (input.event === "verify") {
    return input.current === "evidence_received" &&
      input.evidenceValid &&
      input.authorisedVerifier
      ? "verified"
      : input.current;
  }
  return input.current;
}

export function selectEffectiveComplianceRule<
  T extends { effectiveFrom: string; effectiveTo: string | null },
>(rules: T[], localDate: string): T | null {
  return (
    [...rules]
      .filter(
        (rule) =>
          rule.effectiveFrom <= localDate &&
          (rule.effectiveTo === null || rule.effectiveTo >= localDate),
      )
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] || null
  );
}
