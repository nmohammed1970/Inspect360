/**
 * What happens when a tenant reports something dangerous (gas, fire, flooding) or unhealthy (damp, mould).
 * Works for every company, whether or not IVY is switched on.
 */
import { and, desc, eq, gt, inArray, notInArray } from "drizzle-orm";
import { ivyEmergencyEscalations, ivyProviderEffects } from "@shared/ivySchema";
import { maintenanceRequests, users, type MaintenanceRequest, type User } from "@shared/schema";
import { db } from "../db";
import { storage } from "../storage";
import { sendEmail } from "../resend";
import { detectHealthHazards, detectSafetyKeywords } from "../communications/ai";
import { baseAppUrl, escapeHtml, notifyMaintenanceAdminsOfNewRequest, tellInApp } from "./notifyMaintenanceAdmins";

export const EMERGENCY_TEAM = ["owner", "compliance", "maintenance_admin"];
/** Replaced in tests, so no real email is ever sent from them. */
export const outgoing = { email: sendEmail };

const nameOf = (u?: Pick<User, "firstName" | "lastName" | "email"> | null) =>
  [u?.firstName, u?.lastName].filter(Boolean).join(" ").trim() || u?.email || "Someone";
const reportText = (r: { title: string; description?: string | null }) => `${r.title}\n${r.description || ""}`;

/** Damp and mould are never filed below high. */
export function tenantReportPriority(title: string, description: string | null | undefined, chosen: string): string {
  const hazard = detectHealthHazards(reportText({ title, description })).length > 0;
  return hazard && !["high", "urgent"].includes(chosen) ? "high" : chosen;
}

async function placeLabel(request: Pick<MaintenanceRequest, "propertyId" | "blockId">) {
  if (request.propertyId) {
    const property = await storage.getProperty(request.propertyId);
    if (property) return [property.name, property.address].filter(Boolean).join(", ");
  }
  if (request.blockId) return (await storage.getBlock(request.blockId))?.name || "";
  return "";
}

/** The people an emergency goes to, in order: chosen cover people, or owners then compliance. */
async function emergencyCover(organizationId: string): Promise<string[]> {
  const active = (await storage.getUsersByOrganization(organizationId)).filter((u) => u.isActive !== false);
  const { getCurrentPolicy } = await import("../ivy/policyService");
  const chosen = await getCurrentPolicy(organizationId).then(
    (policy) => (policy.rulesJson as Record<string, unknown>)?.emergencyCoverUserIds,
    () => null,
  );
  const mine = new Set(active.filter((u) => u.role !== "tenant").map((u) => u.id));
  const configured = Array.isArray(chosen) ? chosen.filter((id): id is string => mine.has(id)) : [];
  if (configured.length) return [...new Set(configured)];
  const byRole = (role: string) => active.filter((u) => u.role === role).map((u) => u.id);
  const usual = [...byRole("owner"), ...byRole("compliance")];
  return usual.length ? usual : byRole("maintenance_admin");
}

/**
 * Opens the emergency alert if the report mentions a danger. Safe to call twice for one report.
 * Returns the people told first, or null when there is no danger.
 */
export async function raiseMaintenanceEmergency(request: MaintenanceRequest, caseId?: string | null): Promise<string[] | null> {
  const safetyMatches = detectSafetyKeywords(reportText(request));
  if (!safetyMatches.length) return null;
  const coverUserIds = await emergencyCover(request.organizationId);
  if (!coverUserIds.length) {
    console.error(`[safety] nobody to alert about emergency report ${request.id}`);
    return [];
  }
  const { createEmergencyEscalation } = await import("../ivy/emergencyEscalationService");
  await createEmergencyEscalation({
    organizationId: request.organizationId,
    caseId,
    sourceType: "maintenance_request",
    sourceRecordId: request.id,
    playbookKey: "property_safety_default",
    coverUserIds,
    metadata: { safetyMatches },
  });
  // The rest are alerted in turn, only if nobody responds.
  return coverUserIds.slice(0, 1);
}

/** Call after a tenant's report is saved. Never throws: the report itself must always succeed. */
export async function raiseTenantReportAlerts(request: MaintenanceRequest) {
  const told = { alertedUserIds: [] as string[], notifiedUserIds: [] as string[] };
  try {
    const emergency = await raiseMaintenanceEmergency(request);
    if (emergency) return { ...told, alertedUserIds: emergency };
    if (!detectHealthHazards(reportText(request)).length) return told;
    const team = (await storage.getUsersByOrganization(request.organizationId))
      .filter((u) => u.isActive !== false && EMERGENCY_TEAM.includes(u.role));
    const place = await placeLabel(request);
    for (const person of team) {
      await tellInApp(person, "maintenance_health_hazard", "Damp or mould reported", [request.title, place].filter(Boolean).join(" · "), request.id)
        .then(() => told.notifiedUserIds.push(person.id))
        .catch((error) => console.error("[safety] damp and mould notice failed", error));
    }
  } catch (error) {
    console.error(`[safety] could not raise alerts for report ${request.id}`, error);
  }
  return told;
}

/** Call after any repair is saved: safety alerts first for a tenant's report, then the people who look after repairs. */
export async function announceNewRepair(request: MaintenanceRequest, options: { fromTenant: boolean }) {
  const told = options.fromTenant ? await raiseTenantReportAlerts(request) : {};
  return notifyMaintenanceAdminsOfNewRequest({
    organizationId: request.organizationId,
    requestId: request.id,
    title: request.title,
    priority: request.priority,
    description: request.description,
    propertyId: request.propertyId,
    blockId: request.blockId,
    reportedByUserId: request.reportedBy,
    source: request.source,
    ...told,
  });
}

/** Tells one person about an emergency, in the app and by email. Reports what really went out. */
export async function tellCoverAboutEmergency(input: { organizationId: string; userId: string; maintenanceRequestId: string }) {
  const [user, request] = await Promise.all([storage.getUser(input.userId), storage.getMaintenanceRequest(input.maintenanceRequestId)]);
  if (!user || user.isActive === false || user.organizationId !== input.organizationId) return { sent: [] as string[], error: "This person is no longer active" };
  if (!request || request.organizationId !== input.organizationId) return { sent: [] as string[], error: "The report no longer exists" };

  const place = await placeLabel(request).catch(() => "");
  const link = `${baseAppUrl()}/maintenance/${request.id}?emergency=1`;
  const sent: string[] = [];
  const errors: string[] = [];
  const attempt = async (channel: string, send: () => Promise<unknown>) => {
    try {
      await send();
      sent.push(channel);
    } catch (error) {
      errors.push(`${channel}: ${(error as Error)?.message || error}`);
    }
  };
  await attempt("in_app", () => tellInApp(user, "maintenance_emergency", "Emergency reported by a tenant", [request.title, place].filter(Boolean).join(" · "), request.id));
  await attempt("email", () => {
    if (!user.email?.trim()) throw new Error("No email address");
    const ask = "Open it and press \"I'm dealing with this\". If nobody does within 10 minutes, the next person is alerted.";
    return outgoing.email({
      to: user.email.trim(),
      subject: `EMERGENCY: ${request.title}`.replace(/[\r\n]+/g, " "),
      text: ["A tenant has reported a possible emergency.", "", request.title, place, request.description, "", ask, link].filter((l) => l != null).join("\n"),
      html: `<div style="font-family:system-ui,sans-serif;line-height:1.5;color:#111">
        <p><strong style="color:#b91c1c">A tenant has reported a possible emergency.</strong></p>
        <p><strong>${escapeHtml(request.title)}</strong><br>${escapeHtml(place)}</p>
        ${request.description ? `<p style="white-space:pre-wrap">${escapeHtml(request.description)}</p>` : ""}
        <p>${escapeHtml(ask)}</p>
        <p><a href="${escapeHtml(link)}" style="color:#0f766e;font-weight:600">Open the report</a></p>
      </div>`,
    });
  });
  return { sent, error: errors.join("; ") || null };
}

/** Emergencies nobody has taken, plus those taken in the last day, for repairs that are still open. */
export async function listMaintenanceEmergencies(organizationId: string) {
  const rows = await db
    .select({ alert: ivyEmergencyEscalations, request: maintenanceRequests })
    .from(ivyEmergencyEscalations)
    .innerJoin(maintenanceRequests, eq(maintenanceRequests.id, ivyEmergencyEscalations.sourceRecordId))
    .where(and(
      eq(ivyEmergencyEscalations.organizationId, organizationId),
      eq(maintenanceRequests.organizationId, organizationId),
      eq(ivyEmergencyEscalations.sourceType, "maintenance_request"),
      notInArray(ivyEmergencyEscalations.status, ["resolved", "cancelled"]),
      notInArray(maintenanceRequests.status, ["completed", "closed"]),
      gt(ivyEmergencyEscalations.createdAt, new Date(Date.now() - 30 * 86_400_000)),
    ))
    .orderBy(desc(ivyEmergencyEscalations.createdAt));
  const dayAgo = Date.now() - 86_400_000;
  const open = rows.filter(({ alert }) => alert.status !== "acknowledged" || (alert.acknowledgedAt?.getTime() ?? 0) > dayAgo);
  if (!open.length) return [];

  const effects = await db.select().from(ivyProviderEffects).where(and(
    eq(ivyProviderEffects.organizationId, organizationId),
    eq(ivyProviderEffects.effectType, "emergency_cover_notification"),
    eq(ivyProviderEffects.deliveryMode, "live"),
    gt(ivyProviderEffects.createdAt, new Date(Date.now() - 31 * 86_400_000)),
  )).orderBy(ivyProviderEffects.createdAt);
  const ids = [...new Set([...open.map((r) => r.alert.acknowledgedByUserId), ...effects.map((e) => e.recipientRef), ...open.map((r) => r.request.reportedBy)].filter((id): id is string => !!id))];
  const people = ids.length ? await db.select().from(users).where(inArray(users.id, ids)) : [];
  const name = (id: string | null) => nameOf(people.find((p) => p.id === id));

  return Promise.all(open.map(async ({ alert, request }) => {
    const mine = effects.filter((e) => (e.payloadJson as any)?.escalationId === alert.id);
    return {
      id: alert.id,
      maintenanceRequestId: request.id,
      title: request.title,
      place: await placeLabel(request),
      // Enough to act on, because the repair itself cannot be opened while the account is locked.
      description: request.description,
      reportedBy: name(request.reportedBy),
      reporterPhone: people.find((p) => p.id === request.reportedBy)?.phone || null,
      reportedAt: alert.createdAt,
      status: alert.status,
      told: mine.filter((e) => e.status === "sent").map((e) => name(e.recipientRef)),
      notReached: mine.filter((e) => e.status === "failed").map((e) => name(e.recipientRef)),
      acknowledgedBy: alert.acknowledgedByUserId ? name(alert.acknowledgedByUserId) : null,
    };
  }));
}
