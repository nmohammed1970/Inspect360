/**
 * Attention signals for FAB badge + dock. Memoized ~60s per org.
 */
import { getLatestBriefing } from "./briefingService";
import { listMonitorAlerts } from "./alertService";
import { canViewIvyFinance } from "./policyRules";
import {
  buildIvyAttention,
  type AttentionItem,
} from "./attentionRules";

const CACHE_TTL_MS = 60_000;

type CacheEntry = {
  expiresAt: number;
  payload: { highCount: number; items: AttentionItem[]; generatedAt: string };
};

const cache = new Map<string, CacheEntry>();

function cacheKey(organizationId: string, viewerRole: string | null | undefined): string {
  return `${organizationId}:${String(viewerRole || "")}`;
}

export function clearIvyAttentionCache(organizationId?: string) {
  if (!organizationId) {
    cache.clear();
    return;
  }
  for (const key of cache.keys()) {
    if (key.startsWith(`${organizationId}:`)) cache.delete(key);
  }
}

export async function getIvyAttention(
  organizationId: string,
  opts: { viewerRole?: string | null; bypassCache?: boolean } = {},
): Promise<{ highCount: number; items: AttentionItem[]; generatedAt: string }> {
  const key = cacheKey(organizationId, opts.viewerRole);
  const now = Date.now();
  if (!opts.bypassCache) {
    const hit = cache.get(key);
    if (hit && hit.expiresAt > now) return hit.payload;
  }

  const [briefing, alerts] = await Promise.all([
    getLatestBriefing(organizationId),
    listMonitorAlerts(organizationId, {
      status: ["open", "acknowledged", "snoozed"],
      limit: 100,
    }),
  ]);

  const priorities = Array.isArray(briefing?.prioritiesJson)
    ? (briefing!.prioritiesJson as Array<Record<string, unknown>>)
    : [];

  const built = buildIvyAttention({
    priorities: priorities.map((p) => ({
      id: p.id != null ? String(p.id) : null,
      entityKey: p.entityKey != null ? String(p.entityKey) : null,
      title: p.title != null ? String(p.title) : null,
      label: p.label != null ? String(p.label) : null,
      severity: p.severity != null ? String(p.severity) : null,
      href: p.href != null ? String(p.href) : null,
    })),
    alerts: alerts.map((a) => ({
      id: a.id,
      title: a.title,
      severity: a.severity,
      href: a.href,
      status: a.status,
      snoozedUntil: a.snoozedUntil,
      recordType: a.recordType,
      recordId: a.recordId,
    })),
    canViewFinance: canViewIvyFinance(opts.viewerRole),
    viewerRole: opts.viewerRole,
    limit: 20,
  });

  const payload = {
    highCount: built.highCount,
    items: built.items,
    generatedAt: new Date().toISOString(),
  };
  cache.set(key, { expiresAt: now + CACHE_TTL_MS, payload });
  return payload;
}
