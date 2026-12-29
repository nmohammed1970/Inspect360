import { resolveAttentionHref } from "@shared/ivyAttentionHref";

/**
 * Pure attention-item rules — shared by the FAB badge and the dock queue.
 *
 * Combines briefing priorities and open monitor alerts into a single, deduped,
 * severity-ranked list with a stable `scope` tag and an accurate high-urgency
 * count for the badge.
 */

export type AttentionScope =
  | "compliance"
  | "maintenance"
  | "finance"
  | "workspace"
  | "dashboard";

export type AttentionPriority = "Critical" | "High" | "Medium" | "Low";

export type AttentionItem = {
  /** Stable id used for announce-once / dismiss. */
  id: string;
  title: string;
  /** safety | urgent | high | medium | low | info */
  severity: string;
  href: string;
  scope: AttentionScope;
  source: "briefing" | "alert";
  /** Entity-level key for cross-source dedupe. */
  entityKey: string;
  module?: string | null;
  recordType?: string | null;
  recordId?: string | null;
  relatedLabel?: string | null;
  status?: string | null;
  dueAt?: string | null;
  reason?: string | null;
  recommendedAction?: string | null;
  priority?: AttentionPriority;
  propertyId?: string | null;
  blockId?: string | null;
  tenantId?: string | null;
  assigneeUserId?: string | null;
  contextId?: string | null;
  updatedAt?: string | null;
};

export type BriefingPriorityInput = {
  id?: string | null;
  entityKey?: string | null;
  title?: string | null;
  label?: string | null;
  severity?: string | null;
  href?: string | null;
};

export type MonitorAlertInput = {
  id: string;
  title?: string | null;
  severity?: string | null;
  href?: string | null;
  status?: string | null;
  snoozedUntil?: Date | string | null;
  recordType?: string | null;
  recordId?: string | null;
  alertKind?: string | null;
  detail?: string | null;
  dueAt?: Date | string | null;
  propertyId?: string | null;
  blockId?: string | null;
  assigneeUserId?: string | null;
  updatedAt?: Date | string | null;
  metadataJson?: Record<string, unknown> | null;
};

const HIGH_SEVERITIES = new Set(["safety", "urgent", "high"]);

const SEVERITY_RANK: Record<string, number> = {
  safety: 0,
  urgent: 1,
  high: 2,
  medium: 3,
  low: 4,
  info: 5,
};

/** Between equally severe items: people and buildings first, then money, then records. */
const MODULE_RANK: Record<string, number> = {
  maintenance: 0,
  compliance: 1,
  hmo: 1,
  inspections: 2,
  work_orders: 2,
  block_management: 3,
  communications: 3,
  rent: 4,
  finance: 4,
  tenancies: 5,
  assets: 6,
};

/** Map a destination href to a coarse page scope for per-page relevance. */
export function scopeForHref(href: string | null | undefined): AttentionScope {
  const h = String(href || "").toLowerCase();
  if (h.startsWith("/rent") || h.includes("finance")) return "finance";
  if (h.startsWith("/compliance") || h.startsWith("/inspections") || h.startsWith("/hmo")) return "compliance";
  if (h.startsWith("/maintenance") || h.startsWith("/work-orders")) return "maintenance";
  if (h.startsWith("/ivy")) return "workspace";
  return "dashboard";
}

export function isHighSeverity(severity: string | null | undefined): boolean {
  return HIGH_SEVERITIES.has(String(severity || "").toLowerCase());
}

export function priorityForSeverity(severity: string | null | undefined): AttentionPriority {
  const s = String(severity || "").toLowerCase();
  if (s === "safety" || s === "urgent") return "Critical";
  if (s === "high") return "High";
  if (s === "medium") return "Medium";
  return "Low";
}

function severityRank(severity: string | null | undefined): number {
  const r = SEVERITY_RANK[String(severity || "").toLowerCase()];
  return r == null ? 6 : r;
}

function compareAttention(a: AttentionItem, b: AttentionItem): number {
  const moduleRank = (item: AttentionItem) => MODULE_RANK[String(item.module || "")] ?? 5;
  const due = (item: AttentionItem) => (item.dueAt ? Date.parse(item.dueAt) || Infinity : Infinity);
  return (
    severityRank(a.severity) - severityRank(b.severity) ||
    moduleRank(a) - moduleRank(b) ||
    // Longest overdue first; undated last.
    (due(a) === due(b) ? 0 : due(a) - due(b))
  );
}

function asIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

function metaString(meta: Record<string, unknown> | null | undefined, key: string): string | null {
  const value = meta?.[key];
  return value == null || value === "" ? null : String(value);
}

export function buildIvyAttention(input: {
  priorities?: BriefingPriorityInput[];
  alerts?: MonitorAlertInput[];
  viewerRole?: string | null;
  canViewFinance?: boolean;
  now?: Date;
  limit?: number;
}): { highCount: number; items: AttentionItem[] } {
  const now = input.now ?? new Date();
  const limit = input.limit ?? 20;
  const canFinance = input.canViewFinance ?? true;

  const fromBriefing: AttentionItem[] = [];
  for (const p of input.priorities || []) {
    const title = String(p.title || p.label || "").trim();
    if (!title) continue;
    const href = String(p.href || "/ivy");
    const id = String(p.entityKey || p.id || title);
    const severity = String(p.severity || "info").toLowerCase();
    fromBriefing.push({
      id,
      title,
      severity,
      href,
      scope: scopeForHref(href),
      source: "briefing",
      entityKey: id,
      priority: priorityForSeverity(severity),
      reason: title,
    });
  }

  const fromAlerts: AttentionItem[] = (input.alerts || [])
    .filter((a) => {
      const status = String(a.status || "").toLowerCase();
      if (status === "resolved" || status === "dismissed") return false;
      if (status === "snoozed" && a.snoozedUntil) {
        const until = a.snoozedUntil instanceof Date ? a.snoozedUntil : new Date(a.snoozedUntil);
        if (!Number.isNaN(until.getTime()) && until.getTime() > now.getTime()) return false;
      }
      return true;
    })
    .map((a) => {
      const title = String(a.title || "").trim() || "Alert";
      const meta = (a.metadataJson || {}) as Record<string, unknown>;
      const href = resolveAttentionHref({
        href: a.href || "/ivy/watch",
        recordType: a.recordType,
        recordId: a.recordId,
        propertyId: a.propertyId,
        blockId: a.blockId,
      });
      const entityKey =
        metaString(meta, "entityKey") ||
        (a.recordType && a.recordId
          ? `${a.recordType}:${a.recordId}:${a.alertKind || "alert"}`
          : `alert:${a.id}`);
      const severity = String(a.severity || "medium").toLowerCase();
      const module = metaString(meta, "module") || a.recordType || null;
      return {
        id: String(a.id),
        title,
        severity,
        href,
        scope: scopeForHref(href),
        source: "alert" as const,
        entityKey,
        module,
        recordType: a.recordType ?? null,
        recordId: a.recordId ?? null,
        relatedLabel: metaString(meta, "relatedLabel"),
        status: metaString(meta, "recordStatus") || a.status || null,
        dueAt: asIso(a.dueAt),
        reason: metaString(meta, "reason") || a.detail || null,
        recommendedAction: metaString(meta, "recommendedAction"),
        priority: priorityForSeverity(severity),
        propertyId: a.propertyId ?? null,
        blockId: a.blockId ?? null,
        tenantId: metaString(meta, "tenantId"),
        assigneeUserId: a.assigneeUserId ?? null,
        updatedAt: metaString(meta, "updatedAt") || asIso(a.updatedAt),
      };
    });

  const merged = [...fromAlerts, ...fromBriefing].filter((item) => {
    if (!canFinance && item.scope === "finance") return false;
    return true;
  });

  // A briefing card is redundant once any live alert covers the same record.
  const alertRecords = new Set(
    fromAlerts.filter((a) => a.recordType && a.recordId).map((a) => `${a.recordType}:${a.recordId}`),
  );

  const seen = new Set<string>();
  const deduped: AttentionItem[] = [];
  for (const item of merged) {
    if (seen.has(item.entityKey) || seen.has(item.id)) continue;
    if (item.source === "briefing" && alertRecords.has(item.entityKey)) continue;
    seen.add(item.entityKey);
    seen.add(item.id);
    deduped.push(item);
  }

  deduped.sort(compareAttention);

  const highCount = deduped.filter((i) => isHighSeverity(i.severity)).length;

  return { highCount, items: deduped.slice(0, limit) };
}

/**
 * The first `limit` items, without letting one kind of problem (say, 200 expired
 * certificates) push everything else off the list. Order stays the same.
 */
export function mostPressing(items: AttentionItem[], limit: number): AttentionItem[] {
  if (items.length <= limit) return items;
  const share = Math.ceil(limit / 4);
  const taken = new Map<string, number>();
  const chosen = new Set<AttentionItem>();
  for (const item of items) {
    if (chosen.size >= limit) break;
    const kind = String(item.module || "");
    const count = taken.get(kind) || 0;
    if (item.severity !== "safety" && count >= share) continue;
    taken.set(kind, count + 1);
    chosen.add(item);
  }
  for (const item of items) {
    if (chosen.size >= limit) break;
    chosen.add(item);
  }
  return items.filter((item) => chosen.has(item));
}
