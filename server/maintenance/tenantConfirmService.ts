import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import { tenantMaintenanceConfirmations } from "@shared/schema";
import { isReadyToConfirm, parseIntakeDraft, requiredFieldsMissing } from "./intakeCollector";
import { scheduleMaintenancePipelineAfterConfirm } from "./autopilotPipeline";
import { pickPreferredTenancy } from "../tenant/tenantIvyScope";

export async function listOrgMaintenanceCategories(organizationId: string): Promise<string[]> {
  const categories = await storage.getInspectionCategories(organizationId);
  const names = categories.map((c) => c.name).filter(Boolean);
  return Array.from(new Set(names));
}

async function bridgeTenantRequestToCase(input: {
  organizationId: string;
  request: any;
  userId: string;
}) {
  if (!input.request?.id) return;
  try {
    const { ensureCaseLinkedToMaintenanceRequest } = await import(
      "../communications/maintenanceBridge"
    );
    await ensureCaseLinkedToMaintenanceRequest({
      organizationId: input.organizationId,
      maintenanceRequestId: input.request.id,
      title: input.request.title,
      description: input.request.description,
      priority: input.request.priority,
      propertyId: input.request.propertyId,
      blockId: input.request.blockId,
      reportedByUserId: input.userId,
      tenantId: input.userId,
      source: input.request.source || "tenant_portal",
      actorUserId: input.userId,
    });
  } catch (error) {
    console.error("[communications] failed to bridge tenant maintenance request", error);
  }
}

async function afterRequestCreated(input: {
  organizationId: string;
  request: any;
  userId: string;
  userRole: string;
}) {
  await bridgeTenantRequestToCase(input);

  void import("./notifyMaintenanceAdmins").then(({ notifyMaintenanceAdminsOfNewRequest }) =>
    notifyMaintenanceAdminsOfNewRequest({
      organizationId: input.request.organizationId,
      requestId: input.request.id,
      title: input.request.title,
      priority: input.request.priority,
      description: input.request.description,
      propertyId: input.request.propertyId,
      blockId: input.request.blockId,
      reportedByUserId: input.request.reportedBy,
      source: input.request.source,
    }),
  );

  void import("../messaging/service").then(({ scheduleEnsureMaintenanceDiscussion }) =>
    scheduleEnsureMaintenanceDiscussion({
      organizationId: input.request.organizationId,
      maintenanceRequestId: input.request.id,
      createdById: input.userId,
      actorRole: input.userRole || "tenant",
    }),
  );

  void import("../ivy/tenantCoordinationService").then(({ scheduleTenantCoordination }) =>
    scheduleTenantCoordination({
      organizationId: input.request.organizationId,
      maintenanceRequestId: input.request.id,
      reportedByUserId: input.userId,
    }),
  );

  void scheduleMaintenancePipelineAfterConfirm({
    organizationId: input.organizationId,
    maintenanceRequestId: input.request.id,
    reportedByUserId: input.userId,
  }).catch((error) => console.error("[maintenance-pipeline] failed", error));
}

export async function confirmTenantMaintenanceChat(input: {
  userId: string;
  chatId: string;
  submitId: string;
}) {
  const user = await storage.getUser(input.userId);
  if (!user || user.role !== "tenant" || !user.organizationId) {
    throw Object.assign(new Error("Access denied"), { status: 403 });
  }
  const chat = await storage.getMaintenanceChatById(input.chatId);
  if (!chat || chat.tenantId !== input.userId) {
    throw Object.assign(new Error("Chat not found"), { status: 404 });
  }

  if (chat.maintenanceRequestId) {
    const existing = await storage.getMaintenanceRequest(chat.maintenanceRequestId);
    if (existing) {
      await bridgeTenantRequestToCase({
        organizationId: user.organizationId,
        request: existing,
        userId: input.userId,
      });
    }
    return { request: existing, duplicate: true };
  }

  const [prior] = await db
    .select()
    .from(tenantMaintenanceConfirmations)
    .where(eq(tenantMaintenanceConfirmations.chatId, chat.id))
    .limit(1);
  if (prior) {
    const existing = await storage.getMaintenanceRequest(prior.maintenanceRequestId);
    if (existing) {
      await bridgeTenantRequestToCase({
        organizationId: user.organizationId,
        request: existing,
        userId: input.userId,
      });
    }
    return { request: existing, duplicate: true };
  }

  if (input.submitId) {
    const [bySubmit] = await db
      .select()
      .from(tenantMaintenanceConfirmations)
      .where(
        and(
          eq(tenantMaintenanceConfirmations.submitId, input.submitId),
          eq(tenantMaintenanceConfirmations.organizationId, user.organizationId),
        ),
      )
      .limit(1);
    if (bySubmit) {
      const existing = await storage.getMaintenanceRequest(bySubmit.maintenanceRequestId);
      if (existing) {
        await bridgeTenantRequestToCase({
          organizationId: user.organizationId,
          request: existing,
          userId: input.userId,
        });
      }
      return { request: existing, duplicate: true };
    }
  }

  const categories = await listOrgMaintenanceCategories(user.organizationId);
  const draft = parseIntakeDraft(chat.draftJson);
  const missing = requiredFieldsMissing(draft, categories);
  if (missing.length) {
    throw Object.assign(new Error(`Missing required fields: ${missing.join(", ")}`), { status: 400 });
  }
  if (!isReadyToConfirm(draft, categories)) {
    throw Object.assign(new Error("Please finish the summary questions before confirming"), { status: 400 });
  }
  if (draft.category && categories.length && !categories.some((c) => c.toLowerCase() === draft.category!.toLowerCase())) {
    throw Object.assign(new Error("Category is not valid for this organisation"), { status: 400 });
  }

  const tenancy = pickPreferredTenancy(await storage.getTenantAssignmentsByTenantId(input.userId));
  if (!tenancy?.propertyId) {
    throw Object.assign(new Error("No tenancy found. Contact your property manager."), { status: 400 });
  }
  if (tenancy.isActive === false) {
    throw Object.assign(new Error("Your tenancy is inactive. Contact your property manager."), { status: 400 });
  }
  const property = await storage.getProperty(tenancy.propertyId);
  if (!property) {
    throw Object.assign(new Error("Property not found for your tenancy"), { status: 400 });
  }
  if (property.organizationId !== user.organizationId) {
    throw Object.assign(new Error("Access denied: property organization mismatch"), { status: 403 });
  }

  const descriptionParts = [draft.description, draft.extraComments, draft.accessNotes].filter(Boolean);
  const request = await storage.createMaintenanceRequest({
    title: draft.title!.trim(),
    description: descriptionParts.join("\n\n") || null,
    category: draft.category || null,
    priority: draft.priority || "medium",
    status: "open",
    propertyId: property.id,
    blockId: property.blockId || tenancy.blockId || null,
    reportedBy: input.userId,
    organizationId: user.organizationId,
    photoUrls: draft.photoUrls.length ? draft.photoUrls : null,
    source: "tenant_portal",
  } as any);

  try {
    await db.insert(tenantMaintenanceConfirmations).values({
      organizationId: user.organizationId,
      chatId: chat.id,
      submitId: input.submitId || chat.id,
      maintenanceRequestId: request.id,
    });
  } catch (error: any) {
    if (String(error?.code) === "23505") {
      const existingChat = await storage.getMaintenanceChatById(chat.id);
      if (existingChat?.maintenanceRequestId) {
        const existing = await storage.getMaintenanceRequest(existingChat.maintenanceRequestId);
        if (existing) {
          await bridgeTenantRequestToCase({
            organizationId: user.organizationId,
            request: existing,
            userId: input.userId,
          });
        }
        return { request: existing, duplicate: true };
      }
    }
    throw error;
  }

  await storage.updateTenantMaintenanceChat(chat.id, {
    maintenanceRequestId: request.id,
    confirmedAt: new Date(),
    clientSubmitId: input.submitId || chat.id,
    status: draft.safetyEscalated ? "escalated" : "resolved",
    title: draft.title,
  });

  await afterRequestCreated({
    organizationId: user.organizationId,
    request,
    userId: input.userId,
    userRole: user.role || "tenant",
  });

  return { request, duplicate: false };
}
