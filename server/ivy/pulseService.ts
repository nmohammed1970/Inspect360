import { and, desc, eq } from "drizzle-orm";
import { db } from "../db";
import {
  ivyDecisions,
  ivyStageInstances,
  operationalCases,
} from "@shared/ivySchema";
import { storage } from "../storage";

export async function getPropertyPulse(
  organizationId: string,
  propertyId: string,
  options?: { viewerRole?: string | null },
) {
  const property = await storage.getProperty(propertyId);
  if (!property || (property as any).organizationId !== organizationId) {
    const err: any = new Error("Property not found");
    err.status = 404;
    throw err;
  }

  const [
    propertyInspections,
    complianceDocuments,
    maintenanceRequests,
    propertyTenants,
  ] = await Promise.all([
    storage.getInspectionsByProperty(propertyId),
    storage.getComplianceDocuments(organizationId),
    storage.getMaintenanceByOrganization(organizationId),
    storage.getTenantAssignmentsByProperty(propertyId, organizationId),
  ]);

  const propertyCompliance = (complianceDocuments || []).filter(
    (d: any) => d.propertyId === propertyId,
  );
  const propertyMaintenance = (maintenanceRequests || []).filter(
    (m: any) => m.propertyId === propertyId,
  );

  const now = new Date();
  const expiredCompliance = propertyCompliance.filter(
    (d: any) => d.expiryDate && new Date(d.expiryDate) < now,
  );
  const missingExpiry = propertyCompliance.filter((d: any) => !d.expiryDate);

  const cases = await db
    .select()
    .from(operationalCases)
    .where(
      and(
        eq(operationalCases.organizationId, organizationId),
        eq(operationalCases.propertyId, propertyId),
      ),
    )
    .orderBy(desc(operationalCases.updatedAt))
    .limit(20);

  const caseIds = cases.map((c) => c.id);
  let stages: any[] = [];
  if (caseIds.length) {
    const allStages = await db
      .select()
      .from(ivyStageInstances)
      .where(eq(ivyStageInstances.organizationId, organizationId));
    stages = allStages.filter((s) => caseIds.includes(s.caseId));
  }

  const decisions = await db
    .select()
    .from(ivyDecisions)
    .where(eq(ivyDecisions.organizationId, organizationId))
    .orderBy(desc(ivyDecisions.createdAt))
    .limit(50);
  const propertyDecisions = decisions.filter((d) =>
    cases.some((c) => c.id === d.caseId) || d.status === "pending",
  );

  const activeFlows = cases
    .filter((c) => c.state !== "closed" && c.state !== "cancelled")
    .map((c) => ({
      caseId: c.id,
      title: c.title,
      state: c.state,
      type: c.caseType,
      stages: stages
        .filter((s) => s.caseId === c.id)
        .map((s) => ({
          key: s.stageKey,
          label: s.stageLabel,
          status: s.status,
          owner: s.ownerLabel,
          startedAt: s.startedAt,
          dueAt: s.dueAt,
          completedAt: s.completedAt,
          href: s.linkedHref,
        })),
    }));

  const unknown = [
    ...missingExpiry.map((d: any) => `Compliance document ${d.documentType || d.id} has no expiry date`),
  ];

  const deadlines = [
    ...propertyCompliance
      .filter((d: any) => d.expiryDate)
      .map((d: any) => ({
        kind: "compliance" as const,
        label: d.documentType || "Compliance",
        dueAt: d.expiryDate,
        href: "/compliance",
        status: new Date(d.expiryDate) < now ? "overdue" : "upcoming",
      })),
    ...propertyInspections
      .filter((i: any) => i.scheduledDate && !["completed", "cancelled"].includes(String(i.status || "")))
      .map((i: any) => ({
        kind: "inspection" as const,
        label: `Inspection ${i.type || i.id}`,
        dueAt: i.scheduledDate,
        href: `/inspections/${i.id}/capture`,
        status: new Date(i.scheduledDate) < now ? "overdue" : "upcoming",
      })),
  ]
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())
    .slice(0, 20);

  // Rent section is role-gated (owner/compliance/clerk).
  let rent: {
    available: boolean;
    note: string;
    openArrearsHint: string | null;
    overdueCount: number;
    items: Array<Record<string, unknown>>;
    hidden?: boolean;
  } = {
    available: false,
    note: "Rent ledger not linked on pulse — unknown ≠ compliant",
    openArrearsHint: null,
    overdueCount: 0,
    items: [],
  };
  const { canViewIvyFinance } = await import("./policyRules");
  if (!canViewIvyFinance(options?.viewerRole)) {
    rent = {
      available: false,
      hidden: true,
      note: "Rent balances hidden — role lacks finance permission",
      openArrearsHint: null,
      overdueCount: 0,
      items: [],
    };
  } else {
    try {
      const { listOverdueRentPeriodsForOrganization } = await import("../propertyFinanceService");
      const overdue = await listOverdueRentPeriodsForOrganization(organizationId, [propertyId]);
      rent = {
        available: true,
        note:
          overdue.length > 0
            ? `${overdue.length} overdue rent period(s) for this property`
            : "No overdue rent periods for this property",
        openArrearsHint: overdue[0]
          ? `${overdue[0].tenantName}: ${overdue[0].amountOutstanding} ${overdue[0].currency} · ${overdue[0].daysOverdue}d overdue`
          : null,
        overdueCount: overdue.length,
        items: overdue.slice(0, 8).map((r) => ({
          id: r.id,
          tenantName: r.tenantName,
          amountOutstanding: r.amountOutstanding,
          currency: r.currency,
          dueDate: r.dueDate,
          daysOverdue: r.daysOverdue,
          periodLabel: r.periodLabel,
        })),
      };
    } catch {
      /* keep default */
    }
  }

  const recentActivity = [
    ...propertyMaintenance.slice(0, 8).map((m: any) => ({
      at: m.updatedAt || m.createdAt || null,
      label: `Maintenance: ${m.title || m.id}`,
      href: `/maintenance/${m.id}`,
    })),
    ...propertyInspections.slice(0, 8).map((i: any) => ({
      at: i.updatedAt || i.scheduledDate || null,
      label: `Inspection: ${i.type || i.id}`,
      href: `/inspections/${i.id}/capture`,
    })),
    ...cases.slice(0, 8).map((c) => ({
      at: c.updatedAt || c.openedAt || null,
      label: `Case: ${c.title}`,
      href: `/ivy?case=${c.id}`,
    })),
  ]
    .filter((a) => a.at)
    .sort((a, b) => new Date(b.at!).getTime() - new Date(a.at!).getTime())
    .slice(0, 12);

  return {
    property: {
      id: property.id,
      name: property.name,
      address: property.address,
    },
    lastUpdated: new Date().toISOString(),
    occupancy: {
      activeTenancies: propertyTenants.filter((t: any) => t.assignment?.isActive ?? t.isActive).length,
      totalAssignments: propertyTenants.length,
    },
    summary: {
      inspections: propertyInspections.length,
      openMaintenance: propertyMaintenance.filter(
        (m: any) => m.status !== "resolved" && m.status !== "closed" && m.status !== "completed",
      ).length,
      complianceDocuments: propertyCompliance.length,
      expiredCompliance: expiredCompliance.length,
      activeCases: activeFlows.length,
      pendingDecisions: propertyDecisions.filter((d) => d.status === "pending").length,
    },
    unknownOrMissing: unknown,
    rent,
    deadlines,
    recentActivity,
    compliance: propertyCompliance.slice(0, 20).map((d: any) => ({
      id: d.id,
      documentType: d.documentType,
      expiryDate: d.expiryDate,
      status:
        !d.expiryDate
          ? "unknown"
          : new Date(d.expiryDate) < now
            ? "expired"
            : "ok",
    })),
    inspections: propertyInspections.slice(0, 15).map((i: any) => ({
      id: i.id,
      type: i.type,
      status: i.status,
      scheduledDate: i.scheduledDate,
      href: `/inspections/${i.id}/capture`,
    })),
    maintenance: propertyMaintenance.slice(0, 15).map((m: any) => ({
      id: m.id,
      title: m.title,
      status: m.status,
      priority: m.priority,
      href: `/maintenance`,
    })),
    activeFlows,
    decisions: propertyDecisions.slice(0, 15),
    evidence: [
      ...propertyInspections.slice(0, 5).map((i: any) => ({
        type: "inspection",
        id: i.id,
        label: `Inspection ${i.type || i.id}`,
        href: `/inspections/${i.id}/capture`,
      })),
      ...expiredCompliance.slice(0, 5).map((d: any) => ({
        type: "compliance",
        id: d.id,
        label: d.documentType || "Compliance",
        href: `/compliance`,
      })),
    ],
  };
}

export async function buildHandover(
  organizationId: string,
  propertyId: string,
  opts?: { from?: Date; to?: Date; ownerUserId?: string },
) {
  const pulse = await getPropertyPulse(organizationId, propertyId);
  const fromMs = opts?.from?.getTime();
  const toMs = opts?.to?.getTime();
  const inRange = (at: any) => {
    if (!at || fromMs == null || toMs == null) return true;
    const t = new Date(at).getTime();
    return t >= fromMs && t <= toMs;
  };

  let activeCases = pulse.activeFlows || [];
  let pendingDecisions = pulse.decisions.filter((d: any) => d.status === "pending");
  let recentActivity = pulse.recentActivity || [];
  if (fromMs != null && toMs != null) {
    recentActivity = recentActivity.filter((a: any) => inRange(a.at));
  }
  if (opts?.ownerUserId) {
    pendingDecisions = pendingDecisions.filter(
      (d: any) =>
        d.approverUserId === opts.ownerUserId || d.decidedByUserId === opts.ownerUserId,
    );
  }

  const shareToken = Buffer.from(
    `${organizationId}:${propertyId}:${Date.now()}`,
  )
    .toString("base64url")
    .slice(0, 24);

  return {
    generatedAt: new Date().toISOString(),
    scope: {
      propertyId,
      from: opts?.from?.toISOString() || null,
      to: opts?.to?.toISOString() || null,
      ownerUserId: opts?.ownerUserId || null,
    },
    property: pulse.property,
    activeCases,
    pendingDecisions,
    outstandingActions: [
      ...pulse.maintenance.filter((m: any) => m.status !== "resolved"),
      ...pulse.compliance.filter((c: any) => c.status === "expired"),
    ],
    deadlines: pulse.deadlines || pulse.compliance
      .filter((c: any) => c.expiryDate)
      .map((c: any) => ({ label: c.documentType, dueAt: c.expiryDate })),
    recentActivity,
    rent: pulse.rent,
    contacts: { note: "Use existing property contacts / tenancy records" },
    lastUpdated: pulse.lastUpdated,
    secureShare: {
      note: "Internal share hint only — not a public URL. Attach to authorised handover pack.",
      tokenHint: shareToken,
      expiresHintHours: 72,
    },
  };
}

export function handoverToCsv(handover: Awaited<ReturnType<typeof buildHandover>>): string {
  const rows: string[][] = [
    ["section", "label", "detail", "dueAt", "href"],
    ["property", handover.property?.name || "", handover.property?.address || "", "", ""],
    ...((handover.deadlines || []) as any[]).map((d) => [
      "deadline",
      String(d.label || ""),
      String(d.status || d.kind || ""),
      String(d.dueAt || ""),
      String(d.href || ""),
    ]),
    ...((handover.outstandingActions || []) as any[]).map((a) => [
      "outstanding",
      String(a.title || a.documentType || a.id || ""),
      String(a.status || a.priority || ""),
      "",
      String(a.href || ""),
    ]),
    ...((handover.pendingDecisions || []) as any[]).map((d) => [
      "decision",
      String(d.title || d.id || ""),
      String(d.status || ""),
      String(d.dueAt || ""),
      "/ivy/decisions",
    ]),
  ];
  return rows
    .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
    .join("\n");
}

export function handoverToHtml(handover: Awaited<ReturnType<typeof buildHandover>>): string {
  const esc = (s: unknown) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  const deadlines = ((handover.deadlines || []) as any[])
    .map((d) => `<li>${esc(d.label)} — ${esc(d.dueAt)}</li>`)
    .join("");
  const outstanding = ((handover.outstandingActions || []) as any[])
    .map((a) => `<li>${esc(a.title || a.documentType || a.id)}</li>`)
    .join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>IVY Handover</title>
<style>body{font-family:system-ui,sans-serif;padding:24px;color:#0f172a}h1{font-size:20px}h2{font-size:14px;margin-top:20px}ul{padding-left:18px}</style>
</head><body>
<h1>Property handover — ${esc(handover.property?.name)}</h1>
<p>${esc(handover.property?.address)}</p>
<p>Generated ${esc(handover.generatedAt)}</p>
<h2>Deadlines</h2><ul>${deadlines || "<li>None listed</li>"}</ul>
<h2>Outstanding</h2><ul>${outstanding || "<li>None listed</li>"}</ul>
<p><em>Print this page to PDF from the browser if needed.</em></p>
</body></html>`;
}
