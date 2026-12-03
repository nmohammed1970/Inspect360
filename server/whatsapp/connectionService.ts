import { eq } from "drizzle-orm";
import { db } from "../db";
import { whatsappConnections, type WhatsAppConnection } from "@shared/schema";
import { encryptSecret, decryptSecret } from "./crypto";
import {
  exchangeEmbeddedSignupCode,
  fetchPhoneNumberDetails,
  subscribeAppToWaba,
  WhatsAppGraphError,
} from "./graphClient";
import { getWhatsAppPublicSdkConfig, isWhatsAppConnectConfigured } from "./config";

export type WhatsAppConnectionPublicStatus = {
  status: string;
  wabaId: string | null;
  phoneNumberId: string | null;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  lastError: string | null;
  connectedAt: string | null;
  disconnectedAt: string | null;
  configured: boolean;
  appId: string | null;
  configId: string | null;
  graphApiVersion: string;
};

function toPublicStatus(
  row: WhatsAppConnection | null | undefined,
): WhatsAppConnectionPublicStatus {
  const sdk = getWhatsAppPublicSdkConfig();
  return {
    status: row?.status || "disconnected",
    wabaId: row?.wabaId || null,
    phoneNumberId: row?.phoneNumberId || null,
    displayPhoneNumber: row?.displayPhoneNumber || null,
    verifiedName: row?.verifiedName || null,
    lastError: row?.lastError || null,
    connectedAt: row?.connectedAt ? row.connectedAt.toISOString() : null,
    disconnectedAt: row?.disconnectedAt
      ? row.disconnectedAt.toISOString()
      : null,
    configured: sdk.configured,
    appId: sdk.appId,
    configId: sdk.configId,
    graphApiVersion: sdk.graphApiVersion,
  };
}

export async function getConnectionByOrg(
  organizationId: string,
): Promise<WhatsAppConnection | null> {
  const [row] = await db
    .select()
    .from(whatsappConnections)
    .where(eq(whatsappConnections.organizationId, organizationId))
    .limit(1);
  return row ?? null;
}

export async function getPublicConnectionStatus(
  organizationId: string,
): Promise<WhatsAppConnectionPublicStatus> {
  const row = await getConnectionByOrg(organizationId);
  return toPublicStatus(row);
}

export async function connectWhatsAppForOrg(input: {
  organizationId: string;
  code: string;
  wabaId: string;
  phoneNumberId: string;
}): Promise<WhatsAppConnectionPublicStatus> {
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
  const existing = await getConnectionByOrg(input.organizationId);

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
      .where(eq(whatsappConnections.organizationId, input.organizationId))
      .returning();
    return toPublicStatus(updated);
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
  return toPublicStatus(created);
}

export async function disconnectWhatsAppForOrg(
  organizationId: string,
): Promise<WhatsAppConnectionPublicStatus> {
  const existing = await getConnectionByOrg(organizationId);
  const now = new Date();

  if (!existing) {
    const [created] = await db
      .insert(whatsappConnections)
      .values({
        organizationId,
        status: "disconnected",
        encryptedAccessToken: null,
        disconnectedAt: now,
        lastError: null,
      })
      .returning();
    return toPublicStatus(created);
  }

  const [updated] = await db
    .update(whatsappConnections)
    .set({
      status: "disconnected",
      encryptedAccessToken: null,
      disconnectedAt: now,
      lastError: null,
      updatedAt: now,
    })
    .where(eq(whatsappConnections.organizationId, organizationId))
    .returning();
  return toPublicStatus(updated);
}

export async function refreshWhatsAppConnectionStatus(
  organizationId: string,
): Promise<WhatsAppConnectionPublicStatus> {
  const existing = await getConnectionByOrg(organizationId);
  if (!existing?.encryptedAccessToken || !existing.phoneNumberId) {
    return toPublicStatus(existing);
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
      .where(eq(whatsappConnections.organizationId, organizationId))
      .returning();
    return toPublicStatus(updated);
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
      .where(eq(whatsappConnections.organizationId, organizationId))
      .returning();
    return toPublicStatus(updated);
  }
}

export async function recordConnectError(
  organizationId: string,
  message: string,
): Promise<void> {
  const existing = await getConnectionByOrg(organizationId);
  const now = new Date();
  if (existing) {
    await db
      .update(whatsappConnections)
      .set({
        status: existing.status === "connected" ? "error" : existing.status,
        lastError: message,
        updatedAt: now,
      })
      .where(eq(whatsappConnections.organizationId, organizationId));
    return;
  }
  await db.insert(whatsappConnections).values({
    organizationId,
    status: "error",
    lastError: message,
  });
}
