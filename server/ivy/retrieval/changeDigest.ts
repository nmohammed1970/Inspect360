/**
 * Change-since-last-briefing digest from ivy_events.
 */
import { and, count, desc, eq, gte } from "drizzle-orm";
import { db } from "../../db";
import { ivyBriefings, ivyEvents } from "@shared/ivySchema";

export type ChangeDigestItem = {
  eventType: string;
  source: string;
  sourceRecordId: string | null;
  occurredAt: string;
  summary: string;
};

export type ChangeDigest = {
  since: string | null;
  previousBriefingId: string | null;
  totalEvents: number;
  items: ChangeDigestItem[];
  byType: Record<string, number>;
};

function summariseEvent(eventType: string, payload: Record<string, unknown>): string {
  const title = payload.title || payload.label || payload.documentType || payload.message;
  if (typeof title === "string" && title.trim()) return `${eventType}: ${title.trim()}`;
  return eventType.replace(/^ivy\./, "").replace(/\./g, " ");
}

export async function buildChangeDigest(
  organizationId: string,
  options?: { since?: Date; limit?: number },
): Promise<ChangeDigest> {
  const limit = options?.limit ?? 40;
  let since = options?.since || null;
  let previousBriefingId: string | null = null;

  if (!since) {
    const [prev] = await db
      .select()
      .from(ivyBriefings)
      .where(eq(ivyBriefings.organizationId, organizationId))
      .orderBy(desc(ivyBriefings.generatedAt))
      .limit(1);
    if (prev?.generatedAt) {
      since = prev.generatedAt;
      previousBriefingId = prev.id;
    }
  }

  if (!since) {
    return {
      since: null,
      previousBriefingId: null,
      totalEvents: 0,
      items: [],
      byType: {},
    };
  }

  const rows = await db
    .select()
    .from(ivyEvents)
    .where(and(eq(ivyEvents.organizationId, organizationId), gte(ivyEvents.occurredAt, since)))
    .orderBy(desc(ivyEvents.occurredAt))
    .limit(200);

  const counts = await db
    .select({ eventType: ivyEvents.eventType, total: count() })
    .from(ivyEvents)
    .where(and(eq(ivyEvents.organizationId, organizationId), gte(ivyEvents.occurredAt, since)))
    .groupBy(ivyEvents.eventType);
  const byType: Record<string, number> = Object.fromEntries(
    counts.map((row) => [row.eventType, Number(row.total)]),
  );
  const items: ChangeDigestItem[] = [];
  for (const row of rows) {
    if (items.length < limit) {
      items.push({
        eventType: row.eventType,
        source: row.source,
        sourceRecordId: row.sourceRecordId,
        occurredAt: row.occurredAt.toISOString(),
        summary: summariseEvent(row.eventType, (row.payloadJson as Record<string, unknown>) || {}),
      });
    }
  }

  return {
    since: since.toISOString(),
    previousBriefingId,
    totalEvents: counts.reduce((sum, row) => sum + Number(row.total), 0),
    items,
    byType,
  };
}
