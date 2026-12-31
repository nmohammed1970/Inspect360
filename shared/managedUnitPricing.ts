/**
 * Authoritative managed-unit pricing math, shared by server and client.
 * All money values are integer pence, GBP, excluding VAT.
 *
 * Every pricing version (the original flat rate and the volume tiers) is expressed as the
 * same configuration shape, so there is one calculation for all of them.
 */

export type BillingCycle = "monthly" | "yearly";
export type CreditKind = "inspection" | "sms";

/** Units up to and including `upTo` are charged `unitMinor` per month. `null` = no upper limit. */
export type PricingBand = { upTo: number | null; unitMinor: number };
export type InspectionPack = { quantity: number; amountMinor: number };

export type ManagedUnitPricingConfig = {
  currency: "GBP";
  bands: PricingBand[];
  monthlyMinimumMinor: number;
  annualEnabled: boolean;
  /** `twelve_times_monthly`: 12 × the monthly total. `per_unit`: annualUnitMinor × units. */
  annualMode: "twelve_times_monthly" | "per_unit";
  annualUnitMinor: number;
  annualMinimumMinor: number;
  /** Largest portfolio with a public price. Above it, only an enterprise contract applies. */
  selfServeMaxUnits: number | null;
  inspectionsPerUnitPerYear: number;
  smsPerUnitPerMonth: number;
  /** Price of one extra AI inspection; the baseline for pack savings. */
  extraInspectionMinor: number;
  /** Empty = any quantity at extraInspectionMinor each. */
  inspectionPacks: InspectionPack[];
  smsUnitMinor: number;
  /** Empty = managed-unit customers use the general SMS pack catalogue. */
  smsPackSizes: number[];
};

/** Trial and first checkout capacity for a new operator organisation. */
export const DEFAULT_NEW_OPERATOR_CAPACITY = 25;
/** Enterprise contracts and enquiries start here. */
export const ENTERPRISE_MIN_UNITS = 501;
/** Credit purchases from here are quoted by sales. */
export const ENTERPRISE_MIN_CREDITS = 1001;
/** Absolute ceiling for any unit or quantity input. */
export const MAX_UNIT_INPUT = 1_000_000;

export const FLAT_PRICING: ManagedUnitPricingConfig = {
  currency: "GBP",
  bands: [{ upTo: null, unitMinor: 300 }],
  monthlyMinimumMinor: 7900,
  annualEnabled: true,
  annualMode: "per_unit",
  annualUnitMinor: 3600,
  annualMinimumMinor: 0,
  selfServeMaxUnits: null,
  inspectionsPerUnitPerYear: 4,
  smsPerUnitPerMonth: 0,
  extraInspectionMinor: 300,
  inspectionPacks: [],
  smsUnitMinor: 8,
  smsPackSizes: [],
};

export const TIERED_PRICING: ManagedUnitPricingConfig = {
  currency: "GBP",
  bands: [
    { upTo: 100, unitMinor: 300 },
    { upTo: 300, unitMinor: 250 },
    { upTo: 500, unitMinor: 200 },
  ],
  monthlyMinimumMinor: 7900,
  annualEnabled: true,
  annualMode: "twelve_times_monthly",
  annualUnitMinor: 0,
  annualMinimumMinor: 0,
  selfServeMaxUnits: 500,
  inspectionsPerUnitPerYear: 4,
  smsPerUnitPerMonth: 2,
  extraInspectionMinor: 300,
  inspectionPacks: [
    { quantity: 1, amountMinor: 300 },
    { quantity: 10, amountMinor: 2750 },
    { quantity: 50, amountMinor: 12500 },
    { quantity: 100, amountMinor: 22500 },
    { quantity: 500, amountMinor: 100000 },
    { quantity: 1000, amountMinor: 175000 },
  ],
  smsUnitMinor: 8,
  smsPackSizes: [250, 1000, 5000],
};

/** Raised for a quantity that is not a usable whole number or a pack that is not sold. */
export class PricingInputError extends Error {
  readonly code = "INVALID_QUANTITY";
  readonly status = 400;
}

/** Raised when a portfolio or credit purchase is above the public price list. Never carries a price. */
export class EnterpriseRequiredError extends Error {
  readonly code = "ENTERPRISE_REQUIRED";
  readonly status = 422;
  constructor(readonly quantity: number, readonly max: number, item: "units" | "credits" = "units") {
    super(`More than ${max.toLocaleString("en-GB")} ${item} needs a quotation from our sales team`);
  }
}

/** Accepts only a plain positive whole number, as a number or a digits-only string. */
export function parseWholeUnits(value: unknown): number {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^\d{1,7}$/.test(value.trim())
        ? Number(value.trim())
        : NaN;
  if (!Number.isInteger(n) || n < 1 || n > MAX_UNIT_INPUT) {
    throw new PricingInputError("Unit quantity must be a whole number of at least 1");
  }
  return n;
}

export function requiresEnterprise(units: number, config: ManagedUnitPricingConfig): boolean {
  return config.selfServeMaxUnits != null && units > config.selfServeMaxUnits;
}

export type BandLine = { from: number; to: number; units: number; unitMinor: number; amountMinor: number };

/** Graduated split of the units across the bands. */
export function bandLines(units: number, config: ManagedUnitPricingConfig): BandLine[] {
  const lines: BandLine[] = [];
  let floor = 0;
  for (const band of config.bands) {
    const to = Math.min(units, band.upTo ?? units);
    if (to <= floor) break;
    lines.push({
      from: floor + 1,
      to,
      units: to - floor,
      unitMinor: band.unitMinor,
      amountMinor: (to - floor) * band.unitMinor,
    });
    floor = to;
  }
  return lines;
}

/** Monthly charge. Throws EnterpriseRequiredError above the public price list. */
export function monthlyNetMinor(units: unknown, config: ManagedUnitPricingConfig): number {
  const n = parseWholeUnits(units);
  if (requiresEnterprise(n, config)) throw new EnterpriseRequiredError(n, config.selfServeMaxUnits!);
  const total = bandLines(n, config).reduce((sum, line) => sum + line.amountMinor, 0);
  return Math.max(config.monthlyMinimumMinor, total);
}

export function annualNetMinor(units: unknown, config: ManagedUnitPricingConfig): number {
  const monthly = monthlyNetMinor(units, config);
  return config.annualMode === "twelve_times_monthly"
    ? monthly * 12
    : Math.max(config.annualMinimumMinor, parseWholeUnits(units) * config.annualUnitMinor);
}

export function subscriptionNetMinor(
  units: unknown,
  cycle: BillingCycle,
  config: ManagedUnitPricingConfig,
): number {
  return cycle === "yearly" ? annualNetMinor(units, config) : monthlyNetMinor(units, config);
}

export function annualInspectionEntitlement(units: unknown, config: ManagedUnitPricingConfig): number {
  return parseWholeUnits(units) * config.inspectionsPerUnitPerYear;
}

export function quarterlyInspectionGrant(units: unknown, config: ManagedUnitPricingConfig): number {
  return Math.floor(annualInspectionEntitlement(units, config) / 4);
}

export function monthlySmsEntitlement(units: unknown, config: ManagedUnitPricingConfig): number {
  return parseWholeUnits(units) * config.smsPerUnitPerMonth;
}

export type SubscriptionPrice = {
  units: number;
  cycle: BillingCycle;
  currency: "GBP";
  netMinor: number;
  /** Net per unit per month, rounded to the nearest penny. For display only. */
  effectiveUnitMonthlyMinor: number;
  bands: BandLine[];
  minimumApplied: boolean;
  monthlyMinimumMinor: number;
  /** Compared with paying the first-band rate for every unit, with the same minimum. */
  savingsMonthlyMinor: number;
  savingsAnnualMinor: number;
  annualInspections: number;
  quarterlyInspections: number;
  monthlySms: number;
};

/** The full public quote for a portfolio. Throws for invalid or enterprise-only sizes. */
export function priceSubscription(
  unitsInput: unknown,
  cycle: BillingCycle,
  config: ManagedUnitPricingConfig,
): SubscriptionPrice {
  const units = parseWholeUnits(unitsInput);
  const monthly = monthlyNetMinor(units, config);
  const netMinor = subscriptionNetMinor(units, cycle, config);
  const flatMonthly = Math.max(config.monthlyMinimumMinor, units * config.bands[0].unitMinor);
  const savingsMonthlyMinor = flatMonthly - monthly;
  const bands = bandLines(units, config);
  return {
    units,
    cycle,
    currency: config.currency,
    netMinor,
    effectiveUnitMonthlyMinor: Math.round((cycle === "yearly" ? netMinor / 12 : netMinor) / units),
    bands,
    minimumApplied: bands.reduce((sum, line) => sum + line.amountMinor, 0) < config.monthlyMinimumMinor,
    monthlyMinimumMinor: config.monthlyMinimumMinor,
    savingsMonthlyMinor,
    savingsAnnualMinor: savingsMonthlyMinor * 12,
    annualInspections: annualInspectionEntitlement(units, config),
    quarterlyInspections: quarterlyInspectionGrant(units, config),
    monthlySms: monthlySmsEntitlement(units, config),
  };
}

export type PackPrice = {
  quantity: number;
  amountMinor: number;
  perCreditMinor: number;
  savingMinor: number;
};

export function describeInspectionPacks(config: ManagedUnitPricingConfig): PackPrice[] {
  return config.inspectionPacks.map((pack) => ({
    ...pack,
    perCreditMinor: pack.amountMinor / pack.quantity,
    savingMinor: pack.quantity * config.extraInspectionMinor - pack.amountMinor,
  }));
}

/** Price an AI inspection purchase. With packs configured, only listed quantities are sold. */
export function priceInspectionPack(quantity: unknown, config: ManagedUnitPricingConfig): PackPrice {
  const n = parseWholeUnits(quantity);
  if (config.inspectionPacks.length === 0) {
    return {
      quantity: n,
      amountMinor: n * config.extraInspectionMinor,
      perCreditMinor: config.extraInspectionMinor,
      savingMinor: 0,
    };
  }
  const packs = describeInspectionPacks(config);
  const largest = Math.max(...packs.map((p) => p.quantity));
  if (n > largest) throw new EnterpriseRequiredError(n, largest, "credits");
  const pack = packs.find((p) => p.quantity === n);
  if (!pack) throw new PricingInputError(`Choose one of the packs: ${packs.map((p) => p.quantity).join(", ")}`);
  return pack;
}

export function describeSmsPacks(config: ManagedUnitPricingConfig): PackPrice[] {
  return config.smsPackSizes.map((quantity) => ({
    quantity,
    amountMinor: quantity * config.smsUnitMinor,
    perCreditMinor: config.smsUnitMinor,
    savingMinor: 0,
  }));
}

export function priceSmsPack(quantity: unknown, config: ManagedUnitPricingConfig): PackPrice {
  const n = parseWholeUnits(quantity);
  const pack = describeSmsPacks(config).find((p) => p.quantity === n);
  if (!pack) throw new PricingInputError(`Choose one of the SMS packs: ${config.smsPackSizes.join(", ")}`);
  return pack;
}

/** Returns every problem that would make a configuration unsafe to sell from. */
export function validatePricingConfig(input: unknown): string[] {
  const c = (input ?? {}) as ManagedUnitPricingConfig;
  const problems: string[] = [];
  const pence = (value: unknown, label: string, min = 0) => {
    if (!Number.isInteger(value) || (value as number) < min || (value as number) > 100_000_000) {
      problems.push(`${label} must be a whole number of at least ${min}`);
    }
  };
  if (c.currency !== "GBP") problems.push("Currency must be GBP");
  if (!Array.isArray(c.bands) || c.bands.length === 0) {
    problems.push("At least one price band is required");
  } else {
    let previous = 0;
    c.bands.forEach((band, i) => {
      pence(band?.unitMinor, `Band ${i + 1} unit price`, 1);
      const last = i === c.bands.length - 1;
      if (band?.upTo == null) {
        if (!last) problems.push("Only the last band can be open-ended");
      } else if (!Number.isInteger(band.upTo) || band.upTo <= previous) {
        problems.push(`Band ${i + 1} must end above ${previous} units`);
      } else {
        previous = band.upTo;
      }
      if (i > 0 && band?.unitMinor > c.bands[i - 1]?.unitMinor) {
        problems.push(`Band ${i + 1} must not cost more per unit than the band before it`);
      }
    });
    const lastUpTo = c.bands[c.bands.length - 1]?.upTo ?? null;
    if ((c.selfServeMaxUnits ?? null) !== lastUpTo) {
      problems.push("The self-serve limit must equal the end of the last band");
    }
  }
  pence(c.monthlyMinimumMinor, "Monthly minimum");
  pence(c.annualUnitMinor, "Annual unit price", c.annualMode === "per_unit" ? 1 : 0);
  pence(c.annualMinimumMinor, "Annual minimum");
  if (c.annualMode !== "twelve_times_monthly" && c.annualMode !== "per_unit") {
    problems.push("Annual pricing mode is not recognised");
  }
  if (typeof c.annualEnabled !== "boolean") problems.push("Annual availability must be on or off");
  pence(c.inspectionsPerUnitPerYear, "Inspections per unit per year");
  if (Number.isInteger(c.inspectionsPerUnitPerYear) && c.inspectionsPerUnitPerYear % 4 !== 0) {
    problems.push("Inspections per unit per year must divide by 4 so quarterly grants are whole");
  }
  pence(c.smsPerUnitPerMonth, "SMS per unit per month");
  pence(c.extraInspectionMinor, "Extra inspection price", 1);
  pence(c.smsUnitMinor, "SMS price", 1);
  if (!Array.isArray(c.inspectionPacks)) {
    problems.push("Inspection packs must be a list");
  } else {
    let previous = { quantity: 0, amountMinor: 0 };
    c.inspectionPacks.forEach((pack, i) => {
      pence(pack?.quantity, `Pack ${i + 1} quantity`, 1);
      pence(pack?.amountMinor, `Pack ${i + 1} price`, 1);
      if (pack?.quantity <= previous.quantity || pack?.amountMinor <= previous.amountMinor) {
        problems.push(`Pack ${i + 1} must be larger and cost more in total than the pack before it`);
      }
      if (pack?.amountMinor > pack?.quantity * c.extraInspectionMinor) {
        problems.push(`Pack ${i + 1} costs more than buying credits singly`);
      }
      previous = pack ?? previous;
    });
  }
  if (!Array.isArray(c.smsPackSizes) || c.smsPackSizes.some((n) => !Number.isInteger(n) || n < 1)) {
    problems.push("SMS pack sizes must be whole numbers");
  }
  return problems;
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

export type CountableProperty = {
  id: string;
  blockId?: string | null;
  name?: string | null;
  offboarded?: boolean;
  inspectionOnly?: boolean;
  letMode?: string | null;
  managementLevel?: string | null;
  /** Explicit number of separately let rooms or beds; overrides the room list. */
  lettableUnits?: number | null;
  /** Property layout bedroom count, used when no bedroom records exist. */
  bedrooms?: number | null;
  /** Bedrooms only. Kitchens, gardens and other areas are never billable. */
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
    if (individual) {
      const label = property.name || property.id;
      const word = property.managementLevel === "bed" ? "Bed" : "Room";
      const numbered = (count: number) =>
        Array.from({ length: Math.max(1, count) }, (_, i) => ({
          id: `${property.id}#${i + 1}`,
          name: `${label} · ${word} ${i + 1}`,
        }));
      const lettable = property.lettableUnits
        ? numbered(property.lettableUnits)
        : property.rooms?.length
          ? property.rooms
          : numbered(property.bedrooms || 1);
      for (const room of lettable) {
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
