/**
 * Attention signals for FAB badge + dock. Memoized ~60s per org and page.
 */
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { db } from "../db";
import { ivyMonitorRuns } from "@shared/ivySchema";
import { listMonitorAlerts } from "./alertService";
import { canViewIvyFinance } from "./policyRules";
import { runMonitorScan } from "./monitorService";
import { resolveAccessibleBlockIds, isOrgWideBmRole } from "../blockManagement/service";
import { filterAttentionItems } from "./monitoring/pageFilter";
import type { PageAttentionQuery } from "./monitoring/types";
import {
  buildIvyAttention,
  mostPressing,
  isHighSeverity,
  type AttentionItem,
} from "./attentionRules";

const CACHE_TTL_MS = 60_000;
const STALE_SCAN_MS = 5 * 60_000;
/** Alerts considered before filtering to the page and viewer. */
const ATTENTION_LIMIT = 10000;
/** Items sent to the browser; `total` says how many there are in all. */
const ATTENTION_PAGE = 50;

export type IvyAttentionPayload = {
  highCount: number;
  total: number;
  items: AttentionItem[];
  generatedAt: string;
};

type CacheEntry = { expiresAt: number; payload: IvyAttentionPayload };

const cache = new Map<string, CacheEntry>();
const scanLocks = new Map<string, Promise<void>>();

function cacheKey(
  organizationId: string,
  viewerRole: string | null | undefined,
  viewerUserId: string | null | undefined,
  query: PageAttentionQuery,
): string {
  return [
    organizationId,
    String(viewerRole || ""),
    String(viewerUserId || ""),
    String(query.pageKey || ""),
    String(query.contextType || ""),
    String(query.contextId || ""),
    String(query.propertyId || ""),
    String(query.path || ""),
  ].join(":");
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

function startScan(organizationId: string): Promise<void> {
  const running = scanLocks.get(organizationId);
  if (running) return running;
  const run = runMonitorScan(organizationId)
    .then(() => clearIvyAttentionCache(organizationId))
    .finally(() => scanLocks.delete(organizationId));
  scanLocks.set(organizationId, run);
  return run;
}

/**
 * Keeps alerts fresh without making people wait: a stale list is shown at once
 * and refreshed in the background. Only the very first scan is waited for.
 */
async function ensureFreshScan(organizationId: string): Promise<void> {
  const [latest] = await db
    .select({ completedAt: ivyMonitorRuns.completedAt })
    .from(ivyMonitorRuns)
    .where(and(eq(ivyMonitorRuns.organizationId, organizationId), isNotNull(ivyMonitorRuns.completedAt)))
    .orderBy(desc(ivyMonitorRuns.completedAt))
    .limit(1);
  if (!latest?.completedAt) {
    await startScan(organizationId);
    return;
  }
  if (Date.now() - new Date(latest.completedAt).getTime() < STALE_SCAN_MS) return;
  startScan(organizationId).catch((error) =>
    console.error("[ivy] background attention scan failed", error),
  );
}

export async function getIvyAttention(
  organizationId: string,
  opts: {
    viewerRole?: string | null;
    viewerUserId?: string | null;
    bypassCache?: boolean;
    page?: PageAttentionQuery;
  } = {},
): Promise<IvyAttentionPayload> {
  const page = opts.page || {};
  const key = cacheKey(organizationId, opts.viewerRole, opts.viewerUserId, page);
  const now = Date.now();
  if (!opts.bypassCache) {
    const hit = cache.get(key);
    if (hit && hit.expiresAt > now) return hit.payload;
  }

  try {
    await ensureFreshScan(organizationId);
  } catch (error) {
    console.error("[ivy] attention refresh scan failed", error);
  }

  const alerts = await listMonitorAlerts(organizationId, {
    status: ["open", "acknowledged", "snoozed"],
    limit: ATTENTION_LIMIT,
  });

  const built = buildIvyAttention({
    priorities: [],
    alerts: alerts.map((a) => ({
      id: a.id,
      title: a.title,
      severity: a.severity,
      href: a.href,
      status: a.status,
      snoozedUntil: a.snoozedUntil,
      recordType: a.recordType,
      recordId: a.recordId,
      alertKind: a.alertKind,
      detail: a.detail,
      dueAt: a.dueAt,
      propertyId: a.propertyId,
      blockId: a.blockId,
      assigneeUserId: a.assigneeUserId,
      updatedAt: a.updatedAt,
      metadataJson: (a.metadataJson || {}) as Record<string, unknown>,
    })),
    canViewFinance: canViewIvyFinance(opts.viewerRole),
    viewerRole: opts.viewerRole,
    limit: ATTENTION_LIMIT,
  });

  let accessibleBlockIds: Set<string> | null = null;
  if (opts.viewerUserId && !isOrgWideBmRole(opts.viewerRole)) {
    try {
      const scope = await resolveAccessibleBlockIds(organizationId, {
        id: opts.viewerUserId,
        role: opts.viewerRole,
      });
      accessibleBlockIds = scope.orgWide ? null : scope.blockIds;
    } catch {
      accessibleBlockIds = null;
    }
  }

  const filtered = filterAttentionItems(built.items, page, {
    userId: opts.viewerUserId,
    role: opts.viewerRole,
    canViewFinance: canViewIvyFinance(opts.viewerRole),
    accessibleBlockIds,
  });

  const payload = {
    highCount: filtered.filter((item) => isHighSeverity(item.severity)).length,
    total: filtered.length,
    items: mostPressing(filtered, ATTENTION_PAGE),
    generatedAt: new Date().toISOString(),
  };
  cache.set(key, { expiresAt: now + CACHE_TTL_MS, payload });
  return payload;
}
