export function affectedAssignmentsForSharedAsset(input: {
  assetScope: "property" | "block";
  sourcePropertyId: string;
  blockPropertyIds: string[];
  assignments: Array<{ id: string; propertyId: string; isActive: boolean }>;
}) {
  const affectedProperties = new Set(
    input.assetScope === "block" ? input.blockPropertyIds : [input.sourcePropertyId],
  );
  return input.assignments
    .filter(
      (assignment) =>
        assignment.isActive && affectedProperties.has(assignment.propertyId),
    )
    .map((assignment) => assignment.id)
    .sort();
}

export function rentReminderEligibility(
  period: {
    status: string;
    amountDue: string | number;
    amountPaid: string | number;
    dueDate: Date;
  },
  suppressions: Array<{
    kind: "dispute" | "payment_arrangement";
    active: boolean;
  }>,
  now: Date,
) {
  const outstanding = Number(period.amountDue) - Number(period.amountPaid);
  if (period.status === "collected" || period.status === "waived" || outstanding <= 0) {
    return { eligible: false, reason: "settled" as const, outstanding: 0 };
  }
  const suppression = suppressions.find((entry) => entry.active);
  if (suppression) {
    return {
      eligible: false,
      reason: suppression.kind,
      outstanding: Math.max(0, outstanding),
    };
  }
  if (period.dueDate >= now) {
    return { eligible: false, reason: "not_due" as const, outstanding };
  }
  return { eligible: true, reason: "overdue" as const, outstanding };
}
