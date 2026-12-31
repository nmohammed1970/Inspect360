import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { ivyProviderEffects } from "@shared/ivySchema";

export type ProviderEffectDeliveryMode = "fake" | "live";

export function providerEffectDeliveryMode(input: {
  enabled: boolean;
  providerVerified: boolean;
}): ProviderEffectDeliveryMode {
  return input.enabled && input.providerVerified ? "live" : "fake";
}

export async function recordProviderEffect(input: {
  organizationId: string;
  caseId?: string | null;
  effectType: string;
  channel: string;
  recipientRef: string;
  templateKey?: string | null;
  payload?: Record<string, unknown>;
  idempotencyKey: string;
  liveEnabled?: boolean;
  providerVerified?: boolean;
  /** Set when the caller has already sent the message itself: this only writes down the outcome. */
  outcome?: { sent: boolean; error?: string | null };
}) {
  const deliveryMode = input.outcome ? "live" : providerEffectDeliveryMode({
    enabled: input.liveEnabled === true,
    providerVerified: input.providerVerified === true,
  });

  if (deliveryMode === "live" && !input.outcome) {
    throw new Error("Live IVY provider delivery is not implemented or authorised");
  }

  try {
    const [created] = await db
      .insert(ivyProviderEffects)
      .values({
        organizationId: input.organizationId,
        caseId: input.caseId || null,
        effectType: input.effectType,
        channel: input.channel,
        recipientRef: input.recipientRef,
        templateKey: input.templateKey || null,
        payloadJson: input.payload || {},
        idempotencyKey: input.idempotencyKey,
        deliveryMode,
        status: input.outcome ? (input.outcome.sent ? "sent" : "failed") : "recorded",
        providerRef: input.outcome ? null : `fake:${input.idempotencyKey}`,
        deliveredAt: input.outcome?.sent ? new Date() : null,
        lastError: input.outcome?.error || null,
      })
      .returning();
    return { effect: created, duplicate: false as const };
  } catch (error) {
    if ((error as { code?: string })?.code !== "23505") throw error;
    const [existing] = await db
      .select()
      .from(ivyProviderEffects)
      .where(
        and(
          eq(ivyProviderEffects.organizationId, input.organizationId),
          eq(ivyProviderEffects.idempotencyKey, input.idempotencyKey),
        ),
      )
      .limit(1);
    if (!existing) throw error;
    return { effect: existing, duplicate: true as const };
  }
}
