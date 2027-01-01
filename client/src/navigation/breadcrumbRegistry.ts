import type { MatchedRoute, ResourceMeta, ShellKind, BreadcrumbItem } from "./types";
import { ADMIN_NAV } from "@/components/admin-nav";

/**
 * Paths that never show breadcrumbs (auth, public tokens, onboarding, 404).
 * Documented exclusions for the app-wide breadcrumb system.
 */
export const BREADCRUMB_EXCLUSIONS: string[] = [
  "/auth",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/tenant/login",
  "/admin/login",
  "/admin/forgot-password",
  "/admin/reset-password",
  "/pricing",
  "/public/quotes",
  "/public/invoices",
  "/public/work-orders",
  "/maintenance-feedback",
];

export function isBreadcrumbExcluded(pathname: string): boolean {
  const path = pathname.split("?")[0] || "/";
  if (path === "/") return false;
  return BREADCRUMB_EXCLUSIONS.some(
    (ex) => path === ex || path.startsWith(ex + "/"),
  );
}

/** Static segment → display label */
export const SEGMENT_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  blocks: "Blocks",
  properties: "Properties",
  inspections: "Inspections",
  comparisons: "Comparisons",
  compliance: "Compliance",
  hmo: "HMO Portfolio",
  rules: "Rules",
  maintenance: "Maintenance",
  finance: "Quotes & Invoicing",
  feedback: "Feedback",
  analytics: "Work orders",
  reports: "Reports",
  "asset-inventory": "Internal Inventory",
  "community-moderation": "Community",
  billing: "Billing",
  contacts: "Contacts",
  settings: "Settings",
  team: "Team",
  profile: "Profile",
  credits: "Credits",
  capture: "Capture",
  review: "Review",
  report: "Report",
  tenants: "Tenants",
  "work-orders": "Work orders",
  quotes: "Quotes",
  invoices: "Invoices",
  new: "New",
  edit: "Edit",
  broadcast: "Broadcast",
  "price-book": "Price book",
  "completion-checklists": "Completion checklists",
  marketplace: "Marketplace",
  pricing: "Pricing",
  "my-feedback": "My feedback",
  "inspection-templates": "Inspection templates",
  "property-history": "Property history",
  portfolio: "Portfolio",
  inventory: "Inventory",
  admin: "Admin",
  "knowledge-base": "Knowledge Base",
  extensive: "Extensive",
  modules: "Modules",
  templates: "Inspection Templates",
  "unit-pricing": "Unit Pricing",
  "billing-pricing": "Billing Catalog",
  "billing-operations": "Billing Operations",
  enterprise: "Enterprise",
  "credit-requests": "Credit Requests",
  quotations: "Quotations",
  "feature-requests": "Feature Requests",
  tenant: "Home",
  home: "Home",
  requests: "Requests",
  "log-request": "Log request",
  communications: "Communications",
  rent: "Rent Management",
  cases: "Cases",
  "comparison-reports": "Comparison reports",
  community: "Community",
  "inspection-review": "Inspection review",
  "check-in-review": "Check-in review",
  "block-management": "Block Management",
  overview: "Portfolio overview",
  mobilisation: "Mobilisation",
  people: "People & stakeholders",
  ppm: "PPM plans",
  projects: "Major works & S20",
  legal: "Lease & legal",
  risk: "Insurance & risk",
  documents: "Documents / golden thread",
  packs: "Client reporting",
  // BM /reports and /finance labels live in buildStaffHierarchy bmLabels —
  // do not redeclare reports/finance here (clash with Reports + Quotes & Invoicing).
};

export function segmentLabel(segment: string): string {
  if (SEGMENT_LABELS[segment]) return SEGMENT_LABELS[segment];
  if (isResourceId(segment)) return "Details";
  return segment
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export function isResourceId(segment: string): boolean {
  return /^[0-9a-f-]{8,}$/i.test(segment);
}

/** Top-level resources that have a real detail page at `/:resource/:id`. */
const RESOURCES_WITH_DETAIL_PAGE = new Set([
  "properties",
  "blocks",
  "inspections",
  "maintenance",
  "comparisons",
  "feedback",
  "tenants",
]);

/**
 * Route patterns ordered most-specific first.
 * `:param` captures a path segment.
 */
const ROUTE_PATTERNS: Array<{ pattern: string; shell: ShellKind }> = [
  // Admin
  { pattern: "/admin/feedback/feature-requests", shell: "admin" },
  { pattern: "/admin/feedback/team", shell: "admin" },
  { pattern: "/admin/feedback/:feedbackId", shell: "admin" },
  { pattern: "/admin/feedback", shell: "admin" },
  { pattern: "/admin/dashboard", shell: "admin" },
  { pattern: "/admin/team", shell: "admin" },
  { pattern: "/admin/knowledge-base", shell: "admin" },
  { pattern: "/admin/extensive", shell: "admin" },
  { pattern: "/admin/modules", shell: "admin" },
  { pattern: "/admin/templates", shell: "admin" },
  { pattern: "/admin/unit-pricing", shell: "admin" },
  { pattern: "/admin/billing-pricing", shell: "admin" },
  { pattern: "/admin/billing-operations", shell: "admin" },
  { pattern: "/admin/enterprise", shell: "admin" },
  { pattern: "/admin/partner-programme", shell: "admin" },
  { pattern: "/admin/credit-requests", shell: "admin" },
  { pattern: "/admin/quotations", shell: "admin" },

  // Tenant
  { pattern: "/tenant/comparison-reports/:comparisonId", shell: "tenant" },
  { pattern: "/tenant/comparison-reports", shell: "tenant" },
  { pattern: "/tenant/inspections/:inspectionId/capture", shell: "tenant" },
  { pattern: "/tenant/inspections", shell: "tenant" },
  { pattern: "/tenant/inspection-review/:inspectionId", shell: "tenant" },
  { pattern: "/tenant/check-in-review/:inspectionId", shell: "tenant" },
  { pattern: "/tenant/log-request", shell: "tenant" },
  { pattern: "/tenant/requests/new", shell: "tenant" },
  { pattern: "/tenant/requests/:caseId", shell: "tenant" },
  { pattern: "/tenant/requests", shell: "tenant" },
  { pattern: "/tenant/community", shell: "tenant" },
  { pattern: "/tenant/profile", shell: "tenant" },
  { pattern: "/tenant/rent", shell: "tenant" },
  { pattern: "/tenant/home", shell: "tenant" },

  // Staff nested
  { pattern: "/work-orders/:workOrderId/quotes/new", shell: "staff" },
  { pattern: "/work-orders/:workOrderId/quotes/:quoteId", shell: "staff" },
  { pattern: "/work-orders/:workOrderId/invoices/new", shell: "staff" },
  { pattern: "/work-orders/:workOrderId/invoices/:invoiceId", shell: "staff" },
  { pattern: "/maintenance/work-orders/:workOrderId", shell: "staff" },
  { pattern: "/maintenance/feedback", shell: "staff" },
  { pattern: "/maintenance/finance", shell: "staff" },
  { pattern: "/maintenance/new", shell: "staff" },
  { pattern: "/maintenance/:id/edit", shell: "staff" },
  { pattern: "/maintenance/:maintenanceRequestId", shell: "staff" },
  { pattern: "/maintenance", shell: "staff" },
  { pattern: "/inspections/new", shell: "staff" },
  { pattern: "/inspections/:inspectionId/edit", shell: "staff" },
  { pattern: "/inspections/:inspectionId/capture", shell: "staff" },
  { pattern: "/inspections/:inspectionId/review", shell: "staff" },
  { pattern: "/inspections/:inspectionId/report", shell: "staff" },
  { pattern: "/inspections/:inspectionId", shell: "staff" },
  { pattern: "/inspections", shell: "staff" },
  { pattern: "/properties/new", shell: "staff" },
  { pattern: "/properties/:id/edit", shell: "staff" },
  { pattern: "/properties/:propertyId/tenants/new", shell: "staff" },
  { pattern: "/properties/:propertyId/tenants", shell: "staff" },
  { pattern: "/properties/:propertyId", shell: "staff" },
  { pattern: "/properties", shell: "staff" },
  { pattern: "/blocks/new", shell: "staff" },
  { pattern: "/blocks/:id/edit", shell: "staff" },
  { pattern: "/blocks/:blockId/tenants", shell: "staff" },
  { pattern: "/blocks/:blockId", shell: "staff" },
  { pattern: "/blocks", shell: "staff" },
  { pattern: "/tenants/:tenantId/edit", shell: "staff" },
  { pattern: "/tenants/:tenantId", shell: "staff" },
  { pattern: "/comparisons/new", shell: "staff" },
  { pattern: "/comparisons/:comparisonId", shell: "staff" },
  { pattern: "/comparisons", shell: "staff" },
  { pattern: "/feedback/:feedbackId", shell: "staff" },
  { pattern: "/feedback", shell: "staff" },
  { pattern: "/reports/inspections", shell: "staff" },
  { pattern: "/reports/blocks", shell: "staff" },
  { pattern: "/reports/properties", shell: "staff" },
  { pattern: "/reports/tenants", shell: "staff" },
  { pattern: "/reports/inventory", shell: "staff" },
  { pattern: "/reports/compliance", shell: "staff" },
  { pattern: "/reports/portfolio", shell: "staff" },
  { pattern: "/reports/property-history", shell: "staff" },
  { pattern: "/reports", shell: "staff" },
  { pattern: "/hmo/rules", shell: "staff" },
  { pattern: "/hmo", shell: "staff" },
  { pattern: "/block-management/mobilisation/:planId", shell: "staff" },
  { pattern: "/block-management/mobilisation", shell: "staff" },
  { pattern: "/block-management/overview", shell: "staff" },
  { pattern: "/block-management/people/:stakeholderId", shell: "staff" },
  { pattern: "/block-management/projects/:projectId", shell: "staff" },
  { pattern: "/block-management/legal/leases/:leaseId", shell: "staff" },
  { pattern: "/block-management/legal/:caseId", shell: "staff" },
  { pattern: "/block-management/risk/:recordId", shell: "staff" },
  { pattern: "/block-management/people", shell: "staff" },
  { pattern: "/block-management/ppm", shell: "staff" },
  { pattern: "/block-management/maintenance", shell: "staff" },
  { pattern: "/block-management/projects", shell: "staff" },
  { pattern: "/block-management/legal", shell: "staff" },
  { pattern: "/block-management/risk", shell: "staff" },
  { pattern: "/block-management/compliance/:obligationId", shell: "staff" },
  { pattern: "/block-management/compliance", shell: "staff" },
  { pattern: "/block-management/documents/:documentId", shell: "staff" },
  { pattern: "/block-management/documents", shell: "staff" },
  { pattern: "/block-management/reports/:reportId", shell: "staff" },
  { pattern: "/block-management/reports", shell: "staff" },
  { pattern: "/block-management/packs", shell: "staff" },
  { pattern: "/block-management/finance", shell: "staff" },
  { pattern: "/block-management/inventory/items/:itemId", shell: "staff" },
  { pattern: "/block-management/inventory/locations/:locationId", shell: "staff" },
  { pattern: "/block-management/inventory/locations", shell: "staff" },
  { pattern: "/block-management/inventory/movements", shell: "staff" },
  { pattern: "/block-management/inventory/replenishment", shell: "staff" },
  { pattern: "/block-management/inventory/stocktakes", shell: "staff" },
  { pattern: "/block-management/inventory/reports", shell: "staff" },
  { pattern: "/block-management/inventory/settings", shell: "staff" },
  { pattern: "/block-management/inventory/scan", shell: "staff" },
  { pattern: "/block-management/inventory", shell: "staff" },
  { pattern: "/block-management/blocks/:id", shell: "staff" },
  { pattern: "/block-management", shell: "staff" },
  { pattern: "/communications/cases/new", shell: "staff" },
  { pattern: "/communications/cases/:caseId", shell: "staff" },
  { pattern: "/communications/analytics", shell: "staff" },
  { pattern: "/communications/settings", shell: "staff" },
  { pattern: "/communications", shell: "staff" },
  { pattern: "/rent", shell: "staff" },
  { pattern: "/compliance", shell: "staff" },
  { pattern: "/analytics", shell: "staff" },
  { pattern: "/asset-inventory/new", shell: "staff" },
  { pattern: "/asset-inventory/:id/edit", shell: "staff" },
  { pattern: "/asset-inventory", shell: "staff" },
  { pattern: "/contacts/new", shell: "staff" },
  { pattern: "/contacts/:id/edit", shell: "staff" },
  { pattern: "/contacts", shell: "staff" },
  { pattern: "/team/new", shell: "staff" },
  { pattern: "/team/:id/edit", shell: "staff" },
  { pattern: "/team", shell: "staff" },
  { pattern: "/compliance/new", shell: "staff" },
  { pattern: "/compliance/:id/edit", shell: "staff" },
  { pattern: "/community-moderation/new", shell: "staff" },
  { pattern: "/settings/import", shell: "staff" },
  { pattern: "/settings", shell: "staff" },
  { pattern: "/billing", shell: "staff" },
  { pattern: "/credits", shell: "staff" },
  { pattern: "/profile", shell: "staff" },
  { pattern: "/community-moderation", shell: "staff" },
  { pattern: "/marketplace", shell: "staff" },
  { pattern: "/inspection-templates/new", shell: "staff" },
  { pattern: "/inspection-templates/:id/edit", shell: "staff" },
  { pattern: "/inspection-templates", shell: "staff" },
  { pattern: "/completion-checklists/new", shell: "staff" },
  { pattern: "/completion-checklists/:id/edit", shell: "staff" },
  { pattern: "/completion-checklists", shell: "staff" },
  { pattern: "/my-feedback", shell: "staff" },
  { pattern: "/dashboard", shell: "staff" },
];

function matchPattern(
  pattern: string,
  pathname: string,
): Record<string, string> | null {
  const patternParts = pattern.split("/").filter(Boolean);
  const pathParts = pathname.split("/").filter(Boolean);
  if (patternParts.length !== pathParts.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < patternParts.length; i++) {
    const pp = patternParts[i];
    const vp = pathParts[i];
    if (pp.startsWith(":")) {
      params[pp.slice(1)] = vp;
    } else if (pp !== vp) {
      return null;
    }
  }
  return params;
}

export function matchRoute(pathname: string): MatchedRoute | null {
  const path = pathname.split("?")[0] || "/";
  if (path === "/" || path === "") {
    return { pattern: "/dashboard", params: {}, shell: "staff" };
  }
  for (const { pattern, shell } of ROUTE_PATTERNS) {
    const params = matchPattern(pattern, path);
    if (params) {
      return { pattern, params, shell };
    }
  }
  return null;
}

/** Allowed parent list roots for trail validation */
export const ALLOWED_PARENT_PREFIXES = [
  "/dashboard",
  "/properties",
  "/blocks",
  "/inspections",
  "/maintenance",
  "/analytics",
  "/compliance",
  "/hmo",
  "/communications",
  "/comparisons",
  "/contacts",
  "/reports",
  "/feedback",
  "/asset-inventory",
  "/block-management",
  "/tenants",
  "/tenant",
  "/admin",
  "/work-orders",
];

export function isAllowedParentHref(href: string): boolean {
  const path = href.split("?")[0] || "";
  return ALLOWED_PARENT_PREFIXES.some(
    (p) => path === p || path.startsWith(p + "/"),
  );
}

export type BreadcrumbShell = "staff" | "tenant" | "admin";

/**
 * Hierarchy fallback when NavContext trail is missing.
 * Uses resource meta for human labels where available.
 * `shellOverride` resolves ambiguous roots (`/`, `/dashboard`) for tenants.
 */
export function defaultHierarchy(
  pathname: string,
  meta: ResourceMeta = {},
  shellOverride?: BreadcrumbShell,
): BreadcrumbItem[] {
  const path = pathname.split("?")[0] || "/";
  const matched = matchRoute(path);
  const shell = shellOverride ?? matched?.shell ?? "staff";
  const rootLabel = shell === "admin" ? "Admin" : shell === "tenant" ? "Home" : "Workspace";
  const rootHref =
    shell === "admin"
      ? "/admin/dashboard"
      : shell === "tenant"
        ? "/tenant/home"
        : "/dashboard";

  if (path === "/" || path === "/dashboard") {
    if (shell === "tenant") {
      return [{ label: "Home", current: true }];
    }
    return [
      { label: rootLabel, href: rootHref },
      { label: "Dashboard", current: true },
    ];
  }

  if (shell === "admin") {
    return buildAdminHierarchy(path, matched?.params ?? {}, meta);
  }
  if (shell === "tenant") {
    return buildTenantHierarchy(path, matched?.params ?? {}, meta);
  }
  return buildStaffHierarchy(path, matched?.params ?? {}, meta, rootLabel, rootHref);
}

function buildStaffHierarchy(
  path: string,
  params: Record<string, string>,
  meta: ResourceMeta,
  rootLabel: string,
  rootHref: string,
): BreadcrumbItem[] {
  const crumbs: BreadcrumbItem[] = [{ label: rootLabel, href: rootHref }];

  if (params.propertyId) {
    if (meta.blockId && meta.blockName) {
      crumbs.push({ label: "Blocks", href: "/blocks" });
      crumbs.push({
        label: meta.blockName,
        href: `/blocks/${meta.blockId}`,
      });
    } else {
      crumbs.push({ label: "Properties", href: "/properties" });
    }
    const propLabel = meta.propertyName || "Property";
    const isTenants = path.endsWith("/tenants");
    crumbs.push({
      label: propLabel,
      href: isTenants ? `/properties/${params.propertyId}` : undefined,
      current: !isTenants,
    });
    if (isTenants) {
      crumbs.push({ label: "Tenants", current: true });
    }
    return finalizeCurrent(crumbs);
  }

  if (params.blockId) {
    crumbs.push({ label: "Blocks", href: "/blocks" });
    const blockLabel = meta.blockName || "Block";
    const isTenants = path.endsWith("/tenants");
    crumbs.push({
      label: blockLabel,
      href: isTenants ? `/blocks/${params.blockId}` : undefined,
      current: !isTenants,
    });
    if (isTenants) crumbs.push({ label: "Tenants", current: true });
    return finalizeCurrent(crumbs);
  }

  if (params.inspectionId) {
    crumbs.push({ label: "Inspections", href: "/inspections" });
    const inspLabel = meta.inspectionLabel || "Inspection";
    const nested = path.match(/\/(capture|review|report|edit)$/);
    crumbs.push({
      label: inspLabel,
      href: nested && nested[1] !== "capture" ? `/inspections/${params.inspectionId}/capture` : undefined,
      current: !nested,
    });
    if (nested) {
      crumbs.push({ label: segmentLabel(nested[1]), current: true });
    }
    return finalizeCurrent(crumbs);
  }

  if (params.workOrderId) {
    crumbs.push({ label: "Maintenance", href: "/maintenance" });
    const woLabel = meta.workOrderLabel || "Work order";
    const quoteNew = path.endsWith("/quotes/new");
    const invoiceNew = path.endsWith("/invoices/new");
    const quoteId = params.quoteId;
    const invoiceId = params.invoiceId;
    const woHref = `/maintenance/work-orders/${params.workOrderId}`;
    crumbs.push({
      label: woLabel,
      href: quoteNew || invoiceNew || quoteId || invoiceId ? woHref : undefined,
      current: !(quoteNew || invoiceNew || quoteId || invoiceId),
    });
    if (quoteNew) crumbs.push({ label: "New quote", current: true });
    else if (invoiceNew) crumbs.push({ label: "New invoice", current: true });
    else if (quoteId) {
      crumbs.push({ label: meta.quoteLabel || "Quote", current: true });
    } else if (invoiceId) {
      crumbs.push({ label: meta.invoiceLabel || "Invoice", current: true });
    }
    return finalizeCurrent(crumbs);
  }

  if (params.maintenanceRequestId) {
    crumbs.push({ label: "Maintenance", href: "/maintenance" });
    crumbs.push({
      label: meta.maintenanceRequestLabel || "Request",
      current: true,
    });
    return finalizeCurrent(crumbs);
  }

  if (params.comparisonId) {
    crumbs.push({ label: "Comparisons", href: "/comparisons" });
    crumbs.push({
      label: meta.comparisonLabel || "Comparison",
      current: true,
    });
    return finalizeCurrent(crumbs);
  }

  if (params.tenantId) {
    crumbs.push({ label: "Properties", href: "/properties" });
    crumbs.push({ label: meta.tenantName || "Tenant", current: true });
    return finalizeCurrent(crumbs);
  }

  if (params.feedbackId) {
    crumbs.push({ label: "Feedback", href: "/feedback" });
    crumbs.push({ label: meta.feedbackLabel || "Case", current: true });
    return finalizeCurrent(crumbs);
  }

  // Template / checklist form pages — no intermediate detail route
  if (path === "/inspection-templates/new" || path.match(/^\/inspection-templates\/[^/]+\/edit$/)) {
    crumbs.push({ label: "Settings", href: "/settings" });
    crumbs.push({ label: "Inspection templates", href: "/settings?tab=templates" });
    crumbs.push({
      label: path.endsWith("/new") ? "New" : "Edit",
      current: true,
    });
    return finalizeCurrent(crumbs);
  }
  if (path === "/settings/import") {
    crumbs.push({ label: "Settings", href: "/settings" });
    crumbs.push({ label: "Import", current: true });
    return finalizeCurrent(crumbs);
  }
  if (path === "/completion-checklists/new" || path.match(/^\/completion-checklists\/[^/]+\/edit$/)) {
    crumbs.push({ label: "Settings", href: "/settings" });
    crumbs.push({
      label: "Completion checklists",
      href: "/settings?tab=completion-checklists",
    });
    crumbs.push({
      label: path.endsWith("/new") ? "New" : "Edit",
      current: true,
    });
    return finalizeCurrent(crumbs);
  }

  // Form-only resources (list + new/edit, no /:id detail page)
  const formOnlyEdit = path.match(
    /^\/(compliance|contacts|team|asset-inventory|community-moderation)\/(?:new|[^/]+\/edit)$/,
  );
  if (formOnlyEdit) {
    const resource = formOnlyEdit[1];
    crumbs.push({
      label: segmentLabel(resource),
      href: `/${resource}`,
    });
    crumbs.push({
      label: path.endsWith("/new") ? "New" : "Edit",
      current: true,
    });
    return finalizeCurrent(crumbs);
  }

  // Block Management — dedicated trail so /finance is not mislabeled as Quotes
  if (path === "/block-management" || path.startsWith("/block-management/")) {
    const bmLabels: Record<string, string> = {
      overview: "Portfolio overview",
      mobilisation: "Mobilisation",
      people: "People & stakeholders",
      ppm: "PPM plans",
      maintenance: "Maintenance jobs",
      projects: "Major works & S20",
      legal: "Lease & legal",
      risk: "Insurance & risk",
      documents: "Documents / golden thread",
      packs: "Client reporting",
      reports: "Client reporting",
      finance: "Service charge finance",
      compliance: "Compliance & Safety",
      assets: "Assets & plant",
      blocks: "Block",
      inventory: "External Inventory",
      locations: "Stores",
      movements: "Movements",
      replenishment: "Replenishment",
      stocktakes: "Stocktakes",
      settings: "Setup",
      scan: "Scan",
    };
    crumbs.push({
      label: "Block Management",
      href: path === "/block-management" ? undefined : "/block-management",
      current: path === "/block-management",
    });
    const rest = path.slice("/block-management".length).split("/").filter(Boolean);
    rest.forEach((seg, i) => {
      // Items are listed on the External Inventory page itself, so /items isn't a page.
      if (seg === "items" && rest[i - 1] === "inventory") return;
      const isLast = i === rest.length - 1;
      const href = "/block-management/" + rest.slice(0, i + 1).join("/");
      const prev = rest[i - 1];
      let label = bmLabels[seg] || segmentLabel(seg);
      if (isResourceId(seg) || seg.startsWith("na:") || seg.startsWith("missing:")) {
        if (prev === "compliance") label = "Obligation";
        else if (prev === "people") label = "Stakeholder";
        else if (prev === "mobilisation") label = "Plan";
        else if (prev === "assets") label = "Asset";
        else if (prev === "items") label = "Item";
        else if (prev === "locations") label = "Store";
        else if (prev === "documents") label = "Document";
        else if (prev === "reports" || prev === "packs") label = "Report";
        else label = "Details";
      }
      crumbs.push({
        label,
        href: isLast ? undefined : href,
        current: isLast,
      });
    });
    return finalizeCurrent(crumbs);
  }

  // Generic path walk for static staff routes
  const parts = path.split("/").filter(Boolean);
  parts.forEach((seg, i) => {
    const next = parts[i + 1];
    const prev = parts[i - 1];
    // Skip phantom "Details" crumb for /:resource/:id/edit when that resource
    // has no real detail page (avoids Back/breadcrumb 404s).
    if (
      isResourceId(seg) &&
      next === "edit" &&
      prev &&
      !RESOURCES_WITH_DETAIL_PAGE.has(prev)
    ) {
      return;
    }
    const href = "/" + parts.slice(0, i + 1).join("/");
    const isLast = i === parts.length - 1;
    const label =
      path === "/communications/analytics" && seg === "analytics"
        ? "Analytics"
        : segmentLabel(seg);
    crumbs.push({
      label,
      href: isLast ? undefined : href,
      current: isLast,
    });
  });
  return finalizeCurrent(crumbs);
}

function buildTenantHierarchy(
  path: string,
  params: Record<string, string>,
  meta: ResourceMeta,
): BreadcrumbItem[] {
  const crumbs: BreadcrumbItem[] = [{ label: "Home", href: "/tenant/home" }];

  if (params.comparisonId) {
    crumbs.push({
      label: "Comparison reports",
      href: "/tenant/comparison-reports",
    });
    crumbs.push({
      label: meta.comparisonLabel || "Report",
      current: true,
    });
    return finalizeCurrent(crumbs);
  }

  if (params.inspectionId) {
    if (path.includes("/capture")) {
      crumbs.push({ label: "Inspections", href: "/tenant/inspections" });
      crumbs.push({
        label: meta.inspectionLabel || "Inspection",
        href: `/tenant/inspections`,
      });
      crumbs.push({ label: "Capture", current: true });
    } else {
      crumbs.push({ label: "Inspection review", current: true });
    }
    return finalizeCurrent(crumbs);
  }

  const parts = path.split("/").filter(Boolean).slice(1); // drop "tenant"
  if (parts.length === 0 || (parts.length === 1 && parts[0] === "home")) {
    return [{ label: "Home", current: true }];
  }
  const tenantSegmentLabels: Record<string, string> = {
    rent: "My Rent",
    requests: "My Requests",
    inspections: "My Inspections",
  };
  parts.forEach((seg, i) => {
    const href = "/tenant/" + parts.slice(0, i + 1).join("/");
    const isLast = i === parts.length - 1;
    crumbs.push({
      label: tenantSegmentLabels[seg] || segmentLabel(seg),
      href: isLast ? undefined : href,
      current: isLast,
    });
  });
  return finalizeCurrent(crumbs);
}

/** The name the admin menu gives this page, so the breadcrumb says the same thing. */
const adminPageTitle = (url: string) =>
  ADMIN_NAV.flatMap((group) => group.items).find((item) => item.url === url)?.title;

function buildAdminHierarchy(
  path: string,
  params: Record<string, string>,
  meta: ResourceMeta,
): BreadcrumbItem[] {
  const crumbs: BreadcrumbItem[] = [
    { label: "Customer accounts", href: "/admin/dashboard" },
  ];

  if (path === "/admin/dashboard") {
    return [{ label: "Customer accounts", current: true }];
  }

  if (params.feedbackId) {
    crumbs.push({ label: "Feedback", href: "/admin/feedback" });
    crumbs.push({ label: meta.feedbackLabel || "Case", current: true });
    return finalizeCurrent(crumbs);
  }

  if (path.startsWith("/admin/feedback/")) {
    crumbs.push({ label: "Feedback", href: "/admin/feedback" });
    const tail = path.replace("/admin/feedback/", "");
    crumbs.push({ label: adminPageTitle(path) ?? segmentLabel(tail), current: true });
    return finalizeCurrent(crumbs);
  }

  const parts = path.split("/").filter(Boolean).slice(1); // drop admin
  parts.forEach((seg, i) => {
    const href = "/admin/" + parts.slice(0, i + 1).join("/");
    const isLast = i === parts.length - 1;
    crumbs.push({
      label: adminPageTitle(href) ?? segmentLabel(seg),
      href: isLast ? undefined : href,
      current: isLast,
    });
  });
  return finalizeCurrent(crumbs);
}

function finalizeCurrent(crumbs: BreadcrumbItem[]): BreadcrumbItem[] {
  if (crumbs.length === 0) return crumbs;
  const last = crumbs[crumbs.length - 1];
  if (!last.current) {
    crumbs[crumbs.length - 1] = { ...last, href: undefined, current: true };
  }
  return crumbs;
}

/** Resource key for NavContext, e.g. property:uuid */
export function resourceKeyFromPath(pathname: string): string | null {
  const matched = matchRoute(pathname.split("?")[0] || "/");
  if (!matched) return null;
  const p = matched.params;
  if (p.propertyId) return `property:${p.propertyId}`;
  if (p.blockId) return `block:${p.blockId}`;
  if (p.inspectionId) return `inspection:${p.inspectionId}`;
  if (p.workOrderId) {
    if (p.quoteId) return `quote:${p.quoteId}`;
    if (p.invoiceId) return `invoice:${p.invoiceId}`;
    return `workOrder:${p.workOrderId}`;
  }
  if (p.maintenanceRequestId) return `maintenance:${p.maintenanceRequestId}`;
  if (p.comparisonId) return `comparison:${p.comparisonId}`;
  if (p.tenantId) return `tenant:${p.tenantId}`;
  if (p.feedbackId) return `feedback:${p.feedbackId}`;
  // Form-only compliance routes — enable returnTo from property/block pages
  if (matched.pattern === "/compliance/:id/edit" && p.id) return `compliance:${p.id}`;
  if (matched.pattern === "/compliance/new") return "compliance:new";
  // Canonical Compliance list (BM Compliance → Open Compliance)
  if (matched.pattern === "/compliance") return "compliance:list";
  // Maintenance list / WO detail (PPM / BM jobs board → Maintenance)
  if (matched.pattern === "/maintenance") return "maintenance:list";
  if (matched.pattern === "/maintenance/new") return "maintenance:new";
  if (matched.pattern === "/maintenance/:maintenanceRequestId" && p.maintenanceRequestId) {
    return `maintenance:${p.maintenanceRequestId}`;
  }
  if (matched.pattern === "/maintenance/:id/edit" && p.id) {
    return `maintenance-edit:${p.id}`;
  }
  if (matched.pattern === "/maintenance/work-orders/:workOrderId" && p.workOrderId) {
    return `workOrder:${p.workOrderId}`;
  }
  // Communications list / case create (People / Legal / Finance → Hub)
  if (matched.pattern === "/communications") return "communications:list";
  if (matched.pattern === "/communications/cases/new") return "communications-case:new";
  if (matched.pattern === "/communications/cases/:caseId" && p.caseId) {
    return `communications-case:${p.caseId}`;
  }
  // Asset inventory (so Block Management → Assets & plant keeps a BM breadcrumb trail)
  if (matched.pattern === "/asset-inventory") return "asset-inventory:list";
  if (matched.pattern === "/asset-inventory/new") return "asset-inventory:new";
  if (matched.pattern === "/asset-inventory/:id/edit" && p.id) {
    return `asset-inventory:${p.id}`;
  }
  // Block Management section pages (hub → section trail)
  if (matched.pattern.startsWith("/block-management")) {
    if (matched.pattern === "/block-management") return "bm:hub";
    if (p.itemId) return `bm-stock-item:${p.itemId}`;
    if (p.locationId) return `bm-stock-store:${p.locationId}`;
    if (matched.pattern.startsWith("/block-management/inventory/")) return `bm-stock:${matched.pattern.split("/")[3]}`;
    if (p.planId) return `bm-mobilisation:${p.planId}`;
    if (p.stakeholderId && matched.pattern === "/block-management/people/:stakeholderId") {
      return `bm-stakeholder:${p.stakeholderId}`;
    }
    if (p.projectId && matched.pattern === "/block-management/projects/:projectId") {
      return `bm-project:${p.projectId}`;
    }
    if (p.leaseId && matched.pattern === "/block-management/legal/leases/:leaseId") {
      return `bm-lease:${p.leaseId}`;
    }
    if (p.caseId && matched.pattern === "/block-management/legal/:caseId") {
      return `bm-legal-case:${p.caseId}`;
    }
    if (p.recordId && matched.pattern === "/block-management/risk/:recordId") {
      return `bm-risk:${p.recordId}`;
    }
    if (p.obligationId && matched.pattern === "/block-management/compliance/:obligationId") {
      return `bm-compliance:${p.obligationId}`;
    }
    if (p.documentId && matched.pattern === "/block-management/documents/:documentId") {
      return `bm-document:${p.documentId}`;
    }
    if (p.reportId && matched.pattern === "/block-management/reports/:reportId") {
      return `bm-report:${p.reportId}`;
    }
    if (p.id && matched.pattern === "/block-management/blocks/:id") {
      return `bm-block:${p.id}`;
    }
    const seg = matched.pattern.replace("/block-management/", "").split("/")[0];
    if (seg && !seg.startsWith(":")) return `bm:${seg}`;
  }
  return null;
}
