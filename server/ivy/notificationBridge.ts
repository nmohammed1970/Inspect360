/**
 * Bridge IVY critical alerts + briefings to in-app notifications.
 * Respects quiet hours from policy rulesJson.
 */
import { storage } from "../storage";
import { sendNotificationToUser } from "../websocket";
import { getCurrentPolicy } from "./policyService";
import { resolveMonitorRules } from "./policyRules";
import { isInQuietHours } from "./retrieval/windows";
import type { ivyMonitorAlerts } from "@shared/ivySchema";

type AlertRow = typeof ivyMonitorAlerts.$inferSelect;

async function notifyOrgOwners(
  organizationId: string,
  payload: {
    type: string;
    title: string;
    message: string;
    data?: Record<string, unknown>;
  },
) {
  const org = await storage.getOrganization(organizationId);
  if (!org) return;

  const users = await storage.getUsersByOrganization(organizationId);
  const targets = users.filter((u) => {
    const role = String((u as any).role || "").toLowerCase();
    return role === "owner" || role === "compliance" || u.id === org.ownerId;
  });

  for (const user of targets.slice(0, 8)) {
    try {
      const notification = await storage.createNotification({
        userId: user.id,
        organizationId,
        type: payload.type,
        title: payload.title,
        message: payload.message,
        data: {
          ...(payload.data || {}),
          actionUrl: (payload.data?.actionUrl as string) || "/ivy/watch",
        },
      });
      sendNotificationToUser(user.id, {
        id: notification.id,
        userId: user.id,
        organizationId,
        type: payload.type,
        title: payload.title,
        message: payload.message,
        createdAt: notification.createdAt || new Date(),
        isRead: false,
      });
    } catch {
      /* per-user best effort */
    }
  }
}

export async function notifyCriticalMonitorAlerts(
  organizationId: string,
  alerts: AlertRow[],
) {
  if (!alerts.length) return;
  const policy = await getCurrentPolicy(organizationId);
  const rules = resolveMonitorRules(policy.rulesJson as Record<string, unknown>);
  if (!rules.notifyCriticalInApp) return;

  const tz = policy.briefingTimezone || "Europe/London";
  if (isInQuietHours(new Date(), tz, rules.quietHoursStart, rules.quietHoursEnd)) {
    return;
  }

  const top = alerts.slice(0, 3);
  const title =
    top.length === 1
      ? `IVY alert · ${top[0].title}`
      : `IVY · ${top.length} critical alerts`;
  const message = top.map((a) => `${a.severity}: ${a.title}`).join(" · ");

  await notifyOrgOwners(organizationId, {
    type: "ivy_monitor_critical",
    title,
    message: message.slice(0, 400),
    data: {
      actionUrl: "/ivy/watch",
      alertIds: top.map((a) => a.id),
    },
  });
}

export async function notifyBriefingReady(
  organizationId: string,
  briefingId: string,
  summaryLine: string,
) {
  const policy = await getCurrentPolicy(organizationId);
  const rules = resolveMonitorRules(policy.rulesJson as Record<string, unknown>);
  if (!rules.notifyBriefingInApp) return;

  const tz = policy.briefingTimezone || "Europe/London";
  if (isInQuietHours(new Date(), tz, rules.quietHoursStart, rules.quietHoursEnd)) {
    return;
  }

  await notifyOrgOwners(organizationId, {
    type: "ivy_briefing",
    title: "IVY morning briefing ready",
    message: summaryLine.slice(0, 400),
    data: { actionUrl: "/", briefingId },
  });
}
