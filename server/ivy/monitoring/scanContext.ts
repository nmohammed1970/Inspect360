import { eq } from "drizzle-orm";
import { db } from "../../db";
import { organizations, properties } from "@shared/schema";
import { isCompanyModuleEnabled } from "@shared/companyModules";
import { getCurrentPolicy } from "../policyService";
import { resolveMonitorRules } from "../policyRules";
import type { ScanContext } from "./types";

export async function loadScanContext(organizationId: string): Promise<ScanContext> {
  const [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);

  const policy = await getCurrentPolicy(organizationId);
  const rules = resolveMonitorRules((policy.rulesJson || {}) as Record<string, unknown>);

  const propertyRows = await db
    .select({
      id: properties.id,
      name: properties.name,
      blockId: properties.blockId,
    })
    .from(properties)
    .where(eq(properties.organizationId, organizationId));

  const propertyName = new Map<string, string>();
  const propertyBlock = new Map<string, string | null>();
  for (const row of propertyRows) {
    propertyName.set(row.id, row.name);
    propertyBlock.set(row.id, row.blockId ?? null);
  }

  return {
    organizationId,
    now: new Date(),
    staleDays: rules.staleTaskDays,
    modules: {
      rentals: isCompanyModuleEnabled(org, "rentals"),
      tenancies: isCompanyModuleEnabled(org, "tenancies"),
      compliance: isCompanyModuleEnabled(org, "compliance"),
      maintenance: isCompanyModuleEnabled(org, "maintenance"),
      hmo: isCompanyModuleEnabled(org, "hmo_compliance"),
      communications: isCompanyModuleEnabled(org, "communications"),
      blockManagement: isCompanyModuleEnabled(org, "block_management"),
      inventory: isCompanyModuleEnabled(org, "block_management") && !!org?.bmInventoryEnabled,
    },
    propertyName,
    propertyBlock,
  };
}
