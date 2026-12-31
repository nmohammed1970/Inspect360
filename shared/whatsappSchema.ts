import { sql } from "drizzle-orm";
import {
  pgTable,
  varchar,
  text,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const WHATSAPP_CONNECTION_STATUSES = [
  "disconnected",
  "connected",
  "error",
] as const;
export type WhatsAppConnectionStatus =
  (typeof WHATSAPP_CONNECTION_STATUSES)[number];

export const WHATSAPP_MESSAGE_DIRECTIONS = ["inbound", "outbound"] as const;
export type WhatsAppMessageDirection =
  (typeof WHATSAPP_MESSAGE_DIRECTIONS)[number];

export const WHATSAPP_MESSAGE_STATUSES = [
  "sent",
  "delivered",
  "read",
  "failed",
] as const;
export type WhatsAppMessageStatusValue =
  (typeof WHATSAPP_MESSAGE_STATUSES)[number];

export const whatsappConnections = pgTable(
  "whatsapp_connections",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    status: varchar("status").notNull().default("disconnected"),
    wabaId: varchar("waba_id"),
    phoneNumberId: varchar("phone_number_id"),
    displayPhoneNumber: varchar("display_phone_number"),
    verifiedName: varchar("verified_name"),
    encryptedAccessToken: text("encrypted_access_token"),
    lastError: text("last_error"),
    connectedAt: timestamp("connected_at"),
    disconnectedAt: timestamp("disconnected_at"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [
    uniqueIndex("whatsapp_connections_org_phone_uidx").on(
      table.organizationId,
      table.phoneNumberId,
    ),
    uniqueIndex("whatsapp_connections_phone_uidx").on(table.phoneNumberId),
  ],
);

export const whatsappMessages = pgTable(
  "whatsapp_messages",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id").notNull(),
    connectionId: varchar("connection_id"),
    wamid: varchar("wamid").notNull(),
    direction: varchar("direction").notNull(),
    fromWaId: varchar("from_wa_id"),
    phoneNumberId: varchar("phone_number_id"),
    messageType: varchar("message_type"),
    body: text("body"),
    payloadJson: jsonb("payload_json"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    uniqueIndex("whatsapp_messages_wamid_uidx").on(table.wamid),
    index("whatsapp_messages_org_idx").on(table.organizationId),
    index("whatsapp_messages_connection_idx").on(table.connectionId),
  ],
);

export const whatsappMessageStatuses = pgTable(
  "whatsapp_message_statuses",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    organizationId: varchar("organization_id"),
    wamid: varchar("wamid").notNull(),
    status: varchar("status").notNull(),
    statusAt: timestamp("status_at"),
    recipientId: varchar("recipient_id"),
    errorCode: varchar("error_code"),
    errorTitle: text("error_title"),
    payloadJson: jsonb("payload_json"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    uniqueIndex("whatsapp_message_statuses_wamid_status_uidx").on(
      table.wamid,
      table.status,
    ),
    index("whatsapp_message_statuses_org_idx").on(table.organizationId),
  ],
);

export const insertWhatsAppConnectionSchema = createInsertSchema(
  whatsappConnections,
).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type WhatsAppConnection = typeof whatsappConnections.$inferSelect;
export type InsertWhatsAppConnection = z.infer<
  typeof insertWhatsAppConnectionSchema
>;
export type WhatsAppMessage = typeof whatsappMessages.$inferSelect;
export type WhatsAppMessageStatus = typeof whatsappMessageStatuses.$inferSelect;

export const whatsappConnectBodySchema = z.object({
  code: z.string().min(1),
  wabaId: z.string().min(1),
  phoneNumberId: z.string().min(1),
});
