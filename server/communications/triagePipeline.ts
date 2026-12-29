/**
 * Employee-directed inbound triage pipeline.
 * Creates/updates cases with safety-first classification — never auto-sends replies.
 */
import { and, eq, gte } from "drizzle-orm";
import { db } from "../db";
import { communicationCases } from "@shared/schema";
import { createCase, patchCase } from "./service";
import {
  generateTriageSuggestion,
  shouldForceHumanTriage,
} from "./ai";
import { runAiFor } from "../billing/aiLimits";
import { createOperationalCase } from "../ivy/workflowService";
import { markChannelEventProcessed } from "./channels";

export type PipelineResult = {
  status: "pending_identity" | "created" | "updated" | "duplicate" | "skipped";
  caseId?: string;
  forceHuman?: boolean;
  message: string;
};

export async function runInboundTriagePipeline(input: {
  organizationId: string;
  eventId: string;
  subject?: string;
  body?: string;
  fromAddress?: string | null;
  tenantId?: string | null;
  propertyId?: string | null;
  channel?: string;
}): Promise<PipelineResult> {
  const subject = String(input.subject || "").trim();
  const body = String(input.body || "").trim();

  if (!input.tenantId) {
    // Keep event pending for identity review — do not mark processed
    return {
      status: "pending_identity",
      message: "Unknown sender — held for identity review (no information disclosed)",
    };
  }

  const suggestion = await runAiFor(input.organizationId, () => generateTriageSuggestion({ subject, body }));
  const forceHuman = shouldForceHumanTriage(suggestion);

  // Find recent open case same tenant + similar subject (duplicate window 7d)
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const recent = await db
    .select()
    .from(communicationCases)
    .where(
      and(
        eq(communicationCases.organizationId, input.organizationId),
        eq(communicationCases.tenantId, input.tenantId),
        gte(communicationCases.createdAt, since),
      ),
    )
    .limit(20);

  const subjectKey = subject.toLowerCase().slice(0, 40);
  const existing = recent.find(
    (c) =>
      !["closed", "resolved", "cancelled", "duplicate"].includes(c.status) &&
      (c.subject || "").toLowerCase().includes(subjectKey.slice(0, 20)),
  );

  if (existing) {
    await patchCase({
      organizationId: input.organizationId,
      caseId: existing.id,
      version: existing.version,
      actorUserId: "system",
      patch: {
        unreadForStaff: true,
        priority: forceHuman ? "urgent" : existing.priority,
        aiSuggestionJson: suggestion as any,
      },
      reason: "ivy_inbound_duplicate_update",
    });
    await markChannelEventProcessed(input.eventId, "processed");
    return {
      status: "updated",
      caseId: existing.id,
      forceHuman,
      message: "Matched existing open case — updated for staff review (no auto-reply)",
    };
  }

  const { case: caseRow } = await createCase({
    organizationId: input.organizationId,
    subject: subject || "Inbound message",
    body: body || subject || "Inbound",
    channel: input.channel || "webhook",
    tenantId: input.tenantId,
    propertyId: input.propertyId || undefined,
    createdByUserId: null,
  });

  if (forceHuman && caseRow) {
    try {
      await createOperationalCase({
        organizationId: input.organizationId,
        caseType: "communications",
        title: `Escalate: ${caseRow.reference || caseRow.subject}`,
        summary: "Safety / forced-human triage — Employee must act",
        severity: "urgent",
        linkedCommunicationCaseId: caseRow.id,
        propertyId: input.propertyId || undefined,
      });
    } catch {
      /* non-fatal */
    }
  }

  await markChannelEventProcessed(input.eventId, "processed");

  try {
    const { enqueueIvyEvent, outboxIdempotency } = await import("../ivy/outboxService");
    await enqueueIvyEvent({
      organizationId: input.organizationId,
      eventType: "comms.inbound.triaged",
      source: "triage_pipeline",
      sourceRecordId: input.eventId,
      actorType: "system",
      idempotencyKey: outboxIdempotency(["comms.triaged", input.eventId]),
      payload: {
        caseId: caseRow?.id,
        forceHuman,
        channel: input.channel || null,
        autoSend: false,
      },
    });
  } catch {
    /* outbox optional if columns not migrated yet */
  }

  return {
    status: "created",
    caseId: caseRow?.id,
    forceHuman,
    message: forceHuman
      ? "Case created — forced human escalation (no auto-send)"
      : "Case created with triage suggestion — awaiting Employee confirm",
  };
}
