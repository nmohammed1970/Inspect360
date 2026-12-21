import { storage } from "../storage";
import { canViewIvyFinance } from "./policyRules";
import {
  classifyMaintenanceDelays,
  enrichCommunicationWaits,
  linkTenancyOpenIssues,
  loadInspectionFindings,
  loadQuotesAwaitingApproval,
} from "./retrieval/domainLoaders";

export type IvyEvidenceSource = {
  type: string;
  id: string;
  label: string;
  href?: string;
  updatedAt?: string;
};

export type IvyOrgSummary = {
  totalProperties: number;
  totalBlocks: number;
  totalInspections: number;
  overdueInspections: number;
  upcomingInspections: number;
  draftInspections: number;
  inProgressInspections: number;
  completedInspections: number;
  /** Open inspections with no inspector assigned (inspectorId empty). */
  unassignedInspections: number;
  totalComplianceDocuments: number;
  expiredCompliance: number;
  expiringCompliance: number;
  totalMaintenanceRequests: number;
  openMaintenanceRequests: number;
  urgentMaintenance: number;
  unassignedMaintenance: number;
  totalWorkOrders: number;
  openWorkOrders: number;
  activeTenants: number;
  /** Extended knowledge domains */
  vacantProperties: number;
  occupiedProperties: number;
  openCommunicationCases: number;
  unassignedCommunicationCases: number;
  openOperationalTasks: number;
  pendingDecisions: number;
  overdueRentPeriods: number;
  totalBuildingDocuments: number;
  buildingDocumentsNeedingReview: number;
  orgUsers: number;
  orgTeams: number;
  quotesAwaitingApproval: number;
  delayedMaintenance: number;
  awaitingCommsResponse: number;
  inspectionFindings: number;
  financeHidden: boolean;
};

export type IvyOrgContext = {
  summary: IvyOrgSummary;
  sources: IvyEvidenceSource[];
  overdueInspectionsList: Array<Record<string, unknown>>;
  unassignedInspectionsList: Array<Record<string, unknown>>;
  expiredComplianceList: Array<Record<string, unknown>>;
  expiringComplianceList: Array<Record<string, unknown>>;
  urgentMaintenanceList: Array<Record<string, unknown>>;
  openWorkOrdersList: Array<Record<string, unknown>>;
  unassignedMaintenanceList: Array<Record<string, unknown>>;
  propertiesList: Array<Record<string, unknown>>;
  blocksList: Array<Record<string, unknown>>;
  tenantsList: Array<Record<string, unknown>>;
  financeArrearsList: Array<Record<string, unknown>>;
  communicationsList: Array<Record<string, unknown>>;
  tasksList: Array<Record<string, unknown>>;
  documentsList: Array<Record<string, unknown>>;
  organisationList: Array<Record<string, unknown>>;
  quotesAwaitingList: Array<Record<string, unknown>>;
  delayedMaintenanceList: Array<Record<string, unknown>>;
  awaitingResponseList: Array<Record<string, unknown>>;
  inspectionFindingsList: Array<Record<string, unknown>>;
  snapshotAt: string;
  gaps: string[];
};

export type LoadIvyOrgContextOptions = {
  viewerRole?: string | null;
  includeFindings?: boolean;
};

function emptyExtendedLists(): Pick<
  IvyOrgContext,
  | "blocksList"
  | "tenantsList"
  | "financeArrearsList"
  | "communicationsList"
  | "tasksList"
  | "documentsList"
  | "organisationList"
  | "quotesAwaitingList"
  | "delayedMaintenanceList"
  | "awaitingResponseList"
  | "inspectionFindingsList"
  | "unassignedInspectionsList"
> {
  return {
    blocksList: [],
    tenantsList: [],
    financeArrearsList: [],
    communicationsList: [],
    tasksList: [],
    documentsList: [],
    organisationList: [],
    quotesAwaitingList: [],
    delayedMaintenanceList: [],
    awaitingResponseList: [],
    inspectionFindingsList: [],
    unassignedInspectionsList: [],
  };
}

function toIso(d: Date | string | null | undefined): string | undefined {
  if (!d) return undefined;
  const dt = d instanceof Date ? d : new Date(d);
  return Number.isNaN(dt.getTime()) ? undefined : dt.toISOString();
}

/** Deterministic org aggregates for Ask / briefing / monitor — never invent counts. */
export async function loadIvyOrgContext(
  organizationId: string,
  options: LoadIvyOrgContextOptions = {},
): Promise<IvyOrgContext> {
  const financeAllowed = canViewIvyFinance(options.viewerRole);
  const [
    properties,
    inspections,
    complianceDocuments,
    maintenanceRequests,
    workOrders,
    tenantAssignments,
    blocks,
    users,
    teams,
  ] = await Promise.all([
    storage.getPropertiesByOrganization(organizationId),
    storage.getInspectionsByOrganization(organizationId),
    storage.getComplianceDocuments(organizationId),
    storage.getMaintenanceByOrganization(organizationId),
    storage.getWorkOrdersByOrganization(organizationId),
    storage.getTenantAssignmentsByOrganization(organizationId),
    storage.getBlocksByOrganization(organizationId),
    storage.getUsersByOrganization(organizationId),
    storage.getTeamsByOrganization(organizationId),
  ]);

  const now = new Date();
  const thirtyDays = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const sources: IvyEvidenceSource[] = [];
  const gaps: string[] = [];

  // Open = still actionable (exclude terminal completed/reviewed).
  const openInspections = inspections.filter(
    (i) => i.status !== "completed" && i.status !== "reviewed",
  );
  const overdueInspections = openInspections.filter(
    (i) => i.scheduledDate && new Date(i.scheduledDate) < now,
  );
  const upcomingInspections = openInspections.filter(
    (i) => i.scheduledDate && new Date(i.scheduledDate) >= now,
  );
  // Unassigned = no inspector on an open inspection (inspectorId is the work assignee).
  const unassignedInspections = openInspections.filter(
    (i) => !(i.inspectorId && String(i.inspectorId).trim()),
  );
  const expiredCompliance = complianceDocuments.filter(
    (d) => d.expiryDate && new Date(d.expiryDate) < now,
  );
  const expiringCompliance = complianceDocuments.filter((d) => {
    if (!d.expiryDate) return false;
    const expiry = new Date(d.expiryDate);
    return expiry >= now && expiry <= thirtyDays;
  });
  const openMaintenance = maintenanceRequests.filter(
    (m) => m.status === "pending" || m.status === "in_progress" || m.status === "open",
  );
  const urgentMaintenance = maintenanceRequests.filter(
    (m) =>
      (m.priority === "urgent" || m.priority === "emergency") &&
      m.status !== "resolved" &&
      m.status !== "closed" &&
      m.status !== "completed",
  );
  const unassignedMaintenance = openMaintenance.filter((m) => {
    const assignee =
      (m as any).assignedTo || (m as any).assignedToUserId || (m as any).assigneeId;
    return !assignee || !String(assignee).trim();
  });
  const openWorkOrders = workOrders.filter(
    (w) =>
      w.status === "pending_acceptance" ||
      w.status === "assigned" ||
      w.status === "in_progress" ||
      w.status === "waiting_parts",
  );
  const activeTenants = tenantAssignments.filter((t) => t.isActive);
  const occupiedPropertyIds = new Set(
    activeTenants.map((t) => t.propertyId).filter(Boolean) as string[],
  );
  const occupiedProperties = occupiedPropertyIds.size;
  const vacantProperties = Math.max(0, properties.length - occupiedProperties);

  // ── Finance (rent arrears) — role-gated ─────────────────────────
  let financeArrearsList: Array<Record<string, unknown>> = [];
  let financeHidden = false;
  if (!financeAllowed) {
    financeHidden = true;
    gaps.push("Rent/finance balances hidden — role lacks finance permission");
  } else {
    try {
      const { listOverdueRentPeriodsForOrganization } = await import("../propertyFinanceService");
      const overdueRent = await listOverdueRentPeriodsForOrganization(organizationId);
      financeArrearsList = overdueRent.slice(0, 25).map((r) => ({
        id: r.id,
        propertyId: r.propertyId,
        property: properties.find((p) => p.id === r.propertyId)?.name || "Property",
        tenantName: r.tenantName,
        periodLabel: r.periodLabel,
        amountOutstanding: r.amountOutstanding,
        currency: r.currency,
        dueDate: r.dueDate,
        daysOverdue: r.daysOverdue,
        updatedAt: toIso(r.dueDate),
        href: `/properties/${r.propertyId}`,
      }));
      for (const r of financeArrearsList.slice(0, 15)) {
        sources.push({
          type: "finance",
          id: String(r.id),
          label: `Rent arrears · ${r.tenantName} · ${r.amountOutstanding} ${r.currency}`,
          href: String(r.href),
          updatedAt: r.updatedAt as string | undefined,
        });
      }
    } catch {
      gaps.push("Rent/finance ledger unavailable for this organisation");
    }
  }

  // ── Communications inbox ────────────────────────────────────────
  let communicationsList: Array<Record<string, unknown>> = [];
  let openCommunicationCases = 0;
  let unassignedCommunicationCases = 0;
  try {
    const { listCases } = await import("../communications/service");
    const result = await listCases({
      organizationId,
      includeClosed: false,
      limit: 50,
    });
    const items = Array.isArray((result as any)?.items)
      ? (result as any).items
      : Array.isArray(result)
        ? result
        : [];
    openCommunicationCases = items.length;
    unassignedCommunicationCases = items.filter((c: any) => !c.ownerUserId).length;
    communicationsList = items.slice(0, 25).map((c: any) => ({
      id: c.id,
      subject: c.subject || c.summary || "Case",
      status: c.status,
      priority: c.priority,
      ownerUserId: c.ownerUserId || null,
      propertyId: c.propertyId || null,
      tenantId: c.tenantId || null,
      awaitingResponse: !!c.awaitingResponse,
      waitingOn: c.waitingOn || null,
      updatedAt: toIso(c.updatedAt || c.lastMessageAt || c.createdAt),
      href: `/communications/cases/${c.id}`,
    }));
    for (const c of communicationsList.slice(0, 12)) {
      sources.push({
        type: "communications",
        id: String(c.id),
        label: `Inbox · ${c.subject}`,
        href: String(c.href),
        updatedAt: c.updatedAt as string | undefined,
      });
    }
  } catch {
    gaps.push("Communications inbox unavailable");
  }

  const { awaitingResponse: awaitingResponseList } = await enrichCommunicationWaits(
    communicationsList,
    now,
    7,
  );

  // ── Tasks (IVY operational cases + pending decisions) ───────────
  let tasksList: Array<Record<string, unknown>> = [];
  let openOperationalTasks = 0;
  let pendingDecisions = 0;
  try {
    const { listCases: listOperationalCases } = await import("./workflowService");
    const { db } = await import("../db");
    const { ivyDecisions } = await import("@shared/ivySchema");
    const { and, eq, desc } = await import("drizzle-orm");

    const cases = await listOperationalCases(organizationId);
    const openCases = cases.filter(
      (c) => c.state !== "closed" && c.state !== "cancelled",
    );
    openOperationalTasks = openCases.length;
    tasksList = openCases.slice(0, 25).map((c) => ({
      id: c.id,
      title: c.title,
      state: c.state,
      caseType: c.caseType,
      propertyId: c.propertyId,
      priority: (c as any).priority || (c as any).severity || null,
      lastEventAt: toIso(c.lastEventAt),
      dueAt: toIso(c.dueAt),
      updatedAt: toIso(c.lastEventAt || c.openedAt),
      href: `/ivy?case=${c.id}`,
    }));
    for (const t of tasksList.slice(0, 12)) {
      sources.push({
        type: "task",
        id: String(t.id),
        label: `Task · ${t.title}`,
        href: String(t.href),
        updatedAt: t.updatedAt as string | undefined,
      });
    }

    const decisions = await db
      .select()
      .from(ivyDecisions)
      .where(and(eq(ivyDecisions.organizationId, organizationId), eq(ivyDecisions.status, "pending")))
      .orderBy(desc(ivyDecisions.createdAt))
      .limit(40);
    pendingDecisions = decisions.length;
    for (const d of decisions.slice(0, 10)) {
      sources.push({
        type: "task",
        id: d.id,
        label: `Decision · ${(d as any).title || d.id}`,
        href: `/ivy/decisions`,
      });
      tasksList.push({
        id: d.id,
        title: (d as any).title || "Pending decision",
        state: "pending_decision",
        caseType: "decision",
        href: `/ivy/decisions`,
      });
    }
  } catch {
    gaps.push("Operational tasks / decisions unavailable");
  }

  // ── Documents (compliance + building documents) ─────────────────
  let documentsList: Array<Record<string, unknown>> = [];
  let totalBuildingDocuments = 0;
  let buildingDocumentsNeedingReview = 0;
  try {
    const { listBuildingDocuments } = await import("../blockManagement/service");
    const buildingDocs = await listBuildingDocuments(organizationId, {});
    totalBuildingDocuments = buildingDocs.length;
    buildingDocumentsNeedingReview = buildingDocs.filter(
      (d) => d.status === "review" || d.status === "draft",
    ).length;
    documentsList = [
      ...complianceDocuments.slice(0, 20).map((d) => ({
        id: d.id,
        kind: "compliance",
        documentType: d.documentType,
        propertyId: d.propertyId,
        property: properties.find((p) => p.id === d.propertyId)?.name || null,
        expiryDate: d.expiryDate,
        status: d.expiryDate && new Date(d.expiryDate) < now ? "expired" : "current",
        href: `/compliance`,
      })),
      ...buildingDocs.slice(0, 20).map((d) => ({
        id: d.id,
        kind: "building",
        documentType: d.title || d.category || "Building document",
        blockId: d.blockId,
        category: d.category,
        status: d.status,
        expiryDate: d.reviewDueAt || null,
        href: `/block-management/documents/${d.id}`,
      })),
    ];
    for (const d of documentsList.slice(0, 15)) {
      sources.push({
        type: "document",
        id: String(d.id),
        label: `Document · ${d.documentType}`,
        href: String(d.href),
      });
    }
  } catch {
    // Still expose compliance docs as documents when BM module is off
    documentsList = complianceDocuments.slice(0, 25).map((d) => ({
      id: d.id,
      kind: "compliance",
      documentType: d.documentType,
      propertyId: d.propertyId,
      property: properties.find((p) => p.id === d.propertyId)?.name || null,
      expiryDate: d.expiryDate,
      status: d.expiryDate && new Date(d.expiryDate) < now ? "expired" : "current",
      href: `/compliance`,
    }));
    for (const d of documentsList.slice(0, 12)) {
      sources.push({
        type: "document",
        id: String(d.id),
        label: `Document · ${d.documentType}`,
        href: String(d.href),
      });
    }
    gaps.push("Building documents module unavailable — compliance docs only");
  }

  // ── Organisation (users / teams / roles — read-only, no secrets) ─
  const staffUsers = users.filter((u) => {
    const role = String((u as any).role || "").toLowerCase();
    return role && role !== "tenant";
  });
  const organisationList: Array<Record<string, unknown>> = [
    ...staffUsers.slice(0, 40).map((u) => ({
      id: u.id,
      kind: "user",
      name:
        [u.firstName, u.lastName].filter(Boolean).join(" ").trim() ||
        u.username ||
        u.email ||
        u.id,
      role: (u as any).role || null,
      email: u.email || null,
      href: `/team`,
    })),
    ...teams.slice(0, 20).map((t: any) => ({
      id: t.id,
      kind: "team",
      name: t.name,
      memberCount: t.memberCount ?? t.membersCount ?? null,
      href: `/team`,
    })),
  ];
  for (const o of organisationList.slice(0, 12)) {
    sources.push({
      type: "organisation",
      id: String(o.id),
      label: `${o.kind === "team" ? "Team" : "User"} · ${o.name}`,
      href: String(o.href),
    });
  }

  // ── Quotes awaiting approval ────────────────────────────────────
  const quotesBundle = await loadQuotesAwaitingApproval(organizationId);
  const quotesAwaitingList = quotesBundle.records;
  gaps.push(...quotesBundle.gaps);
  sources.push(...quotesBundle.sourceRefs);

  // ── Delayed open maintenance ────────────────────────────────────
  const delayedMaintenanceList = classifyMaintenanceDelays(openMaintenance as any, now, 7).slice(
    0,
    25,
  );
  for (const m of delayedMaintenanceList.slice(0, 10)) {
    sources.push({
      type: "maintenance",
      id: String(m.id),
      label: `Delayed · ${m.title || m.id}`,
      href: String(m.href || "/maintenance"),
      updatedAt: m.updatedAt as string | undefined,
    });
  }

  // ── Inspection findings (poor condition evidence) ───────────────
  let inspectionFindingsList: Array<Record<string, unknown>> = [];
  if (options.includeFindings !== false) {
    const findingIds = [
      ...overdueInspections.map((i) => i.id),
      ...inspections.filter((i) => i.status === "completed").slice(0, 15).map((i) => i.id),
    ];
    const findingsBundle = await loadInspectionFindings(organizationId, findingIds);
    inspectionFindingsList = findingsBundle.records;
    gaps.push(...findingsBundle.gaps);
    sources.push(...findingsBundle.sourceRefs);
  }

  for (const i of unassignedInspections.slice(0, 20)) {
    sources.push({
      type: "inspection",
      id: i.id,
      label: `Unassigned inspection · ${properties.find((p) => p.id === i.propertyId)?.name || "Property"}`,
      href: `/inspections/${i.id}`,
      updatedAt: toIso((i as any).updatedAt || i.scheduledDate || i.createdAt),
    });
  }
  for (const i of overdueInspections.slice(0, 20)) {
    sources.push({
      type: "inspection",
      id: i.id,
      label: `Overdue inspection · ${properties.find((p) => p.id === i.propertyId)?.name || "Property"}`,
      href: `/inspections/${i.id}`,
      updatedAt: toIso((i as any).updatedAt || i.scheduledDate || i.createdAt),
    });
  }
  for (const d of expiredCompliance.slice(0, 20)) {
    sources.push({
      type: "compliance",
      id: d.id,
      label: `Expired ${d.documentType || "document"} · ${properties.find((p) => p.id === d.propertyId)?.name || "Property"}`,
      href: `/compliance`,
      updatedAt: toIso((d as any).updatedAt || d.expiryDate),
    });
  }
  for (const m of urgentMaintenance.slice(0, 20)) {
    sources.push({
      type: "maintenance",
      id: m.id,
      label: m.title || "Urgent maintenance",
      href: `/maintenance?tab=requests&requestId=${m.id}`,
      updatedAt: toIso((m as any).updatedAt || m.createdAt),
    });
  }

  if (!properties.length) gaps.push("No properties in organisation");
  if (complianceDocuments.some((d) => !d.expiryDate)) {
    gaps.push("Some compliance documents have no expiry date");
  }

  const propName = (id?: string | null) =>
    properties.find((p) => p.id === id)?.name || "Unknown property";

  const tenantsBase = tenantAssignments.slice(0, 40).map((t) => {
    const name =
      [t.tenantFirstName, t.tenantLastName].filter(Boolean).join(" ").trim() ||
      t.tenantEmail ||
      t.tenantId;
    return {
      id: t.id,
      tenantId: t.tenantId,
      name,
      email: t.tenantEmail || null,
      phone: t.tenantPhone || null,
      propertyId: t.propertyId,
      property: propName(t.propertyId),
      isActive: !!t.isActive,
      leaseStartDate: t.leaseStartDate,
      leaseEndDate: t.leaseEndDate,
      monthlyRent: financeAllowed ? t.monthlyRent : null,
      hasPortalAccess: t.hasPortalAccess,
      updatedAt: toIso((t as any).updatedAt || t.leaseStartDate),
      href: `/tenants/${t.tenantId}`,
    };
  });
  const tenantsList = linkTenancyOpenIssues(
    tenantsBase,
    openMaintenance.map((m) => ({
      id: m.id,
      propertyId: m.propertyId,
      title: m.title,
    })),
    communicationsList,
  );
  for (const t of tenantsList.filter((x) => x.isActive).slice(0, 15)) {
    sources.push({
      type: "tenant",
      id: String(t.id),
      label: `Tenant · ${t.name} · ${t.property}`,
      href: String(t.href),
      updatedAt: t.updatedAt as string | undefined,
    });
  }

  const blocksList = blocks.slice(0, 25).map((b) => ({
    id: b.id,
    name: b.name,
    address: b.address,
    status: (b as any).status || null,
    updatedAt: toIso((b as any).updatedAt),
    href: `/blocks/${b.id}`,
  }));
  for (const b of blocksList.slice(0, 10)) {
    sources.push({
      type: "property",
      id: String(b.id),
      label: `Block · ${b.name}`,
      href: String(b.href),
      updatedAt: b.updatedAt as string | undefined,
    });
  }

  return {
    snapshotAt: now.toISOString(),
    gaps,
    sources,
    summary: {
      totalProperties: properties.length,
      totalBlocks: blocks.length,
      totalInspections: inspections.length,
      overdueInspections: overdueInspections.length,
      upcomingInspections: upcomingInspections.length,
      draftInspections: inspections.filter((i) => i.status === "draft").length,
      inProgressInspections: inspections.filter((i) => i.status === "in_progress").length,
      completedInspections: inspections.filter((i) => i.status === "completed").length,
      unassignedInspections: unassignedInspections.length,
      totalComplianceDocuments: complianceDocuments.length,
      expiredCompliance: expiredCompliance.length,
      expiringCompliance: expiringCompliance.length,
      totalMaintenanceRequests: maintenanceRequests.length,
      openMaintenanceRequests: openMaintenance.length,
      urgentMaintenance: urgentMaintenance.length,
      unassignedMaintenance: unassignedMaintenance.length,
      totalWorkOrders: workOrders.length,
      openWorkOrders: openWorkOrders.length,
      activeTenants: activeTenants.length,
      vacantProperties,
      occupiedProperties,
      openCommunicationCases,
      unassignedCommunicationCases,
      openOperationalTasks,
      pendingDecisions,
      overdueRentPeriods: financeArrearsList.length,
      totalBuildingDocuments,
      buildingDocumentsNeedingReview,
      orgUsers: staffUsers.length,
      orgTeams: teams.length,
      quotesAwaitingApproval: quotesAwaitingList.length,
      delayedMaintenance: delayedMaintenanceList.length,
      awaitingCommsResponse: awaitingResponseList.length,
      inspectionFindings: inspectionFindingsList.length,
      financeHidden,
    },
    overdueInspectionsList: overdueInspections.slice(0, 15).map((i) => ({
      id: i.id,
      propertyId: i.propertyId,
      property: propName(i.propertyId),
      type: i.type,
      scheduledDate: i.scheduledDate,
      status: i.status,
      inspectorId: i.inspectorId || null,
      tenantId: i.tenantId || null,
      updatedAt: toIso((i as any).updatedAt || i.scheduledDate),
      href: `/inspections/${i.id}`,
    })),
    unassignedInspectionsList: unassignedInspections.slice(0, 15).map((i) => ({
      id: i.id,
      propertyId: i.propertyId,
      property: propName(i.propertyId),
      type: i.type,
      scheduledDate: i.scheduledDate,
      status: i.status,
      inspectorId: i.inspectorId || null,
      tenantId: i.tenantId || null,
      updatedAt: toIso((i as any).updatedAt || i.scheduledDate || i.createdAt),
      href: `/inspections/${i.id}`,
    })),
    expiredComplianceList: expiredCompliance.slice(0, 15).map((d) => ({
      id: d.id,
      propertyId: d.propertyId,
      property: propName(d.propertyId),
      documentType: d.documentType,
      expiryDate: d.expiryDate,
      updatedAt: toIso((d as any).updatedAt || d.expiryDate),
      href: `/compliance?documentId=${d.id}`,
    })),
    expiringComplianceList: expiringCompliance.slice(0, 15).map((d) => ({
      id: d.id,
      propertyId: d.propertyId,
      property: propName(d.propertyId),
      documentType: d.documentType,
      expiryDate: d.expiryDate,
      updatedAt: toIso((d as any).updatedAt || d.expiryDate),
      href: `/compliance?documentId=${d.id}`,
    })),
    urgentMaintenanceList: urgentMaintenance.slice(0, 15).map((m) => ({
      id: m.id,
      propertyId: m.propertyId,
      property: propName(m.propertyId),
      title: m.title,
      status: m.status,
      createdAt: m.createdAt,
      updatedAt: toIso((m as any).updatedAt || m.createdAt),
      href: `/maintenance?tab=requests&requestId=${m.id}`,
    })),
    openWorkOrdersList: openWorkOrders.slice(0, 15).map((w) => ({
      id: w.id,
      status: w.status,
      title: (w as any).title || w.id,
      updatedAt: toIso((w as any).updatedAt || (w as any).createdAt),
      href: `/analytics`,
    })),
    unassignedMaintenanceList: unassignedMaintenance.slice(0, 15).map((m) => ({
      id: m.id,
      propertyId: m.propertyId,
      property: propName(m.propertyId),
      title: m.title,
      status: m.status,
      updatedAt: toIso((m as any).updatedAt || m.createdAt),
      href: `/maintenance?tab=requests&requestId=${m.id}`,
    })),
    propertiesList: properties.slice(0, 25).map((p) => ({
      id: p.id,
      name: p.name,
      address: p.address,
      occupied: occupiedPropertyIds.has(p.id),
      updatedAt: toIso((p as any).updatedAt),
      href: `/properties/${p.id}`,
    })),
    blocksList,
    tenantsList,
    financeArrearsList,
    communicationsList,
    tasksList: tasksList.slice(0, 40),
    documentsList,
    organisationList,
    quotesAwaitingList: quotesAwaitingList.slice(0, 25),
    delayedMaintenanceList,
    awaitingResponseList: awaitingResponseList.slice(0, 25),
    inspectionFindingsList: inspectionFindingsList.slice(0, 30),
  };
}

/** Helper for tests / partial mocks that omit extended lists. */
export function withEmptyExtendedLists<T extends Partial<IvyOrgContext>>(
  partial: T,
): T & ReturnType<typeof emptyExtendedLists> {
  return { ...emptyExtendedLists(), ...partial };
}
