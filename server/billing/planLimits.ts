import { eq } from "drizzle-orm";
import { db } from "../db";
import {
  billingAddons,
  billingPlans,
  billingSubscriptions,
} from "@shared/billingCatalogSchema";
import { storage } from "../storage";
import * as catalog from "./catalogService";
import { getUncachableStripeClient } from "../stripeClient";
import { grantPdfCredits } from "./creditRules";

export type LimitCheckResult =
  | { ok: true }
  | {
      ok: false;
      code: "property_limit" | "user_limit" | "read_only" | "no_plan" | "capacity_exceeded" | "building_archived";
      message: string;
      max?: number;
      current?: number;
      action?: "upgrade" | "add_pack" | "enquire" | "portal";
    };

export async function getOrgBillingSubscription(organizationId: string) {
  const [sub] = await db
    .select()
    .from(billingSubscriptions)
    .where(eq(billingSubscriptions.organizationId, organizationId))
    .limit(1);
  return sub ?? null;
}

export async function getPlanForOrg(organizationId: string) {
  const { ensureOperatorOnManagedUnit } = await import("./managedUnitService");
  await ensureOperatorOnManagedUnit(organizationId);
  const sub = await getOrgBillingSubscription(organizationId);
  if (!sub) return { sub: null, plan: null };
  // Incomplete / placeholder rows are not an active plan — checkout must finish first
  if (
    !sub.planCode ||
    sub.planCode === "pending" ||
    sub.status === "incomplete" ||
    sub.status === "incomplete_expired"
  ) {
    return { sub, plan: null };
  }
  const [plan] = await db
    .select()
    .from(billingPlans)
    .where(eq(billingPlans.code, sub.planCode))
    .limit(1);
  return { sub, plan: plan ?? null };
}

export async function effectivePropertyLimit(organizationId: string): Promise<number | null> {
  const { ensureOperatorOnManagedUnit, isInspectionCompanyPlan } = await import("./managedUnitService");
  const converted = await ensureOperatorOnManagedUnit(organizationId);
  if (converted?.pricingModel === "managed_unit" && !isInspectionCompanyPlan(converted.planCode)) {
    return converted.subscribedCapacity ?? null;
  }
  const { sub, plan } = await getPlanForOrg(organizationId);
  if (!plan) return null;
  if (plan.maxProperties == null) return null;
  const packs = sub?.propertyPacks || 0;
  const perPack = 10;
  const ceiling = Number(await catalog.getConfigValue("max_properties_with_packs", "250"));
  const withPacks = plan.maxProperties + packs * perPack;
  return Math.min(withPacks, ceiling);
}

export async function effectiveUserLimit(organizationId: string): Promise<number | null> {
  const { ensureOperatorOnManagedUnit, isInspectionCompanyPlan } = await import("./managedUnitService");
  const converted = await ensureOperatorOnManagedUnit(organizationId);
  if (converted?.pricingModel === "managed_unit" && !isInspectionCompanyPlan(converted.planCode)) {
    return null;
  }
  const { sub, plan } = await getPlanForOrg(organizationId);
  if (!plan) return null;
  if (plan.maxUsers == null) return null;
  return plan.maxUsers + (sub?.extraUsers || 0);
}

export async function assertCanAddProperty(organizationId: string, blockId?: string | null): Promise<LimitCheckResult> {
  const { ensureOperatorOnManagedUnit, isBlockArchived } = await import("./managedUnitService");
  if (await isBlockArchived(blockId)) {
    return { ok: false, code: "building_archived", message: "This building is archived. Restore it before adding homes." };
  }
  await ensureOperatorOnManagedUnit(organizationId);
  const sub = await getOrgBillingSubscription(organizationId);
  if (sub?.status === "read_only" || sub?.status === "canceled" || sub?.status === "grace_expired") {
    return {
      ok: false,
      code: "read_only",
      message: "Billing is read-only. Update payment or reactivate to add properties.",
      action: "portal",
    };
  }
  if (sub?.pricingModel === "managed_unit") {
    const { assertCanAddManagedCapacity } = await import("./managedUnitService");
    const capacity = await assertCanAddManagedCapacity(organizationId);
    if (!capacity.ok) {
      return {
        ok: false,
        code: capacity.code === "read_only" ? "read_only" : "capacity_exceeded",
        message: capacity.message || "Managed-unit capacity reached.",
        action: "upgrade",
      };
    }
    return { ok: true };
  }
  const max = await effectivePropertyLimit(organizationId);
  if (max == null) return { ok: true };
  const props = await storage.getPropertiesByOrganization?.(organizationId);
  const current = Array.isArray(props) ? props.length : 0;
  if (current >= max) {
    const { plan } = await getPlanForOrg(organizationId);
    const action =
      plan?.allowsPropertyPacks ? "add_pack" : plan?.enquireOnly ? "enquire" : "upgrade";
    return {
      ok: false,
      code: "property_limit",
      message: `Property limit reached (${current}/${max}).`,
      max,
      current,
      action,
    };
  }
  return { ok: true };
}

export async function assertCanAddUser(organizationId: string): Promise<LimitCheckResult> {
  const sub = await getOrgBillingSubscription(organizationId);
  if (sub?.status === "read_only" || sub?.status === "canceled") {
    return {
      ok: false,
      code: "read_only",
      message: "Billing is read-only. Update payment to add users.",
      action: "portal",
    };
  }
  const max = await effectiveUserLimit(organizationId);
  if (max == null) return { ok: true };
  // Count non-tenant members
  const members = await storage.getUsersByOrganization(organizationId);
  const current = members.filter(
    (m) => m.role !== "tenant" && m.role !== "landlord",
  ).length;
  if (current >= max) {
    const { plan } = await getPlanForOrg(organizationId);
    return {
      ok: false,
      code: "user_limit",
      message: `User limit reached (${current}/${max}).`,
      max,
      current,
      action: plan?.allowsExtraUsers ? "add_pack" : "upgrade",
    };
  }
  return { ok: true };
}

export async function isModuleAvailableOnPlan(
  organizationId: string,
  moduleKey: string,
): Promise<{ available: boolean; viaAddon?: boolean; planName?: string }> {
  const { plan, sub } = await getPlanForOrg(organizationId);
  if (sub?.pricingModel === "managed_unit" && !(sub.planCode || "").startsWith("ai_")) {
    return { available: true, planName: "Inspect360 + IVY" };
  }
  if (!plan) return { available: true }; // legacy admin-managed
  const modules = (plan.modulesJson || {}) as Record<string, boolean | "addon">;
  const flag = modules[moduleKey];
  if (flag === true) return { available: true, planName: plan.name };
  if (flag === "addon") {
    if (moduleKey === "hmo_compliance" && sub?.hmoAddon) {
      return { available: true, viaAddon: true, planName: plan.name };
    }
    return { available: false, viaAddon: true, planName: plan.name };
  }
  return { available: false, planName: plan.name };
}

export async function addPropertyPacks(input: {
  organizationId: string;
  userId: string;
  quantity: number;
}): Promise<{ packs: number; creditsGranted: number }> {
  const qty = Math.floor(input.quantity);
  if (qty < 1) {
    const err: any = new Error("quantity must be >= 1");
    err.status = 400;
    throw err;
  }
  const ceiling = Number(await catalog.getConfigValue("property_pack_ceiling", "15"));
  const { sub, plan } = await getPlanForOrg(input.organizationId);
  if (sub?.pricingModel === "managed_unit") {
    const err: any = new Error("Operator billing uses managed-unit capacity instead of property packs");
    err.status = 400;
    throw err;
  }
  if (!sub || !plan?.allowsPropertyPacks) {
    const err: any = new Error("Property packs not available on this plan");
    err.status = 400;
    throw err;
  }
  const newTotal = (sub.propertyPacks || 0) + qty;
  if (newTotal > ceiling) {
    const err: any = new Error(`Property packs capped at ${ceiling}`);
    err.status = 400;
    throw err;
  }

  const [addon] = await db
    .select()
    .from(billingAddons)
    .where(eq(billingAddons.code, "addon_props10"))
    .limit(1);
  if (!addon) {
    const err: any = new Error("Property pack addon not configured");
    err.status = 500;
    throw err;
  }

  const cycle = (sub.cycle === "monthly" ? "monthly" : "yearly") as "monthly" | "yearly";
  const amountMinor =
    cycle === "yearly" ? addon.yearlyAmountMinor || 25000 : addon.monthlyAmountMinor || 2500;
  const lookupKey =
    (cycle === "yearly" ? addon.stripeLookupKeyYear : addon.stripeLookupKeyMonth) ||
    `addon_props10_${cycle === "yearly" ? "year" : "month"}`;

  if (sub.stripeSubscriptionId) {
    const { setSubscriptionAddonQuantity } = await import("./stripeAddonItems");
    await setSubscriptionAddonQuantity({
      stripeSubscriptionId: sub.stripeSubscriptionId,
      lookupKey,
      name: addon.name,
      amountMinor,
      cycle,
      quantity: newTotal,
      metadata: { addonCode: "addon_props10", organizationId: input.organizationId },
    });
  }

  // Mid-cycle proration for credits (shared pure helper)
  const { proratedPackInspectionCredits } = await import("@shared/billingFinancialMath");
  const periodEnd = sub.periodEnd ? new Date(sub.periodEnd).getTime() : Date.now();
  const periodStart = sub.periodStart ? new Date(sub.periodStart).getTime() : Date.now();
  const inspPer =
    cycle === "yearly"
      ? (addon.inspectionsPerYear || 30) * qty
      : (addon.inspectionsPerMonth || 2) * qty;
  const creditsGranted = proratedPackInspectionCredits({
    inspectionsForFullPeriod: inspPer,
    periodStartMs: periodStart,
    periodEndMs: periodEnd || periodStart + 1,
    nowMs: Date.now(),
  });
  if (creditsGranted > 0) {
    await grantPdfCredits({
      organizationId: input.organizationId,
      kind: "inspection",
      quantity: creditsGranted,
      source: "addon_pack",
      expiryMonths: cycle === "yearly" ? undefined : 3,
      expiresAt: cycle === "yearly" ? sub.periodEnd : undefined,
      metadata: { propertyPacks: qty, prorated: true },
    });
  }

  const [updated] = await db
    .update(billingSubscriptions)
    .set({
      propertyPacks: newTotal,
      updatedAt: new Date(),
    })
    .where(eq(billingSubscriptions.organizationId, input.organizationId))
    .returning();

  await catalog.writeBillingAudit({
    actorType: "user",
    actorId: input.userId,
    organizationId: input.organizationId,
    action: "addon.property_packs",
    after: { packs: updated.propertyPacks, creditsGranted },
  });

  return { packs: updated.propertyPacks, creditsGranted };
}

export async function setExtraUsers(input: {
  organizationId: string;
  userId: string;
  extraUsers: number;
}) {
  const n = Math.max(0, Math.floor(input.extraUsers));
  const { sub, plan } = await getPlanForOrg(input.organizationId);
  if (sub?.pricingModel === "managed_unit") {
    const err: any = new Error("Operator billing includes users with the managed-unit subscription");
    err.status = 400;
    throw err;
  }
  if (!sub || !plan?.allowsExtraUsers) {
    const err: any = new Error("Extra users not available on this plan");
    err.status = 400;
    throw err;
  }

  const [addon] = await db
    .select()
    .from(billingAddons)
    .where(eq(billingAddons.code, "addon_user"))
    .limit(1);

  if (addon && sub.stripeSubscriptionId) {
    const cycle = (sub.cycle === "monthly" ? "monthly" : "yearly") as "monthly" | "yearly";
    const amountMinor =
      cycle === "yearly" ? addon.yearlyAmountMinor || 10000 : addon.monthlyAmountMinor || 1000;
    const lookupKey =
      (cycle === "yearly" ? addon.stripeLookupKeyYear : addon.stripeLookupKeyMonth) ||
      `addon_user_${cycle === "yearly" ? "year" : "month"}`;
    const { setSubscriptionAddonQuantity } = await import("./stripeAddonItems");
    await setSubscriptionAddonQuantity({
      stripeSubscriptionId: sub.stripeSubscriptionId,
      lookupKey,
      name: addon.name,
      amountMinor,
      cycle,
      quantity: n,
      metadata: { addonCode: "addon_user", organizationId: input.organizationId },
    });
  }

  const [updated] = await db
    .update(billingSubscriptions)
    .set({ extraUsers: n, updatedAt: new Date() })
    .where(eq(billingSubscriptions.organizationId, input.organizationId))
    .returning();
  await catalog.writeBillingAudit({
    actorType: "user",
    actorId: input.userId,
    organizationId: input.organizationId,
    action: "addon.extra_users",
    after: { extraUsers: n },
  });
  return updated;
}

export async function setHmoAddon(input: {
  organizationId: string;
  userId: string;
  enabled: boolean;
}) {
  const { sub, plan } = await getPlanForOrg(input.organizationId);
  if (sub?.pricingModel === "managed_unit") {
    const err: any = new Error("HMO Compliance is included with the managed-unit subscription");
    err.status = 400;
    throw err;
  }
  if (!sub) {
    const err: any = new Error("No billing subscription");
    err.status = 400;
    throw err;
  }

  const [addon] = await db
    .select()
    .from(billingAddons)
    .where(eq(billingAddons.code, "addon_hmo"))
    .limit(1);

  const freeOnPlan =
    !!addon &&
    Array.isArray(addon.includedFreeOnPlansJson) &&
    (addon.includedFreeOnPlansJson as string[]).includes(sub.planCode);
  const includedInPlan = (plan?.modulesJson as any)?.hmo === true;

  if (addon && sub.stripeSubscriptionId && !freeOnPlan && !includedInPlan) {
    const cycle = (sub.cycle === "monthly" ? "monthly" : "yearly") as "monthly" | "yearly";
    const amountMinor =
      cycle === "yearly" ? addon.yearlyAmountMinor || 29000 : addon.monthlyAmountMinor || 2900;
    const lookupKey =
      (cycle === "yearly" ? addon.stripeLookupKeyYear : addon.stripeLookupKeyMonth) ||
      `addon_hmo_${cycle === "yearly" ? "year" : "month"}`;
    const { setSubscriptionAddonQuantity } = await import("./stripeAddonItems");
    await setSubscriptionAddonQuantity({
      stripeSubscriptionId: sub.stripeSubscriptionId,
      lookupKey,
      name: addon.name,
      amountMinor,
      cycle,
      quantity: input.enabled ? 1 : 0,
      metadata: { addonCode: "addon_hmo", organizationId: input.organizationId },
    });
  }

  const [updated] = await db
    .update(billingSubscriptions)
    .set({ hmoAddon: input.enabled, updatedAt: new Date() })
    .where(eq(billingSubscriptions.organizationId, input.organizationId))
    .returning();

  await applyPlanModulesToOrg(input.organizationId, {
    forceHmo: input.enabled || freeOnPlan || includedInPlan,
  });

  await catalog.writeBillingAudit({
    actorType: "user",
    actorId: input.userId,
    organizationId: input.organizationId,
    action: input.enabled ? "addon.hmo_enabled" : "addon.hmo_disabled",
  });
  return updated;
}

/** Billing statuses that keep paid product access (past_due = payment-failure grace). */
export const BILLING_PAID_ACCESS_STATUSES = new Set([
  "active",
  "trialing",
  "past_due",
]);

/** Canceled / failed / locked — must not keep plan company modules or paid mutations. */
export function isBillingPaidAccessBlocked(
  status: string | null | undefined,
): boolean {
  if (!status) return false;
  return (
    status === "canceled" ||
    status === "read_only" ||
    status === "incomplete_expired" ||
    status === "unpaid"
  );
}

export async function stripPlanCompanyModules(organizationId: string): Promise<void> {
  await storage.updateOrganization(organizationId, {
    complianceEnabled: false,
    maintenanceEnabled: false,
    tenanciesEnabled: false,
    rentalsEnabled: false,
    hmoComplianceEnabled: false,
    communicationsEnabled: false,
  } as any);
}

/** Map catalog plan modulesJson → organization company-module flags. */
export async function applyPlanModulesToOrg(
  organizationId: string,
  opts?: { forceHmo?: boolean },
) {
  const { plan, sub } = await getPlanForOrg(organizationId);
  if (sub?.pricingModel === "managed_unit" && !(sub.planCode || "").startsWith("ai_")) {
    if (isBillingPaidAccessBlocked(sub.status)) {
      await stripPlanCompanyModules(organizationId);
      return;
    }
    await storage.updateOrganization(organizationId, {
      tenanciesEnabled: true,
      rentalsEnabled: true,
      complianceEnabled: true,
      maintenanceEnabled: true,
      hmoComplianceEnabled: true,
    } as any);
    return;
  }
  if (!plan) return;

  // Canceled / read_only / unpaid: strip plan modules — do not leave paid features on.
  if (isBillingPaidAccessBlocked(sub?.status)) {
    await stripPlanCompanyModules(organizationId);
    return;
  }

  // Only apply module entitlements while the subscription is in good standing (or grace).
  if (sub?.status && !BILLING_PAID_ACCESS_STATUSES.has(sub.status)) {
    return;
  }

  const modules = (plan.modulesJson || {}) as Record<string, boolean | "addon">;
  const hmoOn =
    opts?.forceHmo === true ||
    modules.hmo === true ||
    (modules.hmo === "addon" && !!sub?.hmoAddon);

  const patch: Record<string, boolean> = {};
  if (typeof modules.compliance === "boolean") patch.complianceEnabled = modules.compliance;
  if (typeof modules.work_orders === "boolean") patch.maintenanceEnabled = modules.work_orders;
  if (typeof modules.tenant_portal === "boolean") {
    patch.tenanciesEnabled = modules.tenant_portal;
    patch.rentalsEnabled = modules.tenant_portal;
  }
  patch.hmoComplianceEnabled = hmoOn;

  if (Object.keys(patch).length === 0) return;
  await storage.updateOrganization(organizationId, patch as any);
}

export async function cancelAtPeriodEnd(organizationId: string, userId: string) {
  const sub = await getOrgBillingSubscription(organizationId);
  if (!sub?.stripeSubscriptionId) {
    const err: any = new Error("No Stripe subscription");
    err.status = 400;
    throw err;
  }
  const stripe = await getUncachableStripeClient();
  if (sub.pricingModel !== "managed_unit" && sub.scheduledPlanCode) {
    const { cancelScheduledPlanChange } = await import("./planSubscription");
    await cancelScheduledPlanChange(organizationId, userId);
  }
  if (sub.pricingModel === "managed_unit" && (sub.scheduledCycle || sub.pendingCapacity)) {
    // Stripe will not cancel a subscription that still has a change booked for renewal.
    const { cancelScheduledChange } = await import("./managedUnitSubscription");
    await cancelScheduledChange(organizationId, userId);
  }
  await stripe.subscriptions.update(sub.stripeSubscriptionId, {
    cancel_at_period_end: true,
  });
  const [updated] = await db
    .update(billingSubscriptions)
    .set({ cancelAtPeriodEnd: true, updatedAt: new Date() })
    .where(eq(billingSubscriptions.organizationId, organizationId))
    .returning();
  await catalog.writeBillingAudit({
    actorType: "user",
    actorId: userId,
    organizationId,
    action: "subscription.cancel_at_period_end",
  });
  return updated;
}

export async function isOrgReadOnly(organizationId: string): Promise<boolean> {
  const sub = await getOrgBillingSubscription(organizationId);
  return sub?.status === "read_only" || sub?.status === "grace_expired";
}

export async function getOrgBillingStatus(
  organizationId: string,
): Promise<string | null> {
  const sub = await getOrgBillingSubscription(organizationId);
  return sub?.status ?? null;
}
