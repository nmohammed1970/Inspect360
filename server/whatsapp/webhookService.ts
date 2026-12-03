import { eq } from "drizzle-orm";
import {
  whatsappConnections,
  whatsappMessages,
  whatsappMessageStatuses,
} from "@shared/schema";
import { db } from "../db";
import {
  parseWhatsAppWebhookPayload,
  type WhatsAppInboundMessageEvent,
  type WhatsAppStatusEvent,
  type WhatsAppWebhookEvent,
} from "./webhookParse";

export interface ProcessWhatsAppWebhookResult {
  accepted: number;
  skipped: number;
  unknownPhone: number;
}

async function resolveConnection(phoneNumberId: string) {
  const [row] = await db
    .select({
      id: whatsappConnections.id,
      organizationId: whatsappConnections.organizationId,
    })
    .from(whatsappConnections)
    .where(eq(whatsappConnections.phoneNumberId, phoneNumberId))
    .limit(1);
  return row ?? null;
}

async function persistInboundMessage(
  event: WhatsAppInboundMessageEvent,
  connection: { id: string; organizationId: string },
): Promise<"inserted" | "duplicate"> {
  const result = await db
    .insert(whatsappMessages)
    .values({
      organizationId: connection.organizationId,
      connectionId: connection.id,
      wamid: event.wamid,
      direction: "inbound",
      fromWaId: event.fromWaId,
      phoneNumberId: event.phoneNumberId,
      messageType: event.messageType,
      body: event.body,
      payloadJson: event.payload,
    })
    .onConflictDoNothing({ target: whatsappMessages.wamid })
    .returning({ id: whatsappMessages.id });
  return result.length > 0 ? "inserted" : "duplicate";
}

async function persistStatus(
  event: WhatsAppStatusEvent,
  organizationId: string | null,
): Promise<"upserted"> {
  await db
    .insert(whatsappMessageStatuses)
    .values({
      organizationId: organizationId ?? undefined,
      wamid: event.wamid,
      status: event.status,
      statusAt: event.statusAt ?? undefined,
      recipientId: event.recipientId,
      errorCode: event.errorCode,
      errorTitle: event.errorTitle,
      payloadJson: event.payload,
    })
    .onConflictDoUpdate({
      target: [whatsappMessageStatuses.wamid, whatsappMessageStatuses.status],
      set: {
        statusAt: event.statusAt ?? undefined,
        recipientId: event.recipientId,
        errorCode: event.errorCode,
        errorTitle: event.errorTitle,
        payloadJson: event.payload,
        organizationId: organizationId ?? undefined,
      },
    });
  return "upserted";
}

async function handleEvent(event: WhatsAppWebhookEvent): Promise<{
  accepted: boolean;
  unknownPhone: boolean;
}> {
  try {
    const connection = await resolveConnection(event.phoneNumberId);
    if (!connection) {
      console.warn(
        `[WhatsApp webhook] Unknown phone_number_id=${event.phoneNumberId} wamid=${event.wamid}`,
      );
      return { accepted: false, unknownPhone: true };
    }

    if (event.kind === "message") {
      await persistInboundMessage(event, connection);
      return { accepted: true, unknownPhone: false };
    }

    await persistStatus(event, connection.organizationId);
    return { accepted: true, unknownPhone: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(
      `[WhatsApp webhook] Failed item kind=${event.kind} wamid=${event.wamid}:`,
      message,
    );
    return { accepted: false, unknownPhone: false };
  }
}

/**
 * Process a verified Meta webhook payload. Never throws for nested item failures.
 */
export async function processWhatsAppWebhookPayload(
  payload: unknown,
): Promise<ProcessWhatsAppWebhookResult> {
  const events = parseWhatsAppWebhookPayload(payload);
  let accepted = 0;
  let skipped = 0;
  let unknownPhone = 0;

  for (const event of events) {
    const result = await handleEvent(event);
    if (result.unknownPhone) {
      unknownPhone += 1;
      skipped += 1;
      continue;
    }
    if (result.accepted) accepted += 1;
    else skipped += 1;
  }

  return { accepted, skipped, unknownPhone };
}
