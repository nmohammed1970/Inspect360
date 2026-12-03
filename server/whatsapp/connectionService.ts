import { and, desc, eq } from "drizzle-orm";
import { db } from "../db";
import { whatsappConnections, type WhatsAppConnection } from "@shared/schema";
import { encryptSecret, decryptSecret } from "./crypto";
import {
  exchangeEmbeddedSignupCode,
  fetchPhoneNumberDetails,
  subscribeAppToWaba,
  WhatsAppGraphError,
} from "./graphClient";
import {
  getWhatsAppPublicSdkConfig,
  isWhatsAppConnectConfigured,
} from "./config";

export type WhatsAppConnectionPublicItem = {
  id: string;
  status: string;
  wabaId: string | null;
  phoneNumberId: string | null;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  lastError: string | null;
  connectedAt: string | null;
  disconnectedAt: string | null;
};

export type WhatsAppConnectionsListResponse = {
  configured: boolean;
  appId: string | null;
  configId: string | null;
  graphApiVersion: string;
  connections: WhatsAppConnectionPublicItem[];
};

function toPublicItem(
  row: WhatsAppConnection,
): WhatsAppConnectionPublicItem {
  return {
    id: row.id,
    status: row.status || "disconnected",
    wabaId: row.wabaId || null,
    phoneNumberId: row.phoneNumberId || null,
    displayPhoneNumber: row.displayPhoneNumber || null,
    verifiedName: row.verifiedName || null,
    lastError: row.lastError || null,
    connectedAt: row.connectedAt ? row.connectedAt.toISOString() : null,
    disconnectedAt: row.disconnectedAt
      ? row.disconnectedAt.toISOString()
      : null,
  };
}

export async function getConnectionByIdForOrg(
  organizationId: string,
  connectionId: string,
): Promise<WhatsAppConnection | null> {
  const [row] = await db
    .select()
    .from(whatsappConnections)
    .where(
      and(
        eq(whatsappConnections.id, connectionId),
        eq(whatsappConnections.organizationId, organizationId),
      ),
    )
    .limit(1);
  return row ?? null;
}

async function findByOrgAndPhone(
  organizationId: string,
  phoneNumberId: string,
): Promise<WhatsAppConnection | null> {
  const [row] = await db
    .select()
    .from(whatsappConnections)
    .where(
      and(
        eq(whatsappConnections.organizationId, organizationId),
        eq(whatsappConnections.phoneNumberId, phoneNumberId),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function listConnectionsForOrg(
  organizationId: string,
): Promise<WhatsAppConnectionsListResponse> {
  const sdk = getWhatsAppPublicSdkConfig();
  const rows = await db
    .select()
    .from(whatsappConnections)
    .where(eq(whatsappConnections.organizationId, organizationId))
    .orderBy(
      desc(whatsappConnections.connectedAt),
      desc(whatsappConnections.createdAt),
    );

  return {
    configured: sdk.configured,
    appId: sdk.appId,
    configId: sdk.configId,
    graphApiVersion: sdk.graphApiVersion,
    connections: rows.map(toPublicItem),
  };
}

export async function connectWhatsAppForOrg(input: {
  organizationId: string;
  code: string;
  wabaId: string;
  phoneNumberId: string;
}): Promise<WhatsAppConnectionPublicItem> {
  if (!isWhatsAppConnectConfigured()) {
    throw new WhatsAppGraphError("WhatsApp platform is not configured", 503);
  }

  const { accessToken } = await exchangeEmbeddedSignupCode(input.code);

  let displayPhoneNumber: string | null = null;
  let verifiedName: string | null = null;
  try {
    const details = await fetchPhoneNumberDetails({
      phoneNumberId: input.phoneNumberId,
      accessToken,
    });
    displayPhoneNumber = details.displayPhoneNumber;
    verifiedName = details.verifiedName;
  } catch (err) {
    console.warn(
      "[WhatsApp] fetchPhoneNumberDetails failed (continuing connect):",
      err instanceof Error ? err.message : err,
    );
  }

  try {
    await subscribeAppToWaba({
      wabaId: input.wabaId,
      accessToken,
    });
  } catch (err) {
    console.warn(
      "[WhatsApp] subscribeAppToWaba failed (continuing connect):",
      err instanceof Error ? err.message : err,
    );
  }

  const encryptedAccessToken = encryptSecret(accessToken);
  const now = new Date();
  const existing = await findByOrgAndPhone(
    input.organizationId,
    input.phoneNumberId,
  );

  if (existing) {
    const [updated] = await db
      .update(whatsappConnections)
      .set({
        status: "connected",
        wabaId: input.wabaId,
        phoneNumberId: input.phoneNumberId,
        displayPhoneNumber,
        verifiedName,
        encryptedAccessToken,
        lastError: null,
        connectedAt: now,
        disconnectedAt: null,
        updatedAt: now,
      })
      .where(eq(whatsappConnections.id, existing.id))
      .returning();
    return toPublicItem(updated);
  }

  const [created] = await db
    .insert(whatsappConnections)
    .values({
      organizationId: input.organizationId,
      status: "connected",
      wabaId: input.wabaId,
      phoneNumberId: input.phoneNumberId,
      displayPhoneNumber,
      verifiedName,
      encryptedAccessToken,
      lastError: null,
      connectedAt: now,
      disconnectedAt: null,
    })
    .returning();
  return toPublicItem(created);
}

export async function disconnectWhatsAppConnection(
  organizationId: string,
  connectionId: string,
): Promise<WhatsAppConnectionPublicItem> {
  const existing = await getConnectionByIdForOrg(organizationId, connectionId);
  if (!existing) {
    throw new WhatsAppGraphError("WhatsApp connection not found", 404);
  }

  const [updated] = await db
    .update(whatsappConnections)
    .set({
      status: "disconnected",
      encryptedAccessToken: null,
      disconnectedAt: new Date(),
      lastError: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(whatsappConnections.id, connectionId),
        eq(whatsappConnections.organizationId, organizationId),
      ),
    )
    .returning();
  return toPublicItem(updated);
}

export async function refreshWhatsAppConnection(
  organizationId: string,
  connectionId: string,
): Promise<WhatsAppConnectionPublicItem> {
  const existing = await getConnectionByIdForOrg(organizationId, connectionId);
  if (!existing) {
    throw new WhatsAppGraphError("WhatsApp connection not found", 404);
  }
  if (!existing.encryptedAccessToken || !existing.phoneNumberId) {
    return toPublicItem(existing);
  }

  try {
    const accessToken = decryptSecret(existing.encryptedAccessToken);
    const details = await fetchPhoneNumberDetails({
      phoneNumberId: existing.phoneNumberId,
      accessToken,
    });
    const [updated] = await db
      .update(whatsappConnections)
      .set({
        displayPhoneNumber: details.displayPhoneNumber,
        verifiedName: details.verifiedName,
        status: "connected",
        lastError: null,
        updatedAt: new Date(),
      })
      .where(eq(whatsappConnections.id, existing.id))
      .returning();
    return toPublicItem(updated);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to refresh WhatsApp status";
    const [updated] = await db
      .update(whatsappConnections)
      .set({
        status: "error",
        lastError: message,
        updatedAt: new Date(),
      })
      .where(eq(whatsappConnections.id, existing.id))
      .returning();
    return toPublicItem(updated);
  }
}

export async function recordConnectError(input: {
  organizationId: string;
  phoneNumberId?: string | null;
  message: string;
}): Promise<void> {
  if (!input.phoneNumberId) return;

  const existing = await findByOrgAndPhone(
    input.organizationId,
    input.phoneNumberId,
  );
  if (!existing) return;

  await db
    .update(whatsappConnections)
    .set({
      status: existing.status === "connected" ? "error" : existing.status,
      lastError: input.message,
      updatedAt: new Date(),
    })
    .where(eq(whatsappConnections.id, existing.id));
}
