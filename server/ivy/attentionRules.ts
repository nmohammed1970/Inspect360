/**
 * Pure attention-item rules — shared by the FAB badge and the dock queue.
 *
 * Combines briefing priorities and open monitor alerts into a single, deduped,
 * severity-ranked list with a stable `scope` tag (for later per-page relevance)
 * and an accurate high-urgency count for the badge.
 */

export type AttentionScope =
  | "compliance"
  | "maintenance"
  | "finance"
  | "workspace"
  | "dashboard";

export type AttentionItem = {
  /** Stable id used for announce-once / dismiss. */
  id: string;
  title: string;
  /** safety | urgent | high | medium | info */
  severity: string;
  href: string;
  scope: AttentionScope;
  source: "briefing" | "alert";
  /** Entity-level key for cross-source dedupe. */
  entityKey: string;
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
};

const HIGH_SEVERITIES = new Set(["safety", "urgent", "high"]);

const SEVERITY_RANK: Record<string, number> = {
  safety: 0,
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

/** Map a destination href to a coarse page scope for per-page relevance. */
export function scopeForHref(href: string | null | undefined): AttentionScope {
  const h = String(href || "").toLowerCase();
  // Finance before maintenance so /maintenance/finance is classified correctly.
  if (h.startsWith("/rent") || h.includes("finance")) return "finance";
  if (h.startsWith("/compliance") || h.startsWith("/inspections")) return "compliance";
  if (h.startsWith("/maintenance") || h.startsWith("/work-orders")) return "maintenance";
  if (h.startsWith("/ivy")) return "workspace";
  return "dashboard";
}

export function isHighSeverity(severity: string | null | undefined): boolean {
  return HIGH_SEVERITIES.has(String(severity || "").toLowerCase());
}

function severityRank(severity: string | null | undefined): number {
  const r = SEVERITY_RANK[String(severity || "").toLowerCase()];
  return r == null ? 5 : r;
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
    fromBriefing.push({
      id,
      title,
      severity: String(p.severity || "info").toLowerCase(),
      href,
      scope: scopeForHref(href),
      source: "briefing",
      entityKey: id,
    });
  }

  const fromAlerts: AttentionItem[] = (input.alerts || [])
    .filter((a) => {
      const status = String(a.status || "").toLowerCase();
      if (status === "resolved" || status === "dismissed") return false;
      // Hide snoozed alerts until the snooze window elapses.
      if (status === "snoozed" && a.snoozedUntil) {
        const until = a.snoozedUntil instanceof Date ? a.snoozedUntil : new Date(a.snoozedUntil);
        if (!Number.isNaN(until.getTime()) && until.getTime() > now.getTime()) return false;
      }
      return true;
    })
    .map((a) => {
      const title = String(a.title || "").trim() || "Alert";
      const href = String(a.href || "/ivy/watch");
      const entityKey =
        a.recordType && a.recordId ? `${a.recordType}:${a.recordId}` : `alert:${a.id}`;
      return {
        id: String(a.id),
        title,
        severity: String(a.severity || "medium").toLowerCase(),
        href,
        scope: scopeForHref(href),
        source: "alert" as const,
        entityKey,
      };
    });

  // Alerts first so an alert wins over a briefing card for the same entity.
  const merged = [...fromAlerts, ...fromBriefing].filter((item) => {
    if (!canFinance && item.scope === "finance") return false;
    return true;
  });

  const seen = new Set<string>();
  const deduped: AttentionItem[] = [];
  for (const item of merged) {
    if (seen.has(item.entityKey) || seen.has(item.id)) continue;
    seen.add(item.entityKey);
    seen.add(item.id);
    deduped.push(item);
  }

  deduped.sort((a, b) => severityRank(a.severity) - severityRank(b.severity));

  const highCount = deduped.filter((i) => isHighSeverity(i.severity)).length;

  return { highCount, items: deduped.slice(0, limit) };
}
