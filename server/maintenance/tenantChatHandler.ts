import { storage } from "../storage";
import {
  advanceIntakeDraft,
  emptyIntakeDraft,
  parseIntakeDraft,
} from "./intakeCollector";
import { listOrgMaintenanceCategories } from "./tenantConfirmService";
import { pickPreferredTenancy } from "../tenant/tenantIvyScope";

export async function handleTenantMaintenanceChatMessage(input: {
  userId: string;
  chatId?: string;
  message?: string;
  imageUrl?: string | null;
}) {
  const user = await storage.getUser(input.userId);
  if (!user || user.role !== "tenant" || !user.organizationId) {
    throw Object.assign(new Error("Access denied"), { status: 403 });
  }
  const tenancy = pickPreferredTenancy(await storage.getTenantAssignmentsByTenantId(input.userId));
  if (!tenancy) {
    throw Object.assign(new Error("No tenancy found for this tenant"), { status: 404 });
  }
  if (!input.message && !input.imageUrl) {
    throw Object.assign(new Error("Message or image required"), { status: 400 });
  }

  let chat;
  if (input.chatId) {
    chat = await storage.getMaintenanceChatById(input.chatId);
    if (!chat || chat.tenantId !== input.userId) {
      throw Object.assign(new Error("Chat not found"), { status: 404 });
    }
  } else {
    const titleSource = (input.message || "Maintenance issue").trim();
    chat = await storage.createTenantMaintenanceChat({
      tenantId: input.userId,
      organizationId: user.organizationId,
      propertyId: tenancy.propertyId,
      title: titleSource.substring(0, 50) + (titleSource.length > 50 ? "..." : ""),
      status: "collecting",
      draftJson: emptyIntakeDraft(),
    });
  }

  if (chat.maintenanceRequestId) {
    throw Object.assign(new Error("This chat already has a submitted request"), { status: 400 });
  }

  const userMessage = await storage.createTenantMaintenanceChatMessage({
    chatId: chat.id,
    role: "user",
    content: input.message || "See image",
    imageUrl: input.imageUrl || null,
  });

  const categories = await listOrgMaintenanceCategories(user.organizationId);
  const currentDraft = parseIntakeDraft(chat.draftJson);
  const advanced = advanceIntakeDraft({
    draft: currentDraft,
    message: input.message || "",
    imageUrl: input.imageUrl,
    categories,
  });

  const assistantMessage = await storage.createTenantMaintenanceChatMessage({
    chatId: chat.id,
    role: "assistant",
    content: advanced.reply,
  });

  await storage.updateTenantMaintenanceChat(chat.id, {
    draftJson: advanced.draft,
    status: advanced.safetyEscalated
      ? "escalated"
      : advanced.readyToConfirm
        ? "awaiting_confirm"
        : "collecting",
    title: advanced.draft.title || chat.title,
  });

  return {
    chatId: chat.id,
    userMessage,
    assistantMessage,
    draft: advanced.draft,
    readyToConfirm: advanced.readyToConfirm,
    safetyEscalated: advanced.safetyEscalated,
  };
}
