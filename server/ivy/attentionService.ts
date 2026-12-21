/**
 * Attention signals for FAB badge + dock. Memoized ~60s per org and page.
 */
import { desc, eq } from "drizzle-orm";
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
  isHighSeverity,
  type AttentionItem,
} from "./attentionRules";

const CACHE_TTL_MS = 60_000;
const STALE_SCAN_MS = 5 * 60_000;
const ATTENTION_LIMIT = 10000;

type CacheEntry = {
  expiresAt: number;
  payload: { highCount: number; items: AttentionItem[]; generatedAt: string };
};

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

async function ensureFreshScan(organizationId: string): Promise<void> {
  const existing = scanLocks.get(organizationId);
  if (existing) {
    await existing;
    return;
  }
  const run = (async () => {
    const [latest] = await db
      .select({ completedAt: ivyMonitorRuns.completedAt })
      .from(ivyMonitorRuns)
      .where(eq(ivyMonitorRuns.organizationId, organizationId))
      .orderBy(desc(ivyMonitorRuns.completedAt))
      .limit(1);
    const completed = latest?.completedAt ? new Date(latest.completedAt).getTime() : 0;
    if (completed && Date.now() - completed < STALE_SCAN_MS) return;
    await runMonitorScan(organizationId);
    clearIvyAttentionCache(organizationId);
  })().finally(() => {
    scanLocks.delete(organizationId);
  });
  scanLocks.set(organizationId, run);
  await run;
}

export async function getIvyAttention(
  organizationId: string,
  opts: {
    viewerRole?: string | null;
    viewerUserId?: string | null;
    bypassCache?: boolean;
    page?: PageAttentionQuery;
  } = {},
): Promise<{ highCount: number; items: AttentionItem[]; generatedAt: string }> {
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
    items: filtered,
    generatedAt: new Date().toISOString(),
  };
  cache.set(key, { expiresAt: now + CACHE_TTL_MS, payload });
  return payload;
}
