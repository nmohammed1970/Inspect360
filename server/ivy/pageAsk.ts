/**
 * Page-aware Ask grounding — every Inspect360 screen IVY can see,
 * answered from THIS organisation’s live data for that screen.
 */

import { resolveIvyPageFromLocation } from "@shared/ivyPageCatalog";

export type AskPageContext = {
  pageLabel?: string | null;
  contextType?: string | null;
  contextId?: string | null;
  location?: string | null;
  pageKey?: string | null;
};

export function isExplainPageIntent(message: string): boolean {
  const m = String(message || "").toLowerCase().trim();
  return (
    /explain this page/.test(m) ||
    /what('?s| is) this page( about)?/.test(m) ||
    /what does this page( do| show| mean)?/.test(m) ||
    /tell me about this page/.test(m) ||
    /describe this page/.test(m) ||
    /what am i looking at/.test(m)
  );
}

/** Resolve page from URL first (authoritative), then optional pageKey hint. */
export function resolvePageKey(page: AskPageContext): string {
  const loc = String(page.location || "").trim();
  if (loc) {
    const resolved = resolveIvyPageFromLocation(loc);
    if (resolved.key !== "unknown") return resolved.key;
  }
  if (page.pageKey) return String(page.pageKey);
  if (page.contextType) {
    const fromType = resolveIvyPageFromLocation(`/${page.contextType}`);
    if (fromType.key !== "unknown") return fromType.key;
    return String(page.contextType);
  }
  return "unknown";
}

export function pagePurpose(page: AskPageContext): string {
  const loc = String(page.location || "").trim();
  if (loc) return resolveIvyPageFromLocation(loc).purpose;
  const key = resolvePageKey(page);
  const label = page.pageLabel?.trim();
  if (label) return `${label} — explain what this screen is for using DATA for this organisation only.`;
  return `Inspect360 screen (${key}) — answer only from DATA for this organisation.`;
}

function slimList<T extends Record<string, unknown>>(
  rows: T[],
  limit: number,
  pick: (row: T) => Record<string, unknown>,
) {
  return rows.slice(0, limit).map(pick);
}

type WatchLike = {
  generatedAt: string;
  expiries?: Array<{ documentType?: string; status: string; expiryDate?: string }>;
  unassigned?: Array<{ title?: string; priority?: string }>;
  repeatedDefects?: Array<{ title?: string; count: number; propertyId?: string | null }>;
  blockedDeps?: Array<{
    stageKey: string;
    stageLabel?: string;
    status: string;
    waitingOn?: string | null;
    overdue?: boolean;
  }>;
  workload?: {
    unassignedCount?: number;
    uneven?: Array<{ label: string; openCount: number }>;
  };
};

export function buildCompactWatchAskPayload(watch: WatchLike) {
  const expired = (watch.expiries || []).filter((e) => e.status === "expired");
  const upcoming = (watch.expiries || []).filter((e) => e.status !== "expired");
  return {
    page: "Portfolio Watch",
    at: watch.generatedAt,
    counts: {
      expiries: (watch.expiries || []).length,
      expired: expired.length,
      dueSoon: upcoming.length,
      unassigned: watch.workload?.unassignedCount ?? (watch.unassigned || []).length,
      repeatedDefects: (watch.repeatedDefects || []).length,
      blocked: (watch.blockedDeps || []).length,
      unevenLoad: (watch.workload?.uneven || []).length,
    },
    expiries: slimList(watch.expiries || [], 6, (e) => ({
      documentType: e.documentType,
      status: e.status,
      expiryDate: e.expiryDate,
    })),
    unassigned: slimList(watch.unassigned || [], 8, (u) => ({
      title: u.title,
      priority: u.priority,
    })),
    repeatedDefects: slimList(watch.repeatedDefects || [], 5, (r) => ({
      title: r.title,
      count: r.count,
      propertyId: r.propertyId,
    })),
    blocked: slimList(watch.blockedDeps || [], 5, (b) => ({
      stage: b.stageLabel || b.stageKey,
      status: b.status,
      waitingOn: b.waitingOn,
      overdue: b.overdue,
    })),
    unevenWorkload: slimList(watch.workload?.uneven || [], 5, (w) => ({
      label: w.label,
      openCount: w.openCount,
    })),
  };
}

export function formatWatchPageMarkdown(watch: WatchLike, options?: { reason?: string }): string {
  const data = buildCompactWatchAskPayload(watch);
  const c = data.counts;
  const expiryLines =
    data.expiries.length > 0
      ? data.expiries.map(
          (e) =>
            `- ${e.documentType || "Document"} · ${e.status}${e.expiryDate ? ` · ${String(e.expiryDate).slice(0, 10)}` : ""}`,
        )
      : ["- None"];
  const unassignedLines =
    data.unassigned.length > 0
      ? data.unassigned.map((u) => `- ${u.title || "Untitled"}`)
      : ["- None"];

  return [
    options?.reason ||
      "Portfolio Watch shows expiry, unassigned, repeat-defect, blocked, and workload signals for this organisation.",
    "",
    "## What this page is",
    "- Screen: Portfolio Watch (Digital Employee)",
    "- Purpose: spot work that needs an Instruct cue before it becomes urgent",
    "",
    "## Key findings",
    `- Expiries: ${c.expiries} (${c.expired} expired, ${c.dueSoon} due soon)`,
    `- Unassigned maintenance: ${c.unassigned}`,
    `- Repeated defects: ${c.repeatedDefects}`,
    `- Blocked LiveFlow stages: ${c.blocked}`,
    `- Uneven workload flags: ${c.unevenLoad}`,
    "",
    "## Expiries (sample)",
    ...expiryLines,
    "",
    "## Unassigned (sample)",
    ...unassignedLines,
  ].join("\n");
}

export function formatGenericPageMarkdown(input: {
  pageLabel: string;
  purpose: string;
  snapshotAt: string;
  reason?: string;
  findings?: string[];
  samples?: string[];
}): string {
  const findings =
    input.findings && input.findings.length > 0
      ? input.findings
      : ["- Live list not attached; page purpose is known for this organisation."];
  const samples =
    input.samples && input.samples.length > 0
      ? ["", "## On this page (sample)", ...input.samples]
      : [];
  return [
    "## Summary",
    input.reason || `You are on ${input.pageLabel}.`,
    "",
    "## What this page is",
    `- ${input.purpose}`,
    "",
    "## Key findings",
    ...findings,
    ...samples,
  ].join("\n");
}

type PageBundle = {
  data: unknown;
  findings: string[];
  samples: string[];
  label: string;
};

async function loadBlocksPageData(organizationId: string): Promise<PageBundle> {
  const { storage } = await import("../storage");
  const blocks = await storage.getBlocksWithStats(organizationId);
  const list = Array.isArray(blocks) ? blocks : [];
  const overdueTotal = list.reduce((s, b) => s + Number(b?.stats?.overdueInspections || 0), 0);
  const dueTotal = list.reduce((s, b) => s + Number(b?.stats?.inspectionsDue || 0), 0);
  const unitsTotal = list.reduce((s, b) => s + Number(b?.stats?.totalUnits || 0), 0);
  const occupiedTotal = list.reduce((s, b) => s + Number(b?.stats?.occupiedUnits || 0), 0);
  const vacantUnits = Math.max(0, unitsTotal - occupiedTotal);
  const vacantBlocks = list.filter(
    (b) => String(b?.stats?.occupancyStatus || "").toLowerCase() === "vacant",
  ).length;

  const rows = list.slice(0, 12).map((b: any) => {
    const occupied = Number(b?.stats?.occupiedUnits ?? 0);
    const total = Number(b?.stats?.totalUnits ?? 0);
    return {
      name: b.name,
      address: b.address,
      units: `${occupied}/${total}`,
      vacantUnits: Math.max(0, total - occupied),
      overdue: b?.stats?.overdueInspections ?? 0,
      due: b?.stats?.inspectionsDue ?? 0,
      occupancy: b?.stats?.occupancyStatus || null,
      complianceRate: b?.stats?.complianceRate ?? null,
    };
  });

  return {
    label: "Blocks & Buildings",
    data: {
      page: "Blocks & Buildings",
      glossary: {
        unitEqualsProperty: true,
        note: "In Inspect360, unit === property. vacantUnits === vacantProperties.",
      },
      counts: {
        blocks: list.length,
        // unit === property in this product
        totalPropertiesOrUnits: unitsTotal,
        occupiedPropertiesOrUnits: occupiedTotal,
        vacantPropertiesOrUnits: vacantUnits,
        // kept for compatibility; same values
        totalUnits: unitsTotal,
        occupiedUnits: occupiedTotal,
        vacantUnits,
        totalProperties: unitsTotal,
        occupiedProperties: occupiedTotal,
        vacantProperties: vacantUnits,
        vacantBlocks,
        inspectionsDue: dueTotal,
        overdueInspections: overdueTotal,
      },
      blocks: rows.map((r) => ({
        ...r,
        vacantProperties: r.vacantUnits,
        propertiesOrUnits: r.units,
      })),
    },
    findings: [
      `- Blocks on this screen: ${list.length}`,
      `- Properties (units) occupied: ${occupiedTotal}`,
      `- Properties (units) vacant: ${vacantUnits}`,
      `- Blocks not fully occupied (vacant blocks): ${vacantBlocks}`,
      `- Inspections due: ${dueTotal}`,
      `- Overdue inspections (across blocks): ${overdueTotal}`,
    ],
    samples: rows.map(
      (r) =>
        `- ${r.name || "Block"} · properties/units ${r.units} (vacant ${r.vacantUnits}) · overdue ${r.overdue}${r.occupancy ? ` · ${r.occupancy}` : ""}`,
    ),
  };
}

function fromOrgSummary(orgData: any, pageLabel: string, findings: string[], samples: string[] = []): PageBundle {
  return {
    label: pageLabel,
    data: { page: pageLabel, summary: orgData?.summary || {}, lists: orgData },
    findings,
    samples,
  };
}

const RECORD_PAGES: Record<string, string> = {
  property: "Property",
  property_form: "Property",
  property_tenants: "Property tenants",
  block: "Block",
  block_form: "Block",
  block_tenants: "Block tenants",
  inspection: "Inspection",
  inspection_form: "Inspection",
  inspection_workflow: "Inspection",
  maintenance: "Maintenance request",
  work_order: "Work order",
  tenants: "Tenant",
};

async function loadPageBundle(
  key: string,
  organizationId: string,
  orgData: any,
): Promise<PageBundle | null> {
  const s = orgData?.summary || {};

  // A single record is open: describe that record, not organisation-wide counts.
  const open = RECORD_PAGES[key] ? orgData?.focus?.records?.[0] : null;
  if (open && orgData.focus.from === "page") {
    const c = open.counts || {};
    return {
      label: RECORD_PAGES[key],
      data: { page: RECORD_PAGES[key], openRecord: open.name, note: "Full details are in portfolio.focus." },
      findings: [
        `- ${open.name}${open.kind === "block" ? ` · ${open.occupiedUnits} of ${open.unitCount} units occupied` : ` · ${open.occupied ? "occupied" : "vacant"}`}`,
        `- Compliance documents: ${c.complianceDocuments} (${c.expiredDocuments} expired)`,
        `- Open maintenance: ${c.openMaintenance}`,
        `- Open work orders: ${c.openWorkOrders}`,
        `- Inspections: ${c.inspections}`,
        `- Active tenants: ${c.activeTenants}`,
      ],
      samples: (open.openMaintenance || []).slice(0, 5).map((m: any) => `- ${m.title} · ${m.priority}`),
    };
  }

  switch (key) {
    case "blocks":
    case "block":
    case "block_form":
    case "block_tenants":
    case "bm_hub":
    case "bm_mobilisation":
    case "bm_people":
    case "bm_ppm":
    case "bm_projects":
    case "bm_legal":
    case "bm_risk":
    case "bm_documents":
    case "bm_reports":
    case "bm_finance":
    case "bm_assets":
    case "bm_maintenance":
    case "bm_compliance":
      return loadBlocksPageData(organizationId);

    case "bm_inventory": {
      const { stockFactsForIvy } = await import("../stock/ivyFacts");
      return stockFactsForIvy(organizationId);
    }

    case "properties":
    case "property":
    case "property_form":
    case "property_tenants":
    case "tenants": {
      const props = Array.isArray(orgData?.properties) ? orgData.properties : [];
      return {
        label: key === "property" ? "Property" : "Properties",
        data: {
          page: "Properties",
          counts: {
            properties: s.totalProperties ?? props.length,
            overdueInspections: s.overdueInspections ?? 0,
            urgentMaintenance: s.urgentMaintenance ?? 0,
          },
          properties: props.slice(0, 12),
        },
        findings: [
          `- Properties (units): ${s.totalProperties ?? props.length}`,
          `- Overdue inspections: ${s.overdueInspections ?? 0}`,
          `- Urgent maintenance: ${s.urgentMaintenance ?? 0}`,
        ],
        samples: props.slice(0, 8).map((p: any) => `- ${p.name || p.id}`),
      };
    }

    case "inspections":
    case "inspection":
    case "inspection_form":
    case "inspection_workflow": {
      const overdue = Array.isArray(orgData?.overdue) ? orgData.overdue : [];
      const unassigned = Array.isArray(orgData?.unassignedInspections)
        ? orgData.unassignedInspections
        : [];
      return {
        label: key.startsWith("inspection") && key !== "inspections" ? "Inspection" : "Inspections",
        data: {
          page: "Inspections",
          counts: {
            total: s.totalInspections ?? 0,
            overdue: s.overdueInspections ?? 0,
            unassigned: s.unassignedInspections ?? 0,
            upcoming: s.upcomingInspections ?? 0,
            inProgress: s.inProgressInspections ?? 0,
            completed: s.completedInspections ?? 0,
          },
          overdueSample: overdue.slice(0, 10),
          unassignedSample: unassigned.slice(0, 10),
        },
        findings: [
          `- Total inspections: ${s.totalInspections ?? 0}`,
          `- Overdue: ${s.overdueInspections ?? 0}`,
          `- Unassigned: ${s.unassignedInspections ?? 0}`,
          `- In progress: ${s.inProgressInspections ?? 0}`,
          `- Upcoming: ${s.upcomingInspections ?? 0}`,
          `- Completed: ${s.completedInspections ?? 0}`,
        ],
        samples: [
          ...unassigned
            .slice(0, 5)
            .map((r: any) => `- Unassigned: ${r.property || r.propertyName || r.id || "Inspection"}`),
          ...overdue
            .slice(0, 5)
            .map((r: any) => `- Overdue: ${r.property || r.propertyName || r.id || "Inspection"}`),
        ],
      };
    }

    case "maintenance_list":
    case "maintenance":
    case "maintenance_feedback":
    case "work_orders":
    case "work_order":
    case "analytics":
    case "maintenance_finance": {
      const urgent = Array.isArray(orgData?.urgentMaint) ? orgData.urgentMaint : [];
      const unassigned = Array.isArray(orgData?.unassignedMaint) ? orgData.unassignedMaint : [];
      const openWOs = Array.isArray(orgData?.openWOs) ? orgData.openWOs : [];
      return {
        label:
          key === "work_orders" || key === "work_order" || key === "analytics"
            ? "Work orders"
            : key === "maintenance_finance"
              ? "Quotes & invoicing"
              : "Maintenance",
        data: {
          page: "Maintenance / work orders",
          counts: {
            open: s.openMaintenanceRequests ?? 0,
            urgent: s.urgentMaintenance ?? 0,
            unassigned: s.unassignedMaintenance ?? 0,
            openWorkOrders: s.openWorkOrders ?? 0,
          },
          urgentSample: urgent.slice(0, 8),
          unassignedSample: unassigned.slice(0, 8),
          openWorkOrdersSample: openWOs.slice(0, 8),
        },
        findings: [
          `- Open maintenance: ${s.openMaintenanceRequests ?? 0}`,
          `- Urgent: ${s.urgentMaintenance ?? 0}`,
          `- Unassigned: ${s.unassignedMaintenance ?? 0}`,
          `- Open work orders: ${s.openWorkOrders ?? 0}`,
        ],
        samples: [
          ...urgent.slice(0, 3).map((r: any) => `- Urgent: ${r.title || r.id}`),
          ...unassigned.slice(0, 3).map((r: any) => `- Unassigned: ${r.title || r.id}`),
          ...openWOs.slice(0, 3).map((r: any) => `- WO: ${r.title || r.id}`),
        ],
      };
    }

    case "compliance":
    case "hmo": {
      const expired = Array.isArray(orgData?.expiredCompliance) ? orgData.expiredCompliance : [];
      const expiring = Array.isArray(orgData?.expiringCompliance) ? orgData.expiringCompliance : [];
      return {
        label: key === "hmo" ? "HMO Portfolio" : "Compliance",
        data: {
          page: key === "hmo" ? "HMO Portfolio" : "Compliance",
          counts: {
            documents: s.totalComplianceDocuments ?? 0,
            expired: s.expiredCompliance ?? 0,
            expiring30d: s.expiringCompliance ?? 0,
          },
          expiredSample: expired.slice(0, 8),
          expiringSample: expiring.slice(0, 8),
        },
        findings: [
          `- Compliance documents: ${s.totalComplianceDocuments ?? 0}`,
          `- Expired: ${s.expiredCompliance ?? 0}`,
          `- Expiring (30d): ${s.expiringCompliance ?? 0}`,
        ],
        samples: [
          ...expired.slice(0, 4).map((r: any) => `- Expired: ${r.documentType || r.id}`),
          ...expiring.slice(0, 4).map((r: any) => `- Expiring: ${r.documentType || r.id}`),
        ],
      };
    }

    case "dashboard":
      return fromOrgSummary(
        orgData,
        "Operations Dashboard",
        [
          `- Properties: ${s.totalProperties ?? 0}`,
          `- Blocks: ${s.totalBlocks ?? 0}`,
          `- Overdue inspections: ${s.overdueInspections ?? 0}`,
          `- Expired compliance: ${s.expiredCompliance ?? 0}`,
          `- Urgent maintenance: ${s.urgentMaintenance ?? 0}`,
          `- Unassigned maintenance: ${s.unassignedMaintenance ?? 0}`,
          `- Open work orders: ${s.openWorkOrders ?? 0}`,
        ],
      );

    case "communications":
    case "comms_analytics":
    case "comms_settings":
    case "comms_case":
    case "messages":
      return fromOrgSummary(orgData, "Communications", [
        `- Related open maintenance (context): ${s.openMaintenanceRequests ?? 0}`,
        `- Urgent maintenance (context): ${s.urgentMaintenance ?? 0}`,
        "- Inbox case lists are on the Communications screens; ask about safety/assignment using portfolio ops DATA.",
      ]);

    case "rent":
      return fromOrgSummary(orgData, "Rent management", [
        `- Active tenants (portfolio): ${s.activeTenants ?? 0}`,
        `- Properties: ${s.totalProperties ?? 0}`,
        "- Rent schedules/arrears live on the Rent screens for this organisation.",
      ]);

    case "assets":
      return fromOrgSummary(orgData, "Internal Inventory", [
        `- Properties in portfolio: ${s.totalProperties ?? 0}`,
        `- Blocks: ${s.totalBlocks ?? 0}`,
        "- Asset rows are managed on the Internal Inventory screen for this organisation.",
      ]);

    case "comparisons":
    case "reports":
    case "ivy_reports":
      return fromOrgSummary(orgData, key === "ivy_reports" ? "IVY Reports" : "Reports", [
        `- Overdue inspections: ${s.overdueInspections ?? 0}`,
        `- Expired compliance: ${s.expiredCompliance ?? 0}`,
        `- Open maintenance: ${s.openMaintenanceRequests ?? 0}`,
      ]);

    case "watch":
      return null; // handled specially

    case "workspace":
    case "decisions":
    case "ivy_settings":
      return fromOrgSummary(orgData, key === "decisions" ? "Decision Centre" : key === "ivy_settings" ? "Manage IVY" : "IVY Workspace", [
        `- Pending ops context — overdue inspections: ${s.overdueInspections ?? 0}`,
        `- Urgent maintenance: ${s.urgentMaintenance ?? 0}`,
        `- Unassigned maintenance: ${s.unassignedMaintenance ?? 0}`,
      ]);

    case "contacts":
    case "community":
    case "feedback":
    case "billing":
    case "settings_app":
    case "partner":
    case "profile": {
      const adminLabels: Record<string, string> = {
        contacts: "Contacts",
        community: "Community moderation",
        feedback: "Feedback",
        billing: "Billing",
        settings_app: "Settings",
        partner: "Partner programme",
        profile: "Profile",
      };
      return fromOrgSummary(orgData, adminLabels[key] || key, [
        `- Organisation portfolio size: ${s.totalProperties ?? 0} properties / ${s.totalBlocks ?? 0} blocks`,
        "- This screen is configuration/admin; use ops DATA only when the question is about portfolio status.",
      ]);
    }

    default:
      return null;
  }
}

/**
 * Build Ask DATA + fallback text grounded in the current page.
 */
export async function buildPageGroundedAsk(input: {
  organizationId: string;
  page: AskPageContext;
  message: string;
  orgData: unknown;
  orgFallbackMarkdown: string;
  orgSnapshotAt: string;
}): Promise<{
  data: unknown;
  systemExtra: string;
  fallbackMarkdown: string;
  preferDeterministicExplain: boolean;
}> {
  const page = input.page;
  const loc = String(page.location || "").trim();
  const catalog = loc
    ? resolveIvyPageFromLocation(loc)
    : resolveIvyPageFromLocation(page.pageKey ? `/${page.pageKey}` : "/dashboard");
  const key = catalog.key !== "unknown" ? catalog.key : resolvePageKey(page);
  const purpose = catalog.purpose || pagePurpose(page);
  const label = page.pageLabel?.trim() || catalog.label || key;
  const explain = isExplainPageIntent(input.message);
  const lookingAt = `User is looking at: ${label}${loc ? ` (${loc})` : ""}. Page key: ${key}.`;

  if (key === "watch") {
    const { getPortfolioWatch } = await import("./watchService");
    const watch = await getPortfolioWatch(input.organizationId);
    const watchData = buildCompactWatchAskPayload(watch);
    const fallback = formatWatchPageMarkdown(watch);
    return {
      data: explain ? watchData : { page: watchData, portfolio: input.orgData },
      systemExtra: `${lookingAt}
Page purpose: ${purpose}
Answer using Portfolio Watch DATA for THIS organisation. Do not invent a different screen.`,
      fallbackMarkdown: fallback,
      preferDeterministicExplain: explain,
    };
  }

  const bundle = await loadPageBundle(key, input.organizationId, input.orgData);

  if (bundle) {
    const fallback = formatGenericPageMarkdown({
      pageLabel: label,
      purpose,
      snapshotAt: input.orgSnapshotAt,
      reason: `You are on ${label}.`,
      findings: bundle.findings,
      samples: bundle.samples,
    });
    return {
      data: explain ? bundle.data : { page: bundle.data, portfolio: input.orgData },
      systemExtra: `${lookingAt}
Page purpose: ${purpose}
Use page.* DATA for anything about this screen, listed rows, or "this/here". Use portfolio.* for wider questions; portfolio.summary holds the true totals. Never say this is the Operations Dashboard unless page key is dashboard. Never invent entities not in DATA.`,
      fallbackMarkdown: fallback,
      // Always prefer deterministic page answer for explain; for other Qs let the model use page DATA
      preferDeterministicExplain: explain,
    };
  }

  // Catalog knows the page but no loader — still explain the real screen
  if (explain) {
    return {
      data: {
        page: { label, purpose, key, location: loc || null },
        portfolio: input.orgData,
      },
      systemExtra: `${lookingAt}
Page purpose: ${purpose}
Explain THIS page first. Do not call it the Operations Dashboard unless key is dashboard.`,
      fallbackMarkdown: formatGenericPageMarkdown({
        pageLabel: label,
        purpose,
        snapshotAt: input.orgSnapshotAt,
        reason: `You are on ${label}.`,
        findings: [
          "- Page purpose is known for this organisation.",
          "- Use portfolio DATA only for related org counts if helpful.",
        ],
      }),
      preferDeterministicExplain: true,
    };
  }

  return {
    data: { page: { label, purpose, key }, portfolio: input.orgData },
    systemExtra: `${lookingAt}
Page purpose: ${purpose}
Stay relevant to this screen when the user says "this" / "here" / "this page".`,
    fallbackMarkdown: input.orgFallbackMarkdown,
    preferDeterministicExplain: false,
  };
}
