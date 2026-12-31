/**
 * Helpers to emit ivy_events from module write paths (best-effort, never throws).
 */
import { enqueueIvyEvent, outboxIdempotency } from "./outboxService";

export async function emitIvyDomainEvent(input: {
  organizationId: string;
  eventType: string;
  source: string;
  sourceRecordId?: string | null;
  actorId?: string | null;
  payload?: Record<string, unknown>;
  idempotencyParts?: string[];
}): Promise<void> {
  try {
    const parts = input.idempotencyParts || [
      input.eventType,
      input.organizationId,
      String(input.sourceRecordId || ""),
      new Date().toISOString().slice(0, 13),
    ];
    await enqueueIvyEvent({
      organizationId: input.organizationId,
      eventType: input.eventType,
      source: input.source,
      sourceRecordId: input.sourceRecordId || null,
      actorType: input.actorId ? "user" : "system",
      actorId: input.actorId || null,
      idempotencyKey: outboxIdempotency(parts),
      payload: input.payload || {},
    });
  } catch (e) {
    console.warn("[ivy] emitIvyDomainEvent failed", input.eventType, (e as Error)?.message);
  }
}

export const IvyDomainEvents = {
  inspectionCompleted: "ivy.domain.inspection_completed",
  complianceUploaded: "ivy.domain.compliance_uploaded",
  complianceExpiryChanged: "ivy.domain.compliance_expiry_changed",
  workOrderAssigned: "ivy.domain.work_order_assigned",
  workOrderCompleted: "ivy.domain.work_order_completed",
  quoteApproved: "ivy.domain.quote_approved",
  paymentRecorded: "ivy.domain.payment_recorded",
  inboxCaseOpened: "ivy.domain.inbox_case_opened",
  inboxCaseResolved: "ivy.domain.inbox_case_resolved",
} as const;
