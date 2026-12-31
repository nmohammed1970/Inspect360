/** Who pays for an item in a check-in / check-out comparison report. Nobody does until a person decides. */
export const LIABILITY_LABELS = {
  tenant: "Tenant Liable",
  landlord: "Landlord Responsible",
  shared: "Shared Responsibility",
  waived: "Waived",
} as const;
export type LiabilityDecision = keyof typeof LIABILITY_LABELS;
export const NOT_DECIDED = "Not decided yet";
export const AI_LABEL = "AI suggestion, check before use";

type Item = { liabilityDecision?: string | null; finalCost?: string | number | null };

export function decisionOf(item: Item): LiabilityDecision | null {
  const decision = Object.keys(LIABILITY_LABELS).find((key) => key === item.liabilityDecision);
  return (decision as LiabilityDecision | undefined) ?? null;
}

export const liabilityLabel = (item: Item) => {
  const decision = decisionOf(item);
  return decision ? LIABILITY_LABELS[decision] : NOT_DECIDED;
};

/** Number of items and cost after depreciation for each decision, and for items still waiting for one. */
export function liabilityTotals(items: Item[]) {
  const totals = Object.fromEntries(
    [...Object.keys(LIABILITY_LABELS), "undecided"].map((key) => [key, { count: 0, amount: 0 }]),
  ) as Record<LiabilityDecision | "undecided", { count: number; amount: number }>;
  for (const item of items) {
    const total = totals[decisionOf(item) ?? "undecided"];
    total.count += 1;
    total.amount += Number(item.finalCost) || 0;
  }
  return totals;
}

/** True when the check-out photos have nothing to be compared with. */
export function lacksCheckInPhotos(photos: { checkInPhotos?: unknown[] | null; checkOutPhotos?: unknown[] | null }): boolean {
  return !photos.checkInPhotos?.length && Boolean(photos.checkOutPhotos?.length);
}
export const NO_CHECK_IN_PHOTOS =
  "There are no check-in photos for this item, so its condition at move-in cannot be shown.";
