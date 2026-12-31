/**
 * Pure dock-announcement queue rules (Charlie-style).
 * Urgent/safety: every page. Medium: page-relevant (or anywhere if nothing relevant).
 * Info/low: never announced.
 */

export type DockAttentionItem = {
  id: string;
  title: string;
  severity: string;
  href: string;
  scope: string;
  source: "briefing" | "alert" | string;
  entityKey?: string;
  module?: string | null;
  recordType?: string | null;
  recordId?: string | null;
  relatedLabel?: string | null;
  status?: string | null;
  dueAt?: string | null;
  reason?: string | null;
  recommendedAction?: string | null;
  priority?: string | null;
  propertyId?: string | null;
  blockId?: string | null;
  updatedAt?: string | null;
};

/** Fingerprint used to re-announce when content changes. */
export function attentionFingerprint(item: DockAttentionItem): string {
  return `${item.severity}|${item.title}|${item.href}`;
}

function isUrgent(severity: string): boolean {
  const s = String(severity || "").toLowerCase();
  return s === "safety" || s === "urgent" || s === "high";
}

function isMedium(severity: string): boolean {
  return String(severity || "").toLowerCase() === "medium";
}

/** Map pageKey / contextType → attention scopes that are "relevant" on that page. */
export function scopesForPageKey(pageKey: string | null | undefined): Set<string> {
  const key = String(pageKey || "").toLowerCase();
  if (key.includes("compliance") || key.includes("inspection")) {
    return new Set(["compliance"]);
  }
  if (key.includes("maintenance") || key.includes("work_order") || key.includes("work-order")) {
    return new Set(["maintenance"]);
  }
  if (key.includes("rent") || key.includes("finance")) {
    return new Set(["finance"]);
  }
  if (key.includes("ivy") || key.includes("workspace") || key.includes("watch") || key.includes("decision")) {
    return new Set(["workspace", "dashboard", "maintenance", "compliance"]);
  }
  // Dashboard / unknown — everything medium is relevant
  return new Set(["dashboard", "workspace", "maintenance", "compliance", "finance"]);
}

/**
 * Build the ordered announcement queue for the current page.
 * Filters out ids already announced this page load unless fingerprint changed.
 */
export function buildIvyDockQueue(
  items: DockAttentionItem[],
  currentPageKey: string | null | undefined,
  alreadyAnnounced: Map<string, string> = new Map(),
): DockAttentionItem[] {
  const relevantScopes = scopesForPageKey(currentPageKey);

  const urgent: DockAttentionItem[] = [];
  const mediumRelevant: DockAttentionItem[] = [];
  const mediumAny: DockAttentionItem[] = [];

  for (const item of items) {
    const sev = String(item.severity || "").toLowerCase();
    if (sev === "info" || sev === "low") continue;

    const fp = attentionFingerprint(item);
    const prev = alreadyAnnounced.get(item.id);
    if (prev && prev === fp) continue; // already announced unchanged

    if (isUrgent(sev)) {
      urgent.push(item);
      continue;
    }
    if (isMedium(sev)) {
      if (relevantScopes.has(item.scope)) mediumRelevant.push(item);
      else mediumAny.push(item);
    }
  }

  const medium = mediumRelevant.length > 0 ? mediumRelevant : mediumAny;
  return [...urgent, ...medium];
}
