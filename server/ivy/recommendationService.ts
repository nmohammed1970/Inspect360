/**
 * Recommendation templates → Decision Centre (never silent writes).
 */
import { and, eq, gte } from "drizzle-orm";
import { db } from "../db";
import { ivyDecisions } from "@shared/ivySchema";
import { loadIvyOrgContext } from "./contextLoader";
import { listMonitorAlerts } from "./alertService";
import { writeIvyAudit } from "./audit";
import { getCurrentPolicy } from "./policyService";

export type RecommendationCard = {
  id: string;
  kind: string;
  title: string;
  rationale: string;
  decisionType: string;
  severity: string;
  href?: string;
  sourceRefs: Array<{ type: string; id: string; label?: string; href?: string }>;
};

function dayKey() {
  return new Date().toISOString().slice(0, 10);
}

export async function buildRecommendationCards(
  organizationId: string,
): Promise<RecommendationCard[]> {
  const context = await loadIvyOrgContext(organizationId);
  const alerts = await listMonitorAlerts(organizationId, {
    status: ["open"],
    limit: 40,
  }).catch(() => []);

  const cards: RecommendationCard[] = [];

  for (const d of context.expiredComplianceList.slice(0, 5)) {
    cards.push({
      id: `rec-comp-reminder-${d.id}`,
      kind: "missing_or_expired_doc",
      title: `Request updated ${d.documentType}`,
      rationale: `Compliance document expired for ${d.property}. Human approval required — IVY will not send.`,
      decisionType: "manual_review",
      severity: "high",
      href: String(d.href || "/compliance"),
      sourceRefs: [{ type: "compliance", id: String(d.id), label: String(d.documentType) }],
    });
  }

  for (const m of context.unassignedMaintenanceList.slice(0, 5)) {
    cards.push({
      id: `rec-assign-${m.id}`,
      kind: "assignment_suggestion",
      title: `Assign maintenance · ${m.title}`,
      rationale: `Unassigned request at ${m.property}. Suggest assignment via Decision Centre.`,
      decisionType: "manual_review",
      severity: "medium",
      href: "/maintenance",
      sourceRefs: [{ type: "maintenance", id: String(m.id), label: String(m.title) }],
    });
  }

  for (const q of context.quotesAwaitingList.slice(0, 5)) {
    cards.push({
      id: `rec-quote-${q.id}`,
      kind: "quote_approval",
      title: `Review quote ${q.quoteReference}`,
      rationale: `Quote status ${q.status}. Route to Decision Centre — no auto-approve.`,
      decisionType: "quote",
      severity: "medium",
      href: String(q.href || "/maintenance"),
      sourceRefs: [{ type: "quote", id: String(q.id), label: String(q.quoteReference) }],
    });
  }

  for (const a of alerts.filter((x) => x.alertKind === "case_stale").slice(0, 5)) {
    cards.push({
      id: `rec-stale-${a.id}`,
      kind: "stale_reminder",
      title: `Nudge stale task · ${a.title}`,
      rationale: "No recent progress. Propose a reminder — acknowledge is not completion.",
      decisionType: "manual_review",
      severity: a.severity,
      href: a.href || "/ivy/watch",
      sourceRefs: [{ type: "ivy_monitor_alert", id: a.id, label: a.title }],
    });
  }

  return cards;
}

/** Promote recommendation → pending Decision Centre row (no silent Act). */
export async function promoteRecommendationToProposal(input: {
  organizationId: string;
  userId: string;
  recommendationId: string;
}) {
  const cards = await buildRecommendationCards(input.organizationId);
  const card = cards.find((c) => c.id === input.recommendationId);
  if (!card) throw new Error("Recommendation not found or expired");

  const policy = await getCurrentPolicy(input.organizationId);
  const marker = `rec:${card.id}:${dayKey()}`;

  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  const existingToday = await db
    .select()
    .from(ivyDecisions)
    .where(
      and(
        eq(ivyDecisions.organizationId, input.organizationId),
        eq(ivyDecisions.status, "pending"),
        gte(ivyDecisions.createdAt, since),
      ),
    )
    .limit(50);
  const dup = existingToday.find((d) => (d.rationale || "").includes(marker));
  if (dup) {
    return { decision: dup, card, deduped: true };
  }

  const [decision] = await db
    .insert(ivyDecisions)
    .values({
      organizationId: input.organizationId,
      title: card.title,
      decisionType: card.decisionType,
      status: "pending",
      severity:
        card.severity === "safety"
          ? "critical"
          : card.severity === "urgent"
            ? "high"
            : card.severity === "high"
              ? "high"
              : "medium",
      rationale: `${card.rationale}\n\n${marker}`,
      evidenceJson: card.sourceRefs.slice(0, 20),
      amountMinor: 0,
      policyVersionId: policy.id,
      dueAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
    })
    .returning();

  await writeIvyAudit({
    organizationId: input.organizationId,
    actorType: "user",
    actorId: input.userId,
    action: "ivy.recommendation.promoted",
    entityType: "ivy_decision",
    entityId: decision.id,
    after: { recommendationId: card.id, kind: card.kind },
  });

  return { decision, card, deduped: false };
}
