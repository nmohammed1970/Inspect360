import {
  WHATSAPP_MESSAGE_STATUSES,
  type WhatsAppMessageStatusValue,
} from "@shared/schema";

export interface WhatsAppInboundMessageEvent {
  kind: "message";
  phoneNumberId: string;
  wamid: string;
  fromWaId: string | null;
  messageType: string;
  body: string | null;
  timestamp: string | null;
  payload: Record<string, unknown>;
}

export interface WhatsAppStatusEvent {
  kind: "status";
  phoneNumberId: string;
  wamid: string;
  status: WhatsAppMessageStatusValue;
  statusAt: Date | null;
  recipientId: string | null;
  errorCode: string | null;
  errorTitle: string | null;
  payload: Record<string, unknown>;
}

export type WhatsAppWebhookEvent =
  | WhatsAppInboundMessageEvent
  | WhatsAppStatusEvent;

const STATUS_SET = new Set<string>(WHATSAPP_MESSAGE_STATUSES);

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function parseUnixTs(value: unknown): Date | null {
  const raw = asString(value);
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return new Date(n * 1000);
}

function extractPhoneNumberId(value: unknown): string | null {
  const meta = asRecord(value);
  return asString(meta?.phone_number_id);
}

/**
 * Parse Meta WhatsApp Cloud API webhook JSON into typed events.
 * Unknown shapes / types are skipped safely (never throws).
 */
export function parseWhatsAppWebhookPayload(
  payload: unknown,
): WhatsAppWebhookEvent[] {
  const events: WhatsAppWebhookEvent[] = [];
  try {
    const root = asRecord(payload);
    if (!root) return events;
    const entries = Array.isArray(root.entry) ? root.entry : [];

    for (const entry of entries) {
      const entryObj = asRecord(entry);
      if (!entryObj) continue;
      const changes = Array.isArray(entryObj.changes) ? entryObj.changes : [];

      for (const change of changes) {
        const changeObj = asRecord(change);
        if (!changeObj) continue;
        if (changeObj.field !== "messages") continue;
        const value = asRecord(changeObj.value);
        if (!value) continue;

        const phoneNumberId = extractPhoneNumberId(value.metadata);
        if (!phoneNumberId) continue;

        const messages = Array.isArray(value.messages) ? value.messages : [];
        for (const msg of messages) {
          const msgObj = asRecord(msg);
          if (!msgObj) continue;
          const wamid = asString(msgObj.id);
          if (!wamid) continue;
          const messageType = asString(msgObj.type) ?? "unknown";
          let body: string | null = null;
          if (messageType === "text") {
            const text = asRecord(msgObj.text);
            body = asString(text?.body);
          }
          events.push({
            kind: "message",
            phoneNumberId,
            wamid,
            fromWaId: asString(msgObj.from),
            messageType,
            body,
            timestamp: asString(msgObj.timestamp),
            payload: msgObj,
          });
        }

        const statuses = Array.isArray(value.statuses) ? value.statuses : [];
        for (const st of statuses) {
          const stObj = asRecord(st);
          if (!stObj) continue;
          const wamid = asString(stObj.id);
          const statusRaw = asString(stObj.status);
          if (!wamid || !statusRaw || !STATUS_SET.has(statusRaw)) continue;

          let errorCode: string | null = null;
          let errorTitle: string | null = null;
          const errors = Array.isArray(stObj.errors) ? stObj.errors : [];
          if (errors.length > 0) {
            const first = asRecord(errors[0]);
            if (first) {
              errorCode =
                first.code != null ? String(first.code) : asString(first.code);
              errorTitle =
                asString(first.title) ?? asString(first.message) ?? null;
            }
          }

          events.push({
            kind: "status",
            phoneNumberId,
            wamid,
            status: statusRaw as WhatsAppMessageStatusValue,
            statusAt: parseUnixTs(stObj.timestamp),
            recipientId: asString(stObj.recipient_id),
            errorCode,
            errorTitle,
            payload: stObj,
          });
        }
      }
    }
  } catch {
    /* malformed — return whatever was collected */
  }
  return events;
}
