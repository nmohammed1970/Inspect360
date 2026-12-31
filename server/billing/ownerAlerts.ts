import { and, eq, gte } from "drizzle-orm";
import { db } from "../db";
import { notifications } from "@shared/schema";
import { storage } from "../storage";

/** In-app billing alert for every owner, at most once a day per type. Never throws. */
export async function alertOwners(
  organizationId: string,
  alert: { type: string; title: string; message: string; data?: Record<string, unknown> },
) {
  try {
    const [recent] = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.organizationId, organizationId),
          eq(notifications.type, alert.type),
          gte(notifications.createdAt, new Date(Date.now() - 24 * 60 * 60 * 1000)),
        ),
      )
      .limit(1);
    if (recent) return;
    for (const owner of await storage.getUsersByOrganizationAndRole(organizationId, "owner")) {
      await storage.createNotification({
        userId: owner.id,
        organizationId,
        type: alert.type,
        title: alert.title,
        message: alert.message,
        data: { ...alert.data, actionUrl: "/billing" },
      });
    }
  } catch (error) {
    console.error(`[billing] owner alert ${alert.type} failed:`, error);
  }
}
