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
  };
}

/** Default Ask suggestion chips for a page context / key. */
export function defaultAskChips(contextTypeOrKey: string): string[] {
  // Prefer matching by resolving a synthetic path from known types
  const samples: Record<string, string> = {
    dashboard: "/dashboard",
    watch: "/ivy/watch",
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
    settings: "/ivy/settings",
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
