/**
 * Authoritative managed-unit pricing math.
 * All money values are integer pence. Callers must not use floats for charges.
 */

export type ManagedUnitRates = {
  currency: "GBP";
  monthlyUnitMinor: number;
  monthlyMinimumMinor: number;
  annualUnitMinor: number;
  annualMinimumMinor: number;
  extraInspectionMinor: number;
  annualEnabled: boolean;
  inspectionsPerUnitPerYear: number;
};

/** Trial and first checkout capacity for a new operator organisation. */
export const DEFAULT_NEW_OPERATOR_CAPACITY = 25;

export const DEFAULT_MANAGED_UNIT_RATES: ManagedUnitRates = {
  currency: "GBP",
  monthlyUnitMinor: 300,
  monthlyMinimumMinor: 7900,
  annualUnitMinor: 3600,
  annualMinimumMinor: 0,
  extraInspectionMinor: 300,
  annualEnabled: true,
  inspectionsPerUnitPerYear: 4,
};

export function parseWholeUnits(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < 1) {
    throw new Error("Unit quantity must be a whole number of at least 1");
  }
  return n;
}

export function monthlyNetMinor(units: unknown, rates: ManagedUnitRates = DEFAULT_MANAGED_UNIT_RATES): number {
  const n = parseWholeUnits(units);
  return Math.max(rates.monthlyMinimumMinor, n * rates.monthlyUnitMinor);
}

export function annualNetMinor(units: unknown, rates: ManagedUnitRates = DEFAULT_MANAGED_UNIT_RATES): number {
  const n = parseWholeUnits(units);
  return Math.max(rates.annualMinimumMinor, n * rates.annualUnitMinor);
}

export function subscriptionNetMinor(
  units: unknown,
  cycle: "monthly" | "yearly",
  rates: ManagedUnitRates = DEFAULT_MANAGED_UNIT_RATES,
): number {
  return cycle === "yearly" ? annualNetMinor(units, rates) : monthlyNetMinor(units, rates);
}

export function extraInspectionNetMinor(
  quantity: unknown,
  rates: ManagedUnitRates = DEFAULT_MANAGED_UNIT_RATES,
): number {
  const n = parseWholeUnits(quantity);
  return n * rates.extraInspectionMinor;
}

export function annualInspectionEntitlement(
  capacity: unknown,
  rates: ManagedUnitRates = DEFAULT_MANAGED_UNIT_RATES,
): number {
  return parseWholeUnits(capacity) * rates.inspectionsPerUnitPerYear;
}

export function quarterlyInspectionGrant(capacity: unknown): number {
  return parseWholeUnits(capacity);
}

/** Remaining fraction of an interval, clamped to 0..1. */
export function remainingFraction(now: Date, start: Date, end: Date): number {
  const startMs = start.getTime();
  const endMs = end.getTime();
  const nowMs = now.getTime();
  if (!(endMs > startMs)) return 0;
  if (nowMs <= startMs) return 1;
  if (nowMs >= endMs) return 0;
  return (endMs - nowMs) / (endMs - startMs);
}

/**
 * Cumulative fractional entitlement, rounded down once.
 * Returns the additional whole credits to issue now.
 */
export function additionalWholeCredits(input: {
  previousFractional: number;
  addedFractional: number;
  alreadyIssuedWhole: number;
}): { cumulativeFractional: number; issueNow: number } {
  const cumulativeFractional = input.previousFractional + input.addedFractional;
  const whole = Math.floor(cumulativeFractional + 1e-9);
  return {
    cumulativeFractional,
    issueNow: Math.max(0, whole - input.alreadyIssuedWhole),
  };
}

export type CountableProperty = {
  id: string;
  blockId?: string | null;
  name?: string | null;
  offboarded?: boolean;
  inspectionOnly?: boolean;
  offlineRetained?: boolean;
  letMode?: string | null;
  managementLevel?: string | null;
  hmoClassification?: string | null;
  rooms?: Array<{ id: string; name?: string | null }>;
};

export type CountableBlock = {
  id: string;
  name?: string | null;
  offboarded?: boolean;
  status?: string | null;
};

export type CountedUnit = {
  sourceType: "property" | "room" | "block";
  sourceId: string;
  propertyId?: string | null;
  blockId?: string | null;
  managementLevel: "whole_home" | "room" | "bed";
  billable: boolean;
  exclusionReason: string | null;
  label: string;
};

export function countManagedUnits(input: {
  properties: CountableProperty[];
  blocks: CountableBlock[];
}): { billableCount: number; units: CountedUnit[] } {
  const units: CountedUnit[] = [];
  const blockById = new Map(input.blocks.map((b) => [b.id, b]));

  for (const block of input.blocks) {
    units.push({
      sourceType: "block",
      sourceId: block.id,
      blockId: block.id,
      managementLevel: "whole_home",
      billable: false,
      exclusionReason: "parent_block",
      label: block.name || block.id,
    });
  }

  for (const property of input.properties) {
    const block = property.blockId ? blockById.get(property.blockId) : undefined;
    const blockOff = Boolean(block?.offboarded || block?.status === "archived");
    if (property.offboarded || blockOff) {
      units.push({
        sourceType: "property",
        sourceId: property.id,
        propertyId: property.id,
        blockId: property.blockId,
        managementLevel: "whole_home",
        billable: false,
        exclusionReason: "offboarded",
        label: property.name || property.id,
      });
      continue;
    }
    if (property.inspectionOnly) {
      units.push({
        sourceType: "property",
        sourceId: property.id,
        propertyId: property.id,
        blockId: property.blockId,
        managementLevel: "whole_home",
        billable: false,
        exclusionReason: "inspection_only",
        label: property.name || property.id,
      });
      continue;
    }

    const individual =
      property.letMode === "individual" ||
      property.managementLevel === "room" ||
      property.managementLevel === "bed";
    const rooms = property.rooms || [];
    if (individual && rooms.length > 0) {
      for (const room of rooms) {
        units.push({
          sourceType: "room",
          sourceId: room.id,
          propertyId: property.id,
          blockId: property.blockId,
          managementLevel: property.managementLevel === "bed" ? "bed" : "room",
          billable: true,
          exclusionReason: null,
          label: room.name || room.id,
        });
      }
      units.push({
        sourceType: "property",
        sourceId: property.id,
        propertyId: property.id,
        blockId: property.blockId,
        managementLevel: "whole_home",
        billable: false,
        exclusionReason: "parent_property",
        label: property.name || property.id,
      });
      continue;
    }

    units.push({
      sourceType: "property",
      sourceId: property.id,
      propertyId: property.id,
      blockId: property.blockId,
      managementLevel: "whole_home",
      billable: true,
      exclusionReason: null,
      label: property.name || property.id,
    });
  }

  return {
    billableCount: units.filter((u) => u.billable).length,
    units,
  };
}
