import { storage } from "../storage";
import { buildAskFocus, sumByCurrency, type AskFocus, type AskFocusInput } from "./askFocus";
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
  /** Tenants with overdue rent, and what is owed per currency. */
  tenantsInArrears?: number;
  rentOutstanding?: Record<string, number>;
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
  /** Overdue rent added up per tenant, largest debt first. */
  arrearsByTenantList?: Array<Record<string, unknown>>;
  /** Real record changes since a date, for "what changed" questions. */
  recentChanges?: Record<string, unknown> | null;
  /** The property or block the question is about, with all of its own records. */
  focus?: AskFocus | null;
  snapshotAt: string;
  gaps: string[];
};

export type LoadIvyOrgContextOptions = {
  viewerRole?: string | null;
  includeFindings?: boolean;
  /** Also list records added or finished since this date. */
  changedSince?: Date;
  /** Pass the question and open page to also load that record in full. */
  focus?: AskFocusInput;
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

/** Sort by a date field without changing the original; missing dates go last. */
function byDate<T>(rows: T[], pick: (row: T) => unknown, order: "oldest" | "newest" = "oldest"): T[] {
  const missing = order === "oldest" ? Infinity : -Infinity;
  const time = (row: T) => {
    const value = pick(row);
    const ms = value ? new Date(value as string).getTime() : NaN;
    return Number.isNaN(ms) ? missing : ms;
  };
  return [...rows].sort((a, b) => {
    const [x, y] = [time(a), time(b)];
    if (x === y) return 0;
    return order === "oldest" ? (x < y ? -1 : 1) : x > y ? -1 : 1;
  });
}

const MAINTENANCE_PRIORITY: Record<string, number> = { emergency: 0, urgent: 1, high: 2, medium: 3, low: 4 };

function byPriority<T extends { priority?: string | null }>(rows: T[]): T[] {
  const rank = (row: T) => MAINTENANCE_PRIORITY[String(row.priority || "")] ?? 5;
  return [...rows].sort((a, b) => rank(a) - rank(b));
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

  const propertyById = new Map(properties.map((p) => [p.id, p]));
  const blockById = new Map(blocks.map((b) => [b.id, b]));
  /** A record belongs to a property, or to a whole block. */
  const placeName = (row: { propertyId?: string | null; blockId?: string | null }) =>
    (row.propertyId && propertyById.get(row.propertyId)?.name) ||
    (row.blockId && blockById.get(row.blockId)?.name) ||
    "Whole organisation";

  const now = new Date();
  const thirtyDays = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const sources: IvyEvidenceSource[] = [];
  const gaps: string[] = [];

  // Open = still actionable (exclude terminal completed/reviewed).
  const openInspections = inspections.filter(
    (i) => i.status !== "completed" && i.status !== "reviewed",
  );
  const overdueInspections = byDate(
    openInspections.filter((i) => i.scheduledDate && new Date(i.scheduledDate) < now),
    (i) => i.scheduledDate,
  );
  const upcomingInspections = openInspections.filter(
    (i) => i.scheduledDate && new Date(i.scheduledDate) >= now,
  );
  // Unassigned = no inspector on an open inspection (inspectorId is the work assignee).
  const unassignedInspections = byDate(
    openInspections.filter((i) => !(i.inspectorId && String(i.inspectorId).trim())),
    (i) => i.scheduledDate,
  );
  const expiredCompliance = byDate(
    complianceDocuments.filter((d) => d.expiryDate && new Date(d.expiryDate) < now),
    (d) => d.expiryDate,
  );
  const expiringCompliance = byDate(
    complianceDocuments.filter((d) => {
      if (!d.expiryDate) return false;
      const expiry = new Date(d.expiryDate);
      return expiry >= now && expiry <= thirtyDays;
    }),
    (d) => d.expiryDate,
  );
  const maintenanceByAge = byPriority(byDate(maintenanceRequests, (m) => m.createdAt));
  const openMaintenance = maintenanceByAge.filter(
    (m) => m.status === "pending" || m.status === "in_progress" || m.status === "open",
  );
  const urgentMaintenance = maintenanceByAge.filter(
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
  const openWorkOrders = byDate(
    workOrders.filter(
      (w) =>
        w.status === "pending_acceptance" ||
        w.status === "assigned" ||
        w.status === "in_progress" ||
        w.status === "waiting_parts",
    ),
    (w) => w.slaDue || w.createdAt,
  );
  const activeTenants = tenantAssignments.filter((t) => t.isActive);
  const occupiedPropertyIds = new Set(
    activeTenants.map((t) => t.propertyId).filter(Boolean) as string[],
  );
  const occupiedProperties = occupiedPropertyIds.size;
  const vacantProperties = Math.max(0, properties.length - occupiedProperties);

  // ── Finance (rent arrears) — role-gated ─────────────────────────
  let financeArrearsList: Array<Record<string, unknown>> = [];
  let arrearsByTenantList: Array<Record<string, unknown>> = [];
  let overdueRentPeriods: Array<Record<string, any>> = [];
  let financeHidden = false;
  if (!financeAllowed) {
    financeHidden = true;
    gaps.push("Rent/finance balances hidden — role lacks finance permission");
  } else {
    try {
      const { listOverdueRentPeriodsForOrganization } = await import("../propertyFinanceService");
      const overdueRent = await listOverdueRentPeriodsForOrganization(organizationId);
      overdueRentPeriods = overdueRent;
      financeArrearsList = overdueRent.slice(0, 25).map((r) => ({
        id: r.id,
        propertyId: r.propertyId,
        property: placeName(r),
        tenantName: r.tenantName,
        periodLabel: r.periodLabel,
        amountOutstanding: r.amountOutstanding,
        currency: r.currency,
        dueDate: r.dueDate,
        daysOverdue: r.daysOverdue,
        updatedAt: toIso(r.dueDate),
        href: `/properties/${r.propertyId}`,
      }));
      const byTenant = new Map<string, typeof overdueRent>();
      for (const r of overdueRent) {
        const key = `${r.tenantName}|${r.propertyId}|${r.currency}`;
        byTenant.set(key, [...(byTenant.get(key) || []), r]);
      }
      arrearsByTenantList = [...byTenant.values()]
        .map((rows) => ({
          id: rows[0].id,
          tenantName: rows[0].tenantName,
          property: placeName(rows[0]),
          overduePeriods: rows.length,
          amountOutstanding: sumByCurrency(rows)[rows[0].currency],
          currency: rows[0].currency,
          oldestDueDate: rows[0].dueDate,
          href: `/properties/${rows[0].propertyId}`,
        }))
        .sort((a, b) => b.amountOutstanding - a.amountOutstanding);
      for (const r of arrearsByTenantList.slice(0, 15)) {
        sources.push({
          type: "finance",
          id: String(r.id),
          label: `Rent arrears · ${r.tenantName} · ${r.property}`,
          href: String(r.href),
          updatedAt: toIso(r.oldestDueDate as Date),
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
    const { countOpenCases } = await import("../communications/service");
    ({ open: openCommunicationCases, unassigned: unassignedCommunicationCases } =
      await countOpenCases(organizationId));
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
    const { countOpenDecisions } = await import("./decisionService");
    pendingDecisions = (await countOpenDecisions(organizationId)) ?? decisions.length;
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
  const documentsBySoonest = byDate(complianceDocuments, (d) => d.expiryDate);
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
      ...documentsBySoonest.slice(0, 20).map((d) => ({
        id: d.id,
        kind: "compliance",
        documentType: d.documentType,
        propertyId: d.propertyId,
        property: placeName(d),
        expiryDate: d.expiryDate,
        status: d.expiryDate && new Date(d.expiryDate) < now ? "expired" : "current",
        href: `/compliance?documentId=${d.id}`,
      })),
      ...buildingDocs.slice(0, 20).map((d) => ({
        id: d.id,
        kind: "building",
        documentType: d.title || d.category || "Building document",
        blockId: d.blockId,
        property: placeName({ blockId: d.blockId }),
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
        label: `Document · ${d.documentType} · ${d.property}`,
        href: String(d.href),
      });
    }
  } catch {
    // Still expose compliance docs as documents when BM module is off
    documentsList = documentsBySoonest.slice(0, 25).map((d) => ({
      id: d.id,
      kind: "compliance",
      documentType: d.documentType,
      propertyId: d.propertyId,
      property: placeName(d),
      expiryDate: d.expiryDate,
      status: d.expiryDate && new Date(d.expiryDate) < now ? "expired" : "current",
      href: `/compliance?documentId=${d.id}`,
    }));
    for (const d of documentsList.slice(0, 12)) {
      sources.push({
        type: "document",
        id: String(d.id),
        label: `Document · ${d.documentType} · ${d.property}`,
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
  const delayedMaintenance = classifyMaintenanceDelays(openMaintenance as any, now, 7);
  const delayedMaintenanceList: Array<Record<string, unknown>> = delayedMaintenance.slice(0, 25).map((m) => ({
    ...m,
    property: placeName(openMaintenance.find((row) => row.id === m.id) || {}),
    href: `/maintenance?tab=requests&requestId=${m.id}`,
  }));
  for (const m of delayedMaintenanceList.slice(0, 10)) {
    sources.push({
      type: "maintenance",
      id: String(m.id),
      label: `Delayed · ${m.title || m.id} · ${m.property}`,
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
      label: `Unassigned inspection · ${placeName(i)}`,
      href: `/inspections/${i.id}/capture`,
      updatedAt: toIso((i as any).updatedAt || i.scheduledDate || i.createdAt),
    });
  }
  for (const i of overdueInspections.slice(0, 20)) {
    sources.push({
      type: "inspection",
      id: i.id,
      label: `Overdue inspection · ${placeName(i)}`,
      href: `/inspections/${i.id}/capture`,
      updatedAt: toIso((i as any).updatedAt || i.scheduledDate || i.createdAt),
    });
  }
  for (const d of expiredCompliance.slice(0, 20)) {
    sources.push({
      type: "compliance",
      id: d.id,
      label: `Expired · ${d.documentType || "Document"} · ${placeName(d)}`,
      href: `/compliance?documentId=${d.id}`,
      updatedAt: toIso((d as any).updatedAt || d.expiryDate),
    });
  }
  for (const m of urgentMaintenance.slice(0, 20)) {
    sources.push({
      type: "maintenance",
      id: m.id,
      label: `Urgent repair · ${m.title || "Maintenance"} · ${placeName(m)}`,
      href: `/maintenance?tab=requests&requestId=${m.id}`,
      updatedAt: toIso((m as any).updatedAt || m.createdAt),
    });
  }

  if (!properties.length) gaps.push("No properties in organisation");
  if (complianceDocuments.some((d) => !d.expiryDate)) {
    gaps.push("Some compliance documents have no expiry date");
  }

  const tenantsBase = [...activeTenants, ...tenantAssignments.filter((t) => !t.isActive)].slice(0, 40).map((t) => {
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
      property: placeName(t),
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

  for (const w of openWorkOrders.slice(0, 15)) {
    sources.push({
      type: "work_order",
      id: w.id,
      label: `Work order · ${w.maintenanceRequest?.title || "Job"} · ${placeName(w.maintenanceRequest || {})}`,
      href: `/maintenance/work-orders/${w.id}`,
      updatedAt: toIso(w.updatedAt || w.createdAt),
    });
  }

  const focus = options.focus
    ? buildAskFocus(options.focus, {
        properties,
        blocks,
        tenants: tenantAssignments,
        inspections,
        compliance: complianceDocuments,
        maintenance: maintenanceRequests,
        workOrders,
        arrears: overdueRentPeriods,
        now,
      })
    : null;

  let recentChanges: Record<string, unknown> | null = null;
  if (options.changedSince) {
    const since = options.changedSince;
    const recent = (value: unknown) => !!value && new Date(value as string) >= since;
    const group = <T,>(rows: T[], describe: (row: T) => string) => ({
      count: rows.length,
      examples: rows.slice(0, 5).map(describe),
    });
    const done = new Set(["completed", "closed", "resolved"]);
    recentChanges = {
      since: since.toISOString().slice(0, 10),
      repairsReported: group(
        maintenanceByAge.filter((m) => recent(m.createdAt)),
        (m) => `${m.title} · ${placeName(m)}`,
      ),
      repairsFinished: group(
        maintenanceByAge.filter((m) => done.has(m.status) && recent(m.updatedAt)),
        (m) => `${m.title} · ${placeName(m)}`,
      ),
      workOrdersRaised: group(
        workOrders.filter((w) => recent(w.createdAt)),
        (w) => `${w.maintenanceRequest?.title || "Work order"} · ${placeName(w.maintenanceRequest || {})}`,
      ),
      inspectionsScheduled: group(
        inspections.filter((i) => recent(i.createdAt)),
        (i) => `${i.type} · ${placeName(i)}`,
      ),
      inspectionsCompleted: group(
        inspections.filter((i) => recent(i.completedDate)),
        (i) => `${i.type} · ${placeName(i)}`,
      ),
      complianceDocumentsAdded: group(
        complianceDocuments.filter((d) => recent(d.createdAt)),
        (d) => `${d.documentType} · ${placeName(d)}`,
      ),
      complianceDocumentsExpired: group(
        expiredCompliance.filter((d) => recent(d.expiryDate)),
        (d) => `${d.documentType} · ${placeName(d)}`,
      ),
      propertiesAdded: group(properties.filter((p) => recent(p.createdAt)), (p) => p.name),
      tenanciesAdded: group(
        activeTenants.filter((t) => recent(t.createdAt)),
        (t) => placeName(t),
      ),
    };
  }

  return {
    snapshotAt: now.toISOString(),
    gaps,
    recentChanges,
    focus,
    arrearsByTenantList: arrearsByTenantList.slice(0, 25),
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
      overdueRentPeriods: overdueRentPeriods.length,
      ...(financeHidden
        ? {}
        : {
            tenantsInArrears: arrearsByTenantList.length,
            rentOutstanding: sumByCurrency(overdueRentPeriods),
          }),
      totalBuildingDocuments,
      buildingDocumentsNeedingReview,
      orgUsers: staffUsers.length,
      orgTeams: teams.length,
      quotesAwaitingApproval: quotesAwaitingList.length,
      delayedMaintenance: delayedMaintenance.length,
      awaitingCommsResponse: awaitingResponseList.length,
      inspectionFindings: inspectionFindingsList.length,
      financeHidden,
    },
    overdueInspectionsList: overdueInspections.slice(0, 15).map((i) => ({
      id: i.id,
      propertyId: i.propertyId,
      property: placeName(i),
      type: i.type,
      scheduledDate: i.scheduledDate,
      status: i.status,
      inspectorId: i.inspectorId || null,
      tenantId: i.tenantId || null,
      updatedAt: toIso((i as any).updatedAt || i.scheduledDate),
      href: `/inspections/${i.id}/capture`,
    })),
    unassignedInspectionsList: unassignedInspections.slice(0, 15).map((i) => ({
      id: i.id,
      propertyId: i.propertyId,
      property: placeName(i),
      type: i.type,
      scheduledDate: i.scheduledDate,
      status: i.status,
      inspectorId: i.inspectorId || null,
      tenantId: i.tenantId || null,
      updatedAt: toIso((i as any).updatedAt || i.scheduledDate || i.createdAt),
      href: `/inspections/${i.id}/capture`,
    })),
    expiredComplianceList: expiredCompliance.slice(0, 15).map((d) => ({
      id: d.id,
      propertyId: d.propertyId,
      property: placeName(d),
      documentType: d.documentType,
      expiryDate: d.expiryDate,
      updatedAt: toIso((d as any).updatedAt || d.expiryDate),
      href: `/compliance?documentId=${d.id}`,
    })),
    expiringComplianceList: expiringCompliance.slice(0, 15).map((d) => ({
      id: d.id,
      propertyId: d.propertyId,
      property: placeName(d),
      documentType: d.documentType,
      expiryDate: d.expiryDate,
      updatedAt: toIso((d as any).updatedAt || d.expiryDate),
      href: `/compliance?documentId=${d.id}`,
    })),
    urgentMaintenanceList: urgentMaintenance.slice(0, 15).map((m) => ({
      id: m.id,
      propertyId: m.propertyId,
      property: placeName(m),
      title: m.title,
      status: m.status,
      createdAt: m.createdAt,
      updatedAt: toIso((m as any).updatedAt || m.createdAt),
      href: `/maintenance?tab=requests&requestId=${m.id}`,
    })),
    openWorkOrdersList: openWorkOrders.slice(0, 15).map((w) => ({
      id: w.id,
      status: w.status,
      title: w.maintenanceRequest?.title || "Work order",
      property: placeName(w.maintenanceRequest || {}),
      priority: w.maintenanceRequest?.priority || null,
      dueDate: w.slaDue || null,
      assignedTo:
        w.contractor?.companyName ||
        [w.assignedToUser?.firstName, w.assignedToUser?.lastName].filter(Boolean).join(" ") ||
        null,
      updatedAt: toIso(w.updatedAt || w.createdAt),
      href: `/maintenance/work-orders/${w.id}`,
    })),
    unassignedMaintenanceList: unassignedMaintenance.slice(0, 15).map((m) => ({
      id: m.id,
      propertyId: m.propertyId,
      property: placeName(m),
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
