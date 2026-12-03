import { sql } from "drizzle-orm";
import { pgTable, varchar, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const WHATSAPP_CONNECTION_STATUSES = [
  "disconnected",
  "connected",
  "error",
] as const;
export type WhatsAppConnectionStatus =
  (typeof WHATSAPP_CONNECTION_STATUSES)[number];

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
    uniqueIndex("whatsapp_connections_org_uidx").on(table.organizationId),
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

export const whatsappConnectBodySchema = z.object({
  code: z.string().min(1),
  wabaId: z.string().min(1),
  phoneNumberId: z.string().min(1),
});
