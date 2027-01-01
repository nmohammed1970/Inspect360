/** Client wrapper around the shared Inspect360 page catalog for IVY. */

import {
  resolveIvyPageFromLocation,
  type ResolvedIvyPage,
} from "@shared/ivyPageCatalog";

export type IvyPageContext = {
  label: string;
  contextType: string;
  contextId?: string | null;
  /** Full path (no query) — sent with Ask */
  path?: string;
  /** Stable page key for server grounding */
  pageKey?: string;
  /** Query string without leading ? */
  query?: string;
  /** Short Charlie-style “Looking at” subtitle */
  blurb?: string;
};

const PAGE_BLURBS: Record<string, string> = {
  dashboard: "Portfolio overview, alerts, and what needs attention today.",
  watch: "Portfolio watch signals and monitor alerts.",
  workspace: "IVY workspace — briefing, decisions, and live work.",
  decisions: "Approvals and decisions waiting on a human.",
  inspections: "Schedule, complete, and chase property inspections.",
  compliance: "Documents, renewals, and compliance status.",
  maintenance: "Maintenance requests, quotes, and work orders.",
  maintenance_list: "Open requests and unassigned maintenance.",
  work_orders: "Work orders in progress and awaiting action.",
  communications: "Tenant and inbox conversations.",
  rent: "Rent periods, arrears, and finance follow-ups.",
  properties: "Properties, units, and occupancy.",
  blocks: "Blocks and shared facilities.",
  hmo: "HMO licences and related obligations.",
  settings: "IVY policy, channels, and employee settings.",
};

export function resolveIvyPageContext(location: string): IvyPageContext {
  const page: ResolvedIvyPage = resolveIvyPageFromLocation(location || "/");
  return {
    label: page.label,
    contextType: page.contextType,
    contextId: page.contextId ?? null,
    path: page.path,
    pageKey: page.key,
    query: page.query || undefined,
    blurb:
      PAGE_BLURBS[page.key] ||
      PAGE_BLURBS[page.contextType] ||
      "Ask IVY about what you’re looking at.",
  };
}

/** Link to IVY's activity for the page the user is on: one record's steps, else that area, else everything. */
export function ivyActivityHrefForPage(page: IvyPageContext): string {
  const recordTypes = ["maintenance", "work_order", "inspection", "property", "communications"];
  if (page.contextId && recordTypes.includes(page.contextType)) {
    return `/ivy/activity?record=${page.contextType}:${encodeURIComponent(page.contextId)}`;
  }
  const area = ivyActivityAreaForPage(page);
  return area ? `/ivy/activity?area=${area}` : "/ivy/activity";
}

/** Which filter of the IVY Activity page matches the page the user is on ("" = show everything). */
export function ivyActivityAreaForPage(page: IvyPageContext): string {
  const where = `${page.pageKey || ""} ${page.contextType || ""} ${page.path || ""}`.toLowerCase();
  if (/inventory|asset|stock/.test(where)) return "stock";
  if (/compliance|hmo/.test(where)) return "compliance";
  if (/maintenance|work[_-]?order/.test(where)) return "repairs";
  if (/inspection|comparison/.test(where)) return "inspections";
  if (/rent|finance|arrears/.test(where)) return "rent";
  if (/communication|inbox/.test(where)) return "messages";
  if (/decision/.test(where)) return "decisions";
  if (/watch/.test(where)) return "alerts";
  return "";
}

/** Default Ask suggestion chips for a page context / key. */
export function defaultAskChips(contextTypeOrKey: string): string[] {
  // Prefer matching by resolving a synthetic path from known types
  const samples: Record<string, string> = {
    dashboard: "/dashboard",
    watch: "/ivy?view=watch",
    workspace: "/ivy",
    decisions: "/ivy/decisions",
    blocks: "/blocks",
    block: "/blocks/sample",
    properties: "/properties",
    property: "/properties/sample",
    inspections: "/inspections",
    inspection: "/inspections/sample",
    compliance: "/compliance",
    maintenance: "/maintenance/sample",
    maintenance_list: "/maintenance",
    work_orders: "/maintenance?tab=work-orders",
    work_order: "/work-orders/sample",
    communications: "/communications",
    hmo: "/hmo",
    assets: "/asset-inventory",
    rent: "/rent",
    analytics: "/analytics",
    comparisons: "/comparisons",
    reports: "/reports",
    finance: "/maintenance/finance",
    settings: "/settings?tab=ivy",
    settings_app: "/settings",
    feedback: "/feedback",
    contacts: "/contacts",
    community: "/community-moderation",
  };

  const loc = samples[contextTypeOrKey] || `/${contextTypeOrKey}`;
  const page = resolveIvyPageFromLocation(loc);
  if (page.chips?.length) return page.chips;

  return [
    "Explain this page",
    "What inspections are overdue?",
    "Show urgent maintenance",
    "List expiring compliance",
  ];
}

/** Opens the IVY panel with this text in the box, ready to send. */
export const ASK_IVY_EVENT = "ivy:ask";
export function askIvy(text: string) {
  window.dispatchEvent(new CustomEvent(ASK_IVY_EVENT, { detail: text }));
}
