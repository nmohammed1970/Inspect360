/**
 * Single source of truth for IVY page awareness across the whole Inspect360 app.
 * Client uses this for "Looking at" + chips; server uses it for Ask grounding.
 */

export type IvyPageDef = {
  /** Stable key used by Ask loaders / purposes */
  key: string;
  label: string;
  /** Cue / tools contextType (may equal key) */
  contextType: string;
  /** What this screen is for — shown in Ask answers */
  purpose: string;
  /** Optional Ask suggestion chips */
  chips?: string[];
};

type Rule = {
  /** Match pathname (no query) and optional query string */
  test: (path: string, query: string) => boolean;
  resolve: (path: string, query: string) => IvyPageDef & { contextId?: string | null; path: string };
};

const chips = {
  explain: ["Explain this page"],
  ops: ["What inspections are overdue?", "Show urgent maintenance", "List expiring compliance"],
};

/** Ordered rules — first match wins. Cover major + minor sections. */
const RULES: Rule[] = [
  // —— IVY ——
  {
    test: (p) => p.startsWith("/ivy/decisions"),
    resolve: (p) => ({
      key: "decisions",
      label: "Decision Centre",
      contextType: "decisions",
      purpose:
        "Decision Centre — proposals awaiting operator approve/reject before IVY may act on this organisation.",
      chips: [...chips.explain, "What decisions are waiting?", "Who still needs attention?"],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/ivy/watch"),
    resolve: (p) => ({
      key: "watch",
      label: "Portfolio Watch",
      contextType: "watch",
      purpose:
        "Portfolio Watch — expiries, unassigned work, repeated defects, blocked LiveFlow stages, and uneven workload for this organisation.",
      chips: [...chips.explain, "Who still needs an assignee?", "List expiring compliance"],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/ivy/reports"),
    resolve: (p) => ({
      key: "ivy_reports",
      label: "IVY Reports",
      contextType: "reports",
      purpose: "IVY Reports — usage and outcome reporting for the digital employee in this organisation.",
      chips: [...chips.explain, "Who still needs attention?"],
      path: p,
    }),
  },
  {
    test: (p, q) =>
      p.startsWith("/ivy/settings") ||
      p.startsWith("/ivy/manage") ||
      (p.startsWith("/settings") && /(?:^|&)tab=ivy(?:&|$)/.test(q)),
    resolve: (p) => ({
      key: "ivy_settings",
      label: "IVY Settings",
      contextType: "settings",
      purpose: "IVY Settings — enablement, autonomy level, and policy for this organisation’s digital employee.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p === "/ivy" || p.startsWith("/ivy/"),
    resolve: (p) => ({
      key: "workspace",
      label: "IVY Workspace",
      contextType: "workspace",
      purpose:
        "IVY Workspace — Ask, Instruct, Monitor, and Act for this organisation, including LiveFlow cases and jobs.",
      chips: [...chips.explain, "Who still needs attention?", "Refresh briefing"],
      path: p,
    }),
  },

  // —— Block management (minor sections first) ——
  {
    test: (p) => p.startsWith("/block-management/mobilisation"),
    resolve: (p) => ({
      key: "bm_mobilisation",
      label: "Block mobilisation",
      contextType: "blocks",
      purpose: "Block management mobilisation — onboarding/mobilisation plans for managed blocks.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/block-management/people"),
    resolve: (p) => ({
      key: "bm_people",
      label: "Block people",
      contextType: "blocks",
      purpose: "Block management people directory — stakeholders linked to managed blocks.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/block-management/ppm"),
    resolve: (p) => ({
      key: "bm_ppm",
      label: "PPM",
      contextType: "blocks",
      purpose: "Planned preventive maintenance (PPM) for block-managed buildings.",
      chips: [...chips.explain, "Show urgent maintenance"],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/block-management/maintenance"),
    resolve: (p) => ({
      key: "bm_maintenance",
      label: "Block maintenance board",
      contextType: "maintenance_list",
      purpose: "Block management maintenance board — reactive/planned work across managed blocks.",
      chips: [...chips.explain, "Show urgent maintenance", "Who still needs an assignee?"],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/block-management/projects"),
    resolve: (p) => ({
      key: "bm_projects",
      label: "Block projects",
      contextType: "blocks",
      purpose: "Block management projects — capital and operational projects on managed blocks.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/block-management/legal"),
    resolve: (p) => ({
      key: "bm_legal",
      label: "Block legal",
      contextType: "blocks",
      purpose: "Block management legal — leases and legal cases for managed blocks.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/block-management/risk"),
    resolve: (p) => ({
      key: "bm_risk",
      label: "Block risk",
      contextType: "blocks",
      purpose: "Block management risk register — risk records for managed blocks.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/block-management/compliance"),
    resolve: (p) => ({
      key: "bm_compliance",
      label: "Block compliance",
      contextType: "compliance",
      purpose: "Block management compliance obligations for managed buildings.",
      chips: [...chips.explain, "List expiring compliance", "Show expired documents"],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/block-management/documents"),
    resolve: (p) => ({
      key: "bm_documents",
      label: "Block documents",
      contextType: "blocks",
      purpose: "Block management document library for managed buildings.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/block-management/reports") || p.startsWith("/block-management/packs"),
    resolve: (p) => ({
      key: "bm_reports",
      label: "Block packs & reports",
      contextType: "blocks",
      purpose: "Block management packs and reports for stakeholders.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/block-management/finance"),
    resolve: (p) => ({
      key: "bm_finance",
      label: "Block finance",
      contextType: "finance",
      purpose: "Block management finance for managed buildings.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/block-management/inventory"),
    resolve: (p) => ({
      key: "bm_inventory",
      label: "External Inventory",
      contextType: "blocks",
      purpose: "External Inventory: stock levels, reorder warnings, material shortages on jobs, orders and stocktakes for block stores.",
      chips: [...chips.explain, "What stock is running low?"],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/block-management/assets"),
    resolve: (p) => ({
      key: "bm_assets",
      label: "Block assets",
      contextType: "assets",
      purpose: "Internal Inventory: installed assets and plant for managed buildings.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/block-management/overview") || p === "/block-management",
    resolve: (p) => ({
      key: "bm_hub",
      label: "Block management",
      contextType: "blocks",
      purpose:
        "Block management hub — overview of managed blocks, mobilisation, people, PPM, risk, legal, and compliance.",
      chips: [...chips.explain, "Which blocks have overdue inspections?"],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/block-management"),
    resolve: (p) => ({
      key: "bm_hub",
      label: "Block management",
      contextType: "blocks",
      purpose: "Block management — managed building operations for this organisation.",
      chips: [...chips.explain],
      path: p,
    }),
  },

  // —— Blocks ——
  {
    test: (p) => p === "/blocks/new" || /\/blocks\/[^/]+\/edit$/.test(p),
    resolve: (p) => ({
      key: "block_form",
      label: "Block form",
      contextType: "blocks",
      contextId: p === "/blocks/new" ? null : p.split("/")[2] || null,
      purpose: "Create or edit a block/building record for this organisation.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => /\/blocks\/[^/]+\/tenants/.test(p),
    resolve: (p) => ({
      key: "block_tenants",
      label: "Block tenants",
      contextType: "blocks",
      contextId: p.split("/")[2] || null,
      purpose: "Tenants linked to a specific block in this organisation.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => /^\/blocks\/[^/]+$/.test(p),
    resolve: (p) => ({
      key: "block",
      label: "Block detail",
      contextType: "block",
      contextId: p.split("/")[2] || null,
      purpose:
        "Block detail — one building/complex: units/properties, inspections, compliance, and maintenance linked to this block.",
      chips: [...chips.explain, "What is overdue here?", "How many units are vacant?"],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/blocks"),
    resolve: (p) => ({
      key: "blocks",
      label: "Blocks & Buildings",
      contextType: "blocks",
      purpose:
        "Blocks & Buildings — manage property complexes. Each card shows name, address, property/unit occupancy (unit = property in Inspect360), inspections due, and overdue inspections for this organisation.",
      chips: [
        ...chips.explain,
        "Which blocks have overdue inspections?",
        "How many properties (units) are vacant?",
      ],
      path: p,
    }),
  },

  // —— Properties / tenants ——
  {
    test: (p) => p === "/properties/new" || /\/properties\/[^/]+\/edit$/.test(p),
    resolve: (p) => ({
      key: "property_form",
      label: "Property form",
      contextType: "properties",
      contextId: p === "/properties/new" ? null : p.split("/")[2] || null,
      purpose: "Create or edit a property/unit in this organisation.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => /\/properties\/[^/]+\/tenants/.test(p),
    resolve: (p) => ({
      key: "property_tenants",
      label: "Property tenants",
      contextType: "property",
      contextId: p.split("/")[2] || null,
      purpose: "Tenants for a specific property in this organisation.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => /^\/properties\/[^/]+$/.test(p),
    resolve: (p) => ({
      key: "property",
      label: "Property",
      contextType: "property",
      contextId: p.split("/")[2] || null,
      purpose: "Property detail — pulse, inspections, compliance, and maintenance for one property.",
      chips: [...chips.explain, "What is overdue here?", "Refresh property pulse"],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/properties"),
    resolve: (p) => ({
      key: "properties",
      label: "Properties",
      contextType: "properties",
      purpose:
        "Properties list — managed properties (same as units in Inspect360) in this organisation’s portfolio.",
      chips: [...chips.explain, "How many properties (units) do we have?", "What is overdue?"],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/tenants"),
    resolve: (p) => ({
      key: "tenants",
      label: "Tenants",
      contextType: "tenants",
      contextId: p.split("/")[2] || null,
      purpose: "Tenant records and tenancies for this organisation.",
      chips: [...chips.explain],
      path: p,
    }),
  },

  // —— Inspections ——
  {
    test: (p) => /\/inspections\/[^/]+\/(capture|review|report|edit)/.test(p),
    resolve: (p) => ({
      key: "inspection_workflow",
      label: "Inspection workflow",
      contextType: "inspection",
      contextId: p.split("/")[2] || null,
      purpose: "Inspection capture, review, or report workflow for one inspection in this organisation.",
      chips: [...chips.explain, "Is this overdue?"],
      path: p,
    }),
  },
  {
    test: (p) => p === "/inspections/new",
    resolve: (p) => ({
      key: "inspection_form",
      label: "New inspection",
      contextType: "inspections",
      purpose: "Create a new inspection for a property in this organisation.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => /^\/inspections\/[^/]+$/.test(p),
    resolve: (p) => ({
      key: "inspection",
      label: "Inspection",
      contextType: "inspection",
      contextId: p.split("/")[2] || null,
      purpose: "Inspection detail — status, schedule, and findings for one inspection.",
      chips: [...chips.explain, "Is this overdue?", "List overdue inspections"],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/inspections"),
    resolve: (p) => ({
      key: "inspections",
      label: "Inspections",
      contextType: "inspections",
      purpose:
        "Inspections list — scheduled, in-progress, completed, and overdue property inspections for this organisation.",
      chips: [...chips.explain, "What inspections are overdue?", "How many are in progress?"],
      path: p,
    }),
  },

  // —— Comparisons / compliance / HMO / assets ——
  {
    test: (p) => p.startsWith("/comparisons"),
    resolve: (p) => ({
      key: "comparisons",
      label: "Comparisons",
      contextType: "comparisons",
      contextId: p.split("/")[2] || null,
      purpose: "Inspection comparison reports for this organisation.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/compliance"),
    resolve: (p) => ({
      key: "compliance",
      label: "Compliance",
      contextType: "compliance",
      purpose: "Compliance documents — certificates, expiries, and renewals for this portfolio.",
      chips: [...chips.explain, "List expiring compliance", "Show expired documents"],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/hmo"),
    resolve: (p) => ({
      key: "hmo",
      label: "HMO Portfolio",
      contextType: "hmo",
      purpose: "HMO Portfolio — licensing, standards, and HMO-related compliance for this organisation.",
      chips: [...chips.explain, "List expiring compliance", "What needs attention?"],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/asset-inventory"),
    resolve: (p) => ({
      key: "assets",
      label: "Internal Inventory",
      contextType: "assets",
      purpose: "Internal Inventory — tracked assets across this organisation’s portfolio.",
      chips: [...chips.explain],
      path: p,
    }),
  },

  // —— Maintenance / work orders / finance ——
  {
    test: (p) => p.startsWith("/maintenance/finance"),
    resolve: (p) => ({
      key: "maintenance_finance",
      label: "Quotes & invoicing",
      contextType: "finance",
      purpose: "Maintenance quotes and invoicing for this organisation’s work.",
      chips: [...chips.explain, "Show urgent maintenance"],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/maintenance/feedback") || p.startsWith("/maintenance-feedback"),
    resolve: (p) => ({
      key: "maintenance_feedback",
      label: "Maintenance feedback",
      contextType: "maintenance_list",
      purpose: "Maintenance job feedback from tenants/contractors for this organisation.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p, q) => p.startsWith("/maintenance") && /tab=work-orders/.test(q),
    resolve: (p) => ({
      key: "work_orders",
      label: "Work orders",
      contextType: "work_orders",
      purpose: "Work orders tab — open and in-progress work orders for this organisation.",
      chips: [...chips.explain, "How many open work orders?", "Show urgent maintenance"],
      path: p,
    }),
  },
  {
    test: (p) => /^\/maintenance\/work-orders\/[^/]+/.test(p),
    resolve: (p) => ({
      key: "work_order",
      label: "Work order",
      contextType: "work_orders",
      contextId: p.split("/")[3] || null,
      purpose: "Work order detail — progress, quotes, and certificates for one work order.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) =>
      /^\/maintenance\/[^/]+/.test(p) &&
      !p.startsWith("/maintenance/finance") &&
      !p.startsWith("/maintenance/feedback") &&
      !p.startsWith("/maintenance/new") &&
      !p.startsWith("/maintenance/work-orders"),
    resolve: (p) => ({
      key: "maintenance",
      label: "Maintenance request",
      contextType: "maintenance",
      contextId: p.split("/")[2] || null,
      purpose: "Maintenance request detail — one job’s status, assignee, and related work orders.",
      chips: [...chips.explain, "What is urgent maintenance?", "Who still needs an assignee?"],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/maintenance"),
    resolve: (p) => ({
      key: "maintenance_list",
      label: "Maintenance",
      contextType: "maintenance_list",
      purpose:
        "Maintenance list — open requests, urgency, assignees, and related work for this organisation.",
      chips: [...chips.explain, "Show urgent maintenance", "Who still needs an assignee?"],
      path: p,
    }),
  },
  {
    test: (p) => /^\/work-orders?\/[^/]+/.test(p),
    resolve: (p) => ({
      key: "work_order",
      label: "Work order",
      contextType: "work_order",
      contextId: p.split("/")[2] || null,
      purpose: "Work order detail — progress, quotes, and certificates for one work order.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/work-order"),
    resolve: (p) => ({
      key: "work_orders",
      label: "Work orders",
      contextType: "work_orders",
      purpose: "Work orders list for this organisation.",
      chips: [...chips.explain, "How many open work orders?"],
      path: p,
    }),
  },
  // Sidebar "Work Orders" currently routes to /analytics
  {
    test: (p) => p === "/analytics" || p.startsWith("/analytics/"),
    resolve: (p) => ({
      key: "analytics",
      label: "Work orders / analytics",
      contextType: "analytics",
      purpose:
        "Operations analytics / work-order analytics for this organisation (open work, throughput, and related KPIs).",
      chips: [...chips.explain, "How many open work orders?", "Show urgent maintenance"],
      path: p,
    }),
  },

  // —— Communications ——
  {
    test: (p) => p.startsWith("/communications/analytics"),
    resolve: (p) => ({
      key: "comms_analytics",
      label: "Communications analytics",
      contextType: "communications",
      purpose: "Communications analytics — volume, assignment, and case performance for this organisation.",
      chips: [...chips.explain, "Summarise open cases"],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/communications/settings"),
    resolve: (p) => ({
      key: "comms_settings",
      label: "Communications settings",
      contextType: "communications",
      purpose: "Communications settings — channels and inbox configuration for this organisation.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/communications"),
    resolve: (p) => {
      const parts = p.split("/").filter(Boolean);
      const id =
        parts[1] === "cases" && parts[2] && parts[2] !== "new"
          ? parts[2]
          : parts[1] && !["inbox", "analytics", "settings", "cases"].includes(parts[1])
            ? parts[1]
            : null;
      return {
        key: id ? "comms_case" : "communications",
        label: id ? "Communications case" : "Communications inbox",
        contextType: "communications",
        contextId: id,
        purpose: id
          ? "Communications case detail — one message/case thread for this organisation."
          : "Communications inbox — open message cases and tenant communications for this organisation.",
        chips: [...chips.explain, "Summarise open cases", "Any safety keywords?"],
        path: p,
      };
    },
  },
  {
    test: (p) => p.startsWith("/messages"),
    resolve: (p) => ({
      key: "messages",
      label: "Messages",
      contextType: "communications",
      purpose: "Internal/team messaging for this organisation.",
      chips: [...chips.explain],
      path: p,
    }),
  },

  // —— Finance / rent ——
  {
    test: (p) => p.startsWith("/rent"),
    resolve: (p) => ({
      key: "rent",
      label: "Rent management",
      contextType: "rent",
      purpose: "Rent management — schedules, arrears, and tenancy rent for this organisation.",
      chips: [...chips.explain],
      path: p,
    }),
  },

  // —— Management ——
  {
    test: (p) => p.startsWith("/inspection-templates"),
    resolve: (p) => ({
      key: "inspection_templates",
      label: "Inspection templates",
      contextType: "inspections",
      purpose: "Inspection templates used when creating inspections.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/completion-checklists"),
    resolve: (p) => ({
      key: "completion_checklists",
      label: "Completion checklists",
      contextType: "inspections",
      purpose: "Completion checklists attached to inspections and work orders.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/team"),
    resolve: (p) => ({
      key: "team",
      label: "Team",
      contextType: "team",
      purpose: "Staff team members, certificates, and account status.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/contacts"),
    resolve: (p) => ({
      key: "contacts",
      label: "Contacts",
      contextType: "contacts",
      purpose: "Contacts — people and organisations linked to this portfolio.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/reports"),
    resolve: (p) => ({
      key: "reports",
      label: "Reports",
      contextType: "reports",
      purpose: "Operational reports for inspections, compliance, and portfolio performance in this organisation.",
      chips: [...chips.explain, ...chips.ops],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/community-moderation") || p.startsWith("/community"),
    resolve: (p) => ({
      key: "community",
      label: "Community moderation",
      contextType: "community",
      purpose: "Community moderation — tenant community posts and moderation for this organisation.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/feedback") || p.startsWith("/my-feedback"),
    resolve: (p) => ({
      key: "feedback",
      label: "Feedback",
      contextType: "feedback",
      purpose: "Product and ops feedback for Inspect360.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/billing") || p.startsWith("/credits") || p.startsWith("/pricing"),
    resolve: (p) => ({
      key: "billing",
      label: "Billing",
      contextType: "settings_app",
      purpose: "Billing, credits, and plan management for this organisation.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/settings/partner-programme"),
    resolve: (p) => ({
      key: "partner",
      label: "Partner programme",
      contextType: "settings_app",
      purpose: "Partner programme portal for this organisation.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/settings"),
    resolve: (p) => ({
      key: "settings_app",
      label: "Settings",
      contextType: "settings_app",
      purpose: "Organisation settings — users, preferences, and configuration.",
      chips: [...chips.explain],
      path: p,
    }),
  },
  {
    test: (p) => p.startsWith("/profile"),
    resolve: (p) => ({
      key: "profile",
      label: "Profile",
      contextType: "settings_app",
      purpose: "User profile settings for the signed-in operator.",
      chips: [...chips.explain],
      path: p,
    }),
  },

  // —— Dashboard ——
  {
    test: (p) => p === "/" || p.startsWith("/dashboard"),
    resolve: (p) => ({
      key: "dashboard",
      label: "Dashboard",
      contextType: "dashboard",
      purpose:
        "Operations Dashboard — portfolio KPIs, alert queues, morning briefing, and action-required items for this organisation.",
      chips: [...chips.explain, ...chips.ops],
      path: p,
    }),
  },
];

export type ResolvedIvyPage = IvyPageDef & {
  contextId?: string | null;
  path: string;
  query: string;
};

function titleFromPath(path: string): string {
  const seg = path.split("/").filter(Boolean)[0] || "app";
  return seg
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/** Resolve any app location (path + optional query) to a page definition. */
export function resolveIvyPageFromLocation(location: string): ResolvedIvyPage {
  const raw = location || "/";
  const qIndex = raw.indexOf("?");
  const path = (qIndex >= 0 ? raw.slice(0, qIndex) : raw).split("#")[0] || "/";
  const query = qIndex >= 0 ? raw.slice(qIndex + 1) : "";

  for (const rule of RULES) {
    if (rule.test(path, query)) {
      const resolved = rule.resolve(path, query);
      return { ...resolved, query };
    }
  }

  return {
    key: "unknown",
    label: titleFromPath(path),
    contextType: "unknown",
    purpose: `${titleFromPath(path)} — an Inspect360 screen for this organisation. Answer only from DATA for this instance.`,
    chips: [...chips.explain, ...chips.ops],
    path,
    query,
    contextId: null,
  };
}

export function getIvyPagePurpose(key: string): string | null {
  // Find first rule purpose by scanning known keys via a dummy resolve map
  const known = resolveIvyPageFromLocation(keyToSamplePath(key));
  if (known.key === key) return known.purpose;
  return null;
}

function keyToSamplePath(key: string): string {
  const map: Record<string, string> = {
    dashboard: "/dashboard",
    watch: "/ivy/watch",
    workspace: "/ivy",
    decisions: "/ivy/decisions",
    blocks: "/blocks",
    block: "/blocks/x",
    properties: "/properties",
    property: "/properties/x",
    inspections: "/inspections",
    inspection: "/inspections/x",
    compliance: "/compliance",
    maintenance_list: "/maintenance",
    maintenance: "/maintenance/x",
    work_orders: "/maintenance?tab=work-orders",
    communications: "/communications",
    hmo: "/hmo",
    assets: "/asset-inventory",
    rent: "/rent",
    analytics: "/analytics",
  };
  return map[key] || `/${key}`;
}
