import type { NextFunction, Response } from "express";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { adminUsers, type AdminUser } from "@shared/schema";
import { BillingError, sendBillingError } from "./billingErrors";
import * as catalog from "./catalogService";

export type AdminPermission = "pricing" | "sales";
const COLUMN = { pricing: "canManagePricing", sales: "canManageSales" } as const;

export function adminIdOf(req: any): string {
  return req.session.adminUser.id;
}

async function loadAdmin(id: string): Promise<AdminUser | null> {
  const [row] = await db.select().from(adminUsers).where(eq(adminUsers.id, id)).limit(1);
  return row ?? null;
}

export async function assertAdminPermission(id: string, permission: AdminPermission) {
  const admin = await loadAdmin(id);
  if (!admin) throw new BillingError(401, "Unauthorized - Admin access required");
  if (!admin[COLUMN[permission]]) {
    throw new BillingError(403, `You need ${permission} access to do this`, "FORBIDDEN");
  }
}

/**
 * Requires a signed-in administrator with a specific permission. Reads the database on every
 * request, so removing access takes effect immediately.
 */
export function requireAdminPermission(permission: AdminPermission) {
  return async (req: any, res: Response, next: NextFunction) => {
    const id = req.session?.adminUser?.id;
    if (!id) return res.status(401).json({ message: "Unauthorized - Admin access required" });
    try {
      await assertAdminPermission(id, permission);
    } catch (error) {
      return sendBillingError(res, error, "Could not check your access");
    }
    return next();
  };
}

export async function getAdminPermissions(id: string) {
  const admin = await loadAdmin(id);
  return {
    canManagePricing: Boolean(admin?.canManagePricing),
    canManageSales: Boolean(admin?.canManageSales),
  };
}

export async function countPricingAdmins(): Promise<number> {
  return (await db.select({ id: adminUsers.id }).from(adminUsers).where(eq(adminUsers.canManagePricing, true))).length;
}

/**
 * Stops an administrator gaining access they were not given by taking over a colleague's account
 * (new password or email) and stops the last pricing administrator being removed.
 */
export async function assertMayManageAdmin(actorId: string, targetId: string, action: "edit" | "delete") {
  const actor = await loadAdmin(actorId);
  const target = await loadAdmin(targetId);
  if (!target) throw new BillingError(404, "Administrator not found");
  if (!actor) throw new BillingError(401, "Unauthorized - Admin access required");
  if (actorId !== targetId) {
    const exceeds =
      (target.canManagePricing && !actor.canManagePricing) || (target.canManageSales && !actor.canManageSales);
    if (exceeds) throw new BillingError(403, "This administrator has access that you do not have", "FORBIDDEN");
  }
  if (action === "delete" && target.canManagePricing && (await countPricingAdmins()) <= 1) {
    throw new BillingError(409, "At least one administrator must keep pricing access");
  }
}

export async function setAdminPermissions(input: {
  actorId: string;
  targetId: string;
  canManagePricing: unknown;
  canManageSales: unknown;
}) {
  if (typeof input.canManagePricing !== "boolean" || typeof input.canManageSales !== "boolean") {
    throw new BillingError(400, "Choose on or off for each permission");
  }
  const next = { canManagePricing: input.canManagePricing, canManageSales: input.canManageSales };
  const before = await loadAdmin(input.targetId);
  if (!before) throw new BillingError(404, "Administrator not found");
  if (before.canManagePricing && !next.canManagePricing && (await countPricingAdmins()) <= 1) {
    throw new BillingError(409, "At least one administrator must keep pricing access");
  }
  await db.update(adminUsers).set({ ...next, updatedAt: new Date() }).where(eq(adminUsers.id, input.targetId));
  await catalog.writeBillingAudit({
    actorType: "admin",
    actorId: input.actorId,
    action: "admin.permissions_changed",
    entityType: "admin_user",
    entityId: input.targetId,
    before: { canManagePricing: before.canManagePricing, canManageSales: before.canManageSales },
    after: next,
  });
  return next;
}
