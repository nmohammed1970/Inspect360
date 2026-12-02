/**
 * Org-scoped company feature modules (not marketplace billable packs).
 *
 * Dependency strategy (no cascade-disable of Properties/Blocks/Inspections):
 * - Tenancies OFF → Rentals is also treated as OFF (rent is tied to tenant assignments).
 * - Tenancies OFF → Communications is also treated as OFF (cases are tenant/tenancy-linked).
 * - Tenancies OFF → Community (operator moderation + tenant portal community) is also OFF.
 *   Community has no separate Internal Module toggle; it follows Tenancies.
 * - Rentals OFF → hide finance tabs/actions/settings/jobs; tenancy assignments still work.
 * - Compliance OFF → hide compliance nav/tabs/reports/alerts; skip certificate→compliance
 *   auto-link; inspections continue. Maintenance is a separate toggle.
 * - Maintenance OFF → hide requests, work orders, inspection Log Maintenance, tenant
 *   maintenance; inspections/compliance continue.
 * - HMO Compliance OFF → hide HMO Intelligence nav/tabs/APIs; generic compliance docs continue.
 * Disabling never deletes rows; re-enable restores access to existing data.
 */

export const COMPANY_MODULE_KEYS = [
  "rentals",
  "tenancies",
  "compliance",
  "maintenance",
  "hmo_compliance",
  "communications",
  "block_management",
] as const;

export type CompanyModuleKey = (typeof COMPANY_MODULE_KEYS)[number];

/** Modules that require a Property Management plan (locked on AI Inspections plans). */
export const PROPERTY_PLAN_REQUIRED_MODULES: readonly CompanyModuleKey[] = COMPANY_MODULE_KEYS;

export const PROPERTY_BUNDLE_UPGRADE_MESSAGE =
  "Please upgrade your plan to Property Management to unlock these.";

export const MODULE_NOT_ON_PLAN_MESSAGE =
  "This module isn't included in your current plan.";

export const MODULE_ADDON_REQUIRED_MESSAGE =
  "This module is an add-on on your plan. Add it from Billing to turn it on.";

const AI_PLAN_ACTIVE_STATUSES = new Set([
  "trialing",
  "active",
  "past_due",
  "read_only",
  "unpaid",
]);

/** AI Inspections catalog plan codes (ai_payg, ai_inspector, …). */
export function isAiInspectionsPlanCode(planCode: string | null | undefined): boolean {
  if (!planCode || planCode === "pending") return false;
  return planCode.startsWith("ai_");
}

/** Property Management catalog plan codes (pm_essentials, …). */
export function isPropertyManagementPlanCode(planCode: string | null | undefined): boolean {
  if (!planCode || planCode === "pending") return false;
  return planCode.startsWith("pm_");
}

/**
 * True when the org is on an active AI Inspections subscription —
 * Internal Modules (tenancies/rentals/compliance/maintenance/HMO) stay locked OFF.
 */
export function companyModulesLockedByAiPlan(
  planCode: string | null | undefined,
  planStatus?: string | null,
): boolean {
  if (!isAiInspectionsPlanCode(planCode)) return false;
  if (planStatus == null || planStatus === "") return true;
  return AI_PLAN_ACTIVE_STATUSES.has(planStatus);
}

export type CompanyModulePlanContext = {
  planCode?: string | null;
  planStatus?: string | null;
};

/** Flags forced OFF while an AI Inspections plan is active. */
export function aiPlanForcedCompanyModuleFlags(): {
  rentalsEnabled: false;
  tenanciesEnabled: false;
  complianceEnabled: false;
  maintenanceEnabled: false;
  hmoComplianceEnabled: false;
  communicationsEnabled: false;
  blockManagementEnabled: false;
} {
  return {
    rentalsEnabled: false,
    tenanciesEnabled: false,
    complianceEnabled: false,
    maintenanceEnabled: false,
    hmoComplianceEnabled: false,
    communicationsEnabled: false,
    blockManagementEnabled: false,
  };
}

export type CompanyModuleFlags = {
  rentalsEnabled?: boolean | null;
  tenanciesEnabled?: boolean | null;
  complianceEnabled?: boolean | null;
  maintenanceEnabled?: boolean | null;
  /** Opt-in HMO Compliance Intelligence (default OFF). */
  hmoComplianceEnabled?: boolean | null;
  /** Communications Hub (default ON). */
  communicationsEnabled?: boolean | null;
  /** Block Management V2 portfolio / workspace (default OFF). */
  blockManagementEnabled?: boolean | null;
};

const FLAG_BY_KEY: Record<CompanyModuleKey, keyof CompanyModuleFlags> = {
  rentals: "rentalsEnabled",
  tenancies: "tenanciesEnabled",
  compliance: "complianceEnabled",
  maintenance: "maintenanceEnabled",
  hmo_compliance: "hmoComplianceEnabled",
  communications: "communicationsEnabled",
  block_management: "blockManagementEnabled",
};

function flagOn(value: boolean | null | undefined): boolean {
  return value !== false;
}

/**
 * Whether a company module is enabled for an organization.
 * Missing/null flags default to enabled (backward compatible) except
 * `hmo_compliance` and `block_management`, which are opt-in (must be explicitly true).
 * Rentals and Communications require Tenancies — if Tenancies is OFF, both are OFF.
 * When `plan` is an active AI Inspections subscription, all company modules are OFF.
 */
export function isCompanyModuleEnabled(
  org: CompanyModuleFlags | null | undefined,
  key: CompanyModuleKey,
  plan?: CompanyModulePlanContext | null,
): boolean {
  if (!org) return false;
  if (companyModulesLockedByAiPlan(plan?.planCode, plan?.planStatus)) {
    return false;
  }
  if (key === "rentals") {
    return flagOn(org.rentalsEnabled) && flagOn(org.tenanciesEnabled);
  }
  if (key === "communications") {
    return flagOn(org.communicationsEnabled) && flagOn(org.tenanciesEnabled);
  }
  if (key === "hmo_compliance") {
    return org.hmoComplianceEnabled === true;
  }
  if (key === "block_management") {
    return org.blockManagementEnabled === true;
  }
  return flagOn(org[FLAG_BY_KEY[key]]);
}

/**
 * Community has no separate Internal Module — it follows Tenancies
 * (operator Community nav + tenant portal community).
 */
export function isCommunityEnabled(
  org: CompanyModuleFlags | null | undefined,
  plan?: CompanyModulePlanContext | null,
): boolean {
  return isCompanyModuleEnabled(org, "tenancies", plan);
}

/**
 * Coerce flags for persistence: Tenancies OFF forces Rentals and Communications OFF.
 */
export function normalizeCompanyModuleFlags(input: {
  rentalsEnabled?: boolean;
  tenanciesEnabled?: boolean;
  complianceEnabled?: boolean;
  maintenanceEnabled?: boolean;
  hmoComplianceEnabled?: boolean;
  communicationsEnabled?: boolean;
  blockManagementEnabled?: boolean;
}): {
  rentalsEnabled?: boolean;
  tenanciesEnabled?: boolean;
  complianceEnabled?: boolean;
  maintenanceEnabled?: boolean;
  hmoComplianceEnabled?: boolean;
  communicationsEnabled?: boolean;
  blockManagementEnabled?: boolean;
} {
  const out: {
    rentalsEnabled?: boolean;
    tenanciesEnabled?: boolean;
    complianceEnabled?: boolean;
    maintenanceEnabled?: boolean;
    hmoComplianceEnabled?: boolean;
    communicationsEnabled?: boolean;
    blockManagementEnabled?: boolean;
  } = {};

  if (typeof input.tenanciesEnabled === "boolean") {
    out.tenanciesEnabled = input.tenanciesEnabled;
  }
  if (typeof input.complianceEnabled === "boolean") {
    out.complianceEnabled = input.complianceEnabled;
  }
  if (typeof input.maintenanceEnabled === "boolean") {
    out.maintenanceEnabled = input.maintenanceEnabled;
  }
  if (typeof input.hmoComplianceEnabled === "boolean") {
    out.hmoComplianceEnabled = input.hmoComplianceEnabled;
  }
  if (typeof input.blockManagementEnabled === "boolean") {
    out.blockManagementEnabled = input.blockManagementEnabled;
  }

  const tenanciesOn =
    typeof input.tenanciesEnabled === "boolean" ? input.tenanciesEnabled : true;

  if (typeof input.rentalsEnabled === "boolean" || typeof input.tenanciesEnabled === "boolean") {
    const rentalsRequested =
      typeof input.rentalsEnabled === "boolean" ? input.rentalsEnabled : true;
    out.rentalsEnabled = tenanciesOn ? rentalsRequested : false;
  }

  if (
    typeof input.communicationsEnabled === "boolean" ||
    typeof input.tenanciesEnabled === "boolean"
  ) {
    const communicationsRequested =
      typeof input.communicationsEnabled === "boolean" ? input.communicationsEnabled : true;
    out.communicationsEnabled = tenanciesOn ? communicationsRequested : false;
  }

  return out;
}

export function companyModuleFlagField(key: CompanyModuleKey): keyof CompanyModuleFlags {
  return FLAG_BY_KEY[key];
}

export type CatalogModuleFlag = boolean | "addon";

export type CompanyModuleAccessReason = "included" | "not_included" | "addon";

export type CompanyModuleAccess = {
  allowed: boolean;
  reason: CompanyModuleAccessReason;
};

/**
 * Which Internal Modules a catalog plan lets the org turn on.
 * null = no per-module restriction (no plan, or an empty module map such as Enterprise).
 * `tenant_portal` covers Tenancies and Rentals. `work_orders` is Maintenance. `hmo` is HMO Compliance.
 */
export function companyModuleAccessFromPlan(
  modules: Record<string, CatalogModuleFlag> | null | undefined,
  opts?: { hmoAddon?: boolean },
): Record<CompanyModuleKey, CompanyModuleAccess> | null {
  if (!modules || Object.keys(modules).length === 0) return null;

  const flag = (
    value: CatalogModuleFlag | undefined,
    addonActive = false,
  ): CompanyModuleAccess => {
    if (value === true) return { allowed: true, reason: "included" };
    if (value === "addon") {
      return addonActive
        ? { allowed: true, reason: "included" }
        : { allowed: false, reason: "addon" };
    }
    return { allowed: false, reason: "not_included" };
  };

  const tenantPortal = flag(modules.tenant_portal);
  return {
    tenancies: tenantPortal,
    rentals: tenantPortal,
    compliance: flag(modules.compliance),
    maintenance: flag(modules.work_orders),
    hmo_compliance: flag(modules.hmo, !!opts?.hmoAddon),
    // Communications follows property-management inclusion (work orders / tenant portal).
    communications: flag(modules.communications ?? modules.work_orders ?? true),
    // Block Management follows PM inclusion (work orders / compliance) unless explicitly set.
    block_management: flag(
      modules.block_management ?? modules.work_orders ?? modules.compliance ?? true,
    ),
  };
}

export function companyModuleLockMessage(
  access: CompanyModuleAccess | null | undefined,
): string | null {
  if (!access || access.allowed) return null;
  return access.reason === "addon"
    ? MODULE_ADDON_REQUIRED_MESSAGE
    : MODULE_NOT_ON_PLAN_MESSAGE;
}

/** Which report surfaces to include for an org (disabled modules stay hidden). */
export type ReportModuleSurfaces = {
  includeTenancies: boolean;
  includeCompliance: boolean;
  includeMaintenance: boolean;
  includeHmoCompliance: boolean;
};

export function reportModuleSurfaces(
  org: CompanyModuleFlags | null | undefined,
): ReportModuleSurfaces {
  return {
    includeTenancies: isCompanyModuleEnabled(org, "tenancies"),
    includeCompliance: isCompanyModuleEnabled(org, "compliance"),
    includeMaintenance: isCompanyModuleEnabled(org, "maintenance"),
    includeHmoCompliance: isCompanyModuleEnabled(org, "hmo_compliance"),
  };
}

export const COMPANY_MODULE_META: Record<
  CompanyModuleKey,
  { label: string; description: string }
> = {
  rentals: {
    label: "Rentals",
    description:
      "Finance › Rent management ledger (schedules, receipts, arrears, statements), plus deposits, expenses, and rent reminders. Requires Tenancies.",
  },
  tenancies: {
    label: "Tenancies",
    description:
      "Manage tenancy assignments, tenant records, and tenant-related workflows. Turning this off also disables Rentals, Communications, and Community.",
  },
  compliance: {
    label: "Compliance",
    description:
      "Manage compliance documents, certificates, and compliance reports",
  },
  maintenance: {
    label: "Maintenance",
    description:
      "Manage maintenance requests, work orders, and logging issues from inspections. Turning this off also hides maintenance in the tenant portal.",
  },
  hmo_compliance: {
    label: "HMO Compliance",
    description:
      "HMO Compliance Intelligence: licence upload, extraction, assessments, findings, remediation cases, and portfolio oversight. Opt-in; turning off hides HMO screens without deleting data.",
  },
  communications: {
    label: "Communications",
    description:
      "Operational inbox for tenant requests across categories, with assignment, approvals, and linked maintenance. Requires Tenancies. Enabled by default; turning off hides Communications without deleting cases.",
  },
  block_management: {
    label: "Block Management",
    description:
      "Portfolio overview and block workspace projections over existing Blocks, Compliance, Maintenance, and Assets. Opt-in; legacy Blocks CRUD stays available when off.",
  },
};
