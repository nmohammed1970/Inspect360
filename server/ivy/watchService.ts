/**
 * Portfolio Watch — expiries, unassigned work, repeated defects, uneven workload.
 */
import { and, desc, eq, ne } from "drizzle-orm";
import { db } from "../db";
import { operationalCases } from "@shared/ivySchema";
import { storage } from "../storage";
import { runMonitorScan } from "./monitorService";

function normalizeTitle(title: string): string {
  return String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 48);
}

export async function getPortfolioWatch(organizationId: string) {
  const [monitor, compliance, maintenance, users] = await Promise.all([
    runMonitorScan(organizationId),
    storage.getComplianceDocuments(organizationId),
    storage.getMaintenanceByOrganization(organizationId),
    storage.getUsersByOrganization(organizationId),
  ]);

  const now = Date.now();
  const in30d = now + 30 * 24 * 60 * 60 * 1000;

  const expiries = (compliance || [])
    .filter((d: any) => d.expiryDate)
    .map((d: any) => ({
      id: d.id,
      documentType: d.documentType,
      propertyId: d.propertyId,
      expiryDate: d.expiryDate,
      status: new Date(d.expiryDate).getTime() < now ? "expired" : "upcoming",
      href: "/compliance",
    }))
    .filter(
      (d) =>
        d.status === "expired" ||
        (d.expiryDate && new Date(d.expiryDate).getTime() <= in30d),
    )
    .slice(0, 40);

  const openMaint = (maintenance || []).filter(
    (m: any) => !["resolved", "closed", "completed", "cancelled"].includes(String(m.status || "")),
  );

  const unassigned = openMaint
    .filter((m: any) => !m.assignedTo)
    .slice(0, 30)
    .map((m: any) => ({
      id: m.id,
      title: m.title,
      priority: m.priority,
      propertyId: m.propertyId,
      href: `/maintenance/${m.id}`,
      instructHint: `assign maintenance ${m.id}`,
    }));

  const byTitleProp = new Map<string, any[]>();
  for (const m of openMaint) {
    const key = `${m.propertyId || "none"}::${normalizeTitle(m.title || "")}`;
    if (!byTitleProp.has(key)) byTitleProp.set(key, []);
    byTitleProp.get(key)!.push(m);
  }
  const repeatedDefects = [...byTitleProp.entries()]
    .filter(([, rows]) => rows.length >= 2)
    .map(([key, rows]) => {
      const [propertyId] = key.split("::");
      return {
        propertyId: propertyId === "none" ? null : propertyId,
        title: rows[0]?.title || "Repeated defect",
        count: rows.length,
        ids: rows.map((r) => r.id).slice(0, 8),
        href: "/maintenance",
        instructHint: `summarise open maintenance for property ${propertyId}`,
      };
    })
    .slice(0, 20);

  const loadByUser = new Map<string, number>();
  for (const m of openMaint) {
    if (!m.assignedTo) continue;
    loadByUser.set(m.assignedTo, (loadByUser.get(m.assignedTo) || 0) + 1);
  }
  const workload = [...loadByUser.entries()]
    .map(([userId, count]) => {
      const u = (users || []).find((x: any) => x.id === userId);
      return {
        userId,
        label: u ? `${u.firstName || ""} ${u.lastName || ""}`.trim() || u.email || userId : userId,
        openCount: count,
      };
    })
    .sort((a, b) => b.openCount - a.openCount);

  const avg =
    workload.length > 0
      ? workload.reduce((s, w) => s + w.openCount, 0) / workload.length
      : 0;
  const uneven = workload.filter((w) => w.openCount >= Math.max(3, Math.ceil(avg * 1.5)));

  const openCases = await db
    .select()
    .from(operationalCases)
    .where(
      and(
        eq(operationalCases.organizationId, organizationId),
        ne(operationalCases.state, "closed"),
      ),
    )
    .orderBy(desc(operationalCases.updatedAt))
    .limit(25);

  // Blocked deps: stages waiting / blocked on open cases
  const { ivyStageInstances } = await import("@shared/ivySchema");
  const { eq: eq2 } = await import("drizzle-orm");
  const allStages = await db
    .select()
    .from(ivyStageInstances)
    .where(eq2(ivyStageInstances.organizationId, organizationId))
    .limit(500);
  const openCaseIds = new Set(openCases.map((c) => c.id));
  const blockedDeps = allStages
    .filter(
      (s) =>
        openCaseIds.has(s.caseId) &&
        (s.status === "blocked" || (!!s.waitingOn && s.status === "current")),
    )
    .slice(0, 30)
    .map((s) => ({
      caseId: s.caseId,
      stageKey: s.stageKey,
      stageLabel: s.stageLabel,
      status: s.status,
      waitingOn: s.waitingOn,
      dueAt: s.dueAt,
      overdue: s.dueAt ? new Date(s.dueAt).getTime() < Date.now() : false,
    }));

  return {
    generatedAt: new Date().toISOString(),
    monitorCategories: (monitor as any)?.alerts || monitor || [],
    expiries,
    unassigned,
    repeatedDefects,
    blockedDeps,
    workload: {
      byAssignee: workload.slice(0, 30),
      uneven,
      unassignedCount: unassigned.length,
    },
    openOperationalCases: openCases.map((c) => ({
      id: c.id,
      title: c.title,
      state: c.state,
      caseType: c.caseType,
      severity: c.severity,
    })),
  };
}
