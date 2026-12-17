export type EvidenceMetric = {
  key: string;
  label: string;
  numerator: number | null;
  denominator: number | null;
  value: number | null;
  window: { from: string; to: string };
  sourceLinks: string[];
  observedAt: string | null;
  freshnessState: "fresh" | "stale" | "unknown";
};

export function buildEvidenceMetric(input: {
  key: string;
  label: string;
  numerator: number | null;
  denominator: number | null;
  window: { from: Date; to: Date };
  sourceLinks: string[];
  observedAt: Date | null;
  now: Date;
  staleAfterMs: number;
}): EvidenceMetric {
  const known =
    input.numerator !== null &&
    input.denominator !== null &&
    input.denominator >= 0 &&
    input.observedAt !== null;
  const freshnessState = !known
    ? "unknown"
    : input.now.getTime() - input.observedAt!.getTime() > input.staleAfterMs
      ? "stale"
      : "fresh";
  const value =
    !known || input.denominator === 0
      ? null
      : Number(((input.numerator! / input.denominator!) * 100).toFixed(1));
  return {
    key: input.key,
    label: input.label,
    numerator: known ? input.numerator : null,
    denominator: known ? input.denominator : null,
    value,
    window: {
      from: input.window.from.toISOString(),
      to: input.window.to.toISOString(),
    },
    sourceLinks: [...new Set(input.sourceLinks)],
    observedAt: input.observedAt?.toISOString() || null,
    freshnessState,
  };
}

export function reconcileAggregateCount(input: {
  aggregateCount: number;
  filteredRecordIds: string[];
}) {
  const filteredCount = new Set(input.filteredRecordIds).size;
  return {
    reconciled: input.aggregateCount === filteredCount,
    aggregateCount: input.aggregateCount,
    filteredCount,
    delta: input.aggregateCount - filteredCount,
  };
}

export function simulateHolidayCover(input: {
  pauseAutomation: boolean;
  designatedCoverUserId: string | null;
  coverIsActive: boolean;
  enabledActions: string[];
}) {
  const blockers: string[] = [];
  if (input.pauseAutomation) blockers.push("automation_paused");
  if (!input.designatedCoverUserId) blockers.push("cover_not_designated");
  else if (!input.coverIsActive) blockers.push("cover_inactive");
  if (!input.enabledActions.length) blockers.push("no_actions_enabled");
  return {
    ready: blockers.length === 0,
    effectiveMode: input.pauseAutomation ? "assistant" : "employee",
    coverUserId:
      input.designatedCoverUserId && input.coverIsActive
        ? input.designatedCoverUserId
        : null,
    blockers,
  };
}
