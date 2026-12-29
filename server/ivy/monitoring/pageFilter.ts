import type { AttentionItem } from "../attentionRules";
import type { PageAttentionQuery } from "./types";

export type AttentionViewer = {
  userId?: string | null;
  role?: string | null;
  canViewFinance: boolean;
  accessibleBlockIds?: Set<string> | null;
};

const CONTEXT_ONLY_KEYS = new Set([
  "inspection_templates",
  "completion_checklists",
  "comms_settings",
  "ivy_settings",
  "profile",
]);

const PORTFOLIO_KEYS = new Set([
  "dashboard",
  "workspace",
  "watch",
  "decisions",
  "ivy_reports",
  "reports",
  "unknown",
]);

function moduleOf(item: AttentionItem): string {
  return String(item.module || item.scope || "").toLowerCase();
}

function matchesRecord(item: AttentionItem, id: string | null | undefined): boolean {
  if (!id) return false;
  return item.recordId === id || item.contextId === id || item.href.includes(id);
}

function pageKeyOf(query: PageAttentionQuery): string {
  const key = String(query.pageKey || "").trim();
  if (key) return key;
  const path = String(query.path || "");
  if (path.startsWith("/team")) return "team";
  if (path.startsWith("/inspection-templates")) return "inspection_templates";
  if (path.startsWith("/completion-checklists")) return "completion_checklists";
  return String(query.contextType || "dashboard");
}

function allowedByPermission(item: AttentionItem, viewer: AttentionViewer): boolean {
  const module = moduleOf(item);
  if (!viewer.canViewFinance && (module === "finance" || module === "rent" || item.scope === "finance")) {
    return false;
  }
  if (module === "inventory" && (viewer.role === "tenant" || viewer.role === "contractor")) return false;
  if (module === "billing" && viewer.role !== "owner") return false;
  if ((module === "messages" || module === "feedback") && item.assigneeUserId) {
    if (viewer.userId && item.assigneeUserId !== viewer.userId) return false;
  }
  if (viewer.role === "clerk" && (module === "inspections" || item.recordType === "inspection")) {
    if (item.assigneeUserId && viewer.userId && item.assigneeUserId !== viewer.userId) return false;
    if (!item.assigneeUserId) return false;
  }
  if (viewer.accessibleBlockIds && item.blockId && !viewer.accessibleBlockIds.has(item.blockId)) {
    return false;
  }
  return true;
}

function allowedByPage(item: AttentionItem, query: PageAttentionQuery): boolean {
  const key = pageKeyOf(query);
  const path = String(query.path || "");
  const contextId = query.contextId || null;
  const propertyId = query.propertyId || (key === "property" || key === "property_form" || key === "property_tenants" ? contextId : null);
  const module = moduleOf(item);

  if (CONTEXT_ONLY_KEYS.has(key) || key === "settings_app") {
    if (key === "settings_app") {
      return module === "team" || module === "compliance" || module === "partner";
    }
    return false;
  }

  if (PORTFOLIO_KEYS.has(key) || path === "/" || path.startsWith("/dashboard") || path.startsWith("/ivy")) {
    if (key === "reports" || path.startsWith("/reports")) {
      if (path.includes("inspection")) return module === "inspections" || module === "comparisons";
      if (path.includes("compliance")) return module === "compliance" || module === "hmo";
      if (path.includes("tenant")) return module === "tenancies" || module === "rent";
      if (path.includes("inventor") || path.includes("asset")) return module === "assets";
      if (path.includes("block")) return !!item.blockId || module === "blocks" || module === "block_management";
      if (path.includes("propert")) return !!item.propertyId || module === "properties";
    }
    return true;
  }

  if (key === "properties") {
    return !!item.propertyId || ["properties", "rent", "compliance", "maintenance", "inspections", "work_orders", "hmo"].includes(module);
  }
  if (key === "property" || key === "property_form") {
    return !!propertyId && item.propertyId === propertyId;
  }
  if (key === "property_tenants") {
    return !!propertyId && item.propertyId === propertyId && ["tenancies", "rent", "maintenance", "communications"].includes(module);
  }
  if (key === "blocks") {
    return !!item.blockId || module === "blocks";
  }
  if (key === "block" || key === "block_form" || key === "block_tenants") {
    return !!contextId && (item.blockId === contextId || item.recordId === contextId);
  }
  if (key === "tenants") {
    return module === "tenancies" || !!item.tenantId || item.href.startsWith("/tenants/");
  }
  if (path.startsWith("/tenants/") && contextId) {
    return item.tenantId === contextId || item.href.includes(`/tenants/${contextId}`) || matchesRecord(item, contextId);
  }
  if (key === "inspections") return module === "inspections";
  if (key === "inspection" || key === "inspection_workflow" || key === "inspection_form") {
    return !!contextId && (item.recordId === contextId || item.href.includes(`/inspections/${contextId}`));
  }
  if (key === "comparisons") {
    if (contextId || /\/comparisons\/[^/]+/.test(path)) {
      const id = contextId || path.split("/")[2];
      return item.recordType === "comparison" || item.recordType === "comparison_item"
        ? matchesRecord(item, id) || item.href.includes(`/comparisons/${id}`)
        : false;
    }
    return module === "comparisons";
  }
  if (key === "compliance") {
    return module === "compliance" || item.recordType === "compliance" || item.href.startsWith("/compliance");
  }
  if (key === "hmo") return module === "hmo";
  if (key === "maintenance_list" || key === "maintenance") {
    if (contextId && path.startsWith("/maintenance/") && !path.includes("work-orders") && !path.includes("finance") && !path.includes("feedback")) {
      return item.recordId === contextId || item.href.includes(`/maintenance/${contextId}`);
    }
    return module === "maintenance";
  }
  if (key === "work_orders" || key === "work_order" || key === "analytics") {
    if (key === "work_order" && contextId) {
      return item.recordId === contextId || item.href.includes(contextId);
    }
    return module === "work_orders" || module === "finance";
  }
  if (key === "maintenance_finance") return module === "finance";
  if (key === "maintenance_feedback") return item.recordType === "maintenance_feedback";
  if (key === "rent") return module === "rent";
  if (key === "bm_inventory") return module === "inventory";
  if (key === "assets" || key === "bm_assets") return module === "assets";
  if (key === "communications" || key === "comms_analytics") return module === "communications";
  if (key === "comms_case") return !!contextId && (item.recordId === contextId || item.href.includes(contextId));
  if (key === "messages") return module === "messages";
  if (key === "bm_hub") {
    return ["block_management", "compliance", "maintenance", "inspections", "documents", "inventory"].includes(module) || !!item.blockId;
  }
  if (key === "bm_mobilisation") return item.recordType === "mobilisation_plan" || item.recordType === "mobilisation_item";
  if (key === "bm_people") return item.recordType === "stakeholder";
  if (key === "bm_ppm") return item.recordType === "ppm_occurrence" || item.recordType === "ppm_plan";
  if (key === "bm_maintenance") return module === "maintenance" || module === "work_orders" || item.recordType === "ppm_occurrence";
  if (key === "bm_projects") return item.recordType === "bm_project" || item.recordType === "bm_milestone";
  if (key === "bm_legal") return ["legal_case", "co_sec", "kyc"].includes(String(item.recordType));
  if (key === "bm_risk") return item.recordType === "risk" || item.recordType === "insurance";
  if (key === "bm_compliance") return module === "compliance" || item.recordType === "bm_obligation";
  if (key === "bm_documents") return module === "documents";
  if (key === "bm_reports") return item.recordType === "client_pack";
  if (key === "bm_finance") return item.recordType === "sc_balance" || item.recordType === "sc_drawdown";
  if (key === "contacts") return module === "contacts";
  if (key === "team") return module === "team";
  if (key === "community") return module === "community";
  if (key === "feedback") return module === "feedback";
  if (key === "billing") return module === "billing";
  if (key === "partner") return module === "partner";
  return true;
}

export function filterAttentionItems(
  items: AttentionItem[],
  query: PageAttentionQuery,
  viewer: AttentionViewer,
): AttentionItem[] {
  return items.filter((item) => allowedByPermission(item, viewer) && allowedByPage(item, query));
}
