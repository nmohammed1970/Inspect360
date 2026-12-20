import { eq } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import { ivyConversations } from "@shared/ivySchema";
import { ensureConversation, persistAskTurn } from "./chatService";
import { listOrgMaintenanceCategories } from "../maintenance/tenantConfirmService";
import { isReadyToConfirm, requiredFieldsMissing } from "../maintenance/intakeCollector";
import {
  OPERATOR_MAINTENANCE_ROLES,
  continueOperatorMaintenanceIntake,
  displayOperatorMaintenanceMessage,
  isOperatorMaintenanceLogIntent,
  operatorMaintenanceUiState,
  operatorWantsMaintenanceLogged,
  parseOperatorMaintenanceIntake,
  startOperatorMaintenanceIntake,
  type OperatorMaintenanceIntake,
} from "./operatorIvyMaintenance";
import type { OperatorPropertyOption } from "./operatorPropertyMatch";

async function loadOrgProperties(organizationId: string): Promise<OperatorPropertyOption[]> {
  const [properties, blocks] = await Promise.all([
    storage.getPropertiesByOrganization(organizationId),
    storage.getBlocksByOrganization(organizationId),
  ]);
  const blockNames = new Map(blocks.map((block) => [block.id, block.name]));
  return properties.map((property) => ({
    id: property.id,
    name: property.name,
    address: property.address,
    blockId: property.blockId,
    blockName: property.blockId ? blockNames.get(property.blockId) || null : null,
  }));
}

async function saveIntake(conversationId: string, intake: OperatorMaintenanceIntake) {
  await db
    .update(ivyConversations)
    .set({
      maintenanceIntakeJson: intake as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .where(eq(ivyConversations.id, conversationId));
}

async function createOperatorMaintenanceRequest(input: {
  organizationId: string;
  userId: string;
  userRole: string;
  intake: OperatorMaintenanceIntake;
}) {
  const categories = await listOrgMaintenanceCategories(input.organizationId);
  const missing = requiredFieldsMissing(input.intake.draft, categories);
  if (missing.length) {
    throw Object.assign(new Error(`Missing required fields: ${missing.join(", ")}`), { status: 400 });
  }
  if (!isReadyToConfirm(input.intake.draft, categories)) {
    throw Object.assign(new Error("Please finish the summary questions before confirming"), { status: 400 });
  }
  if (!input.intake.propertyId) {
    throw Object.assign(new Error("A matching property is required"), { status: 400 });
  }
  const property = await storage.getProperty(input.intake.propertyId);
  if (!property || property.organizationId !== input.organizationId) {
    throw Object.assign(new Error("Property not found in this organisation"), { status: 400 });
  }

  const descriptionParts = [
    input.intake.draft.description,
    input.intake.draft.extraComments,
    input.intake.draft.accessNotes,
  ].filter(Boolean);

  const request = await storage.createMaintenanceRequest({
    title: input.intake.draft.title!.trim(),
    description: descriptionParts.join("\n\n") || null,
    category: input.intake.draft.category || null,
    priority: input.intake.draft.priority || "medium",
    status: "open",
    propertyId: property.id,
    blockId: property.blockId || input.intake.blockId || null,
    reportedBy: input.userId,
    organizationId: input.organizationId,
    photoUrls: input.intake.draft.photoUrls.length ? input.intake.draft.photoUrls : null,
    source: "ivy",
  } as any);

  void import("../maintenance/notifyMaintenanceAdmins").then(({ notifyMaintenanceAdminsOfNewRequest }) =>
    notifyMaintenanceAdminsOfNewRequest({
      organizationId: request.organizationId,
      requestId: request.id,
      title: request.title,
      priority: request.priority,
      description: request.description,
      propertyId: request.propertyId,
      blockId: request.blockId,
      reportedByUserId: request.reportedBy,
      source: request.source,
    }),
  );
  void import("../messaging/service").then(({ scheduleEnsureMaintenanceDiscussion }) =>
    scheduleEnsureMaintenanceDiscussion({
      organizationId: request.organizationId,
      maintenanceRequestId: request.id,
      createdById: input.userId,
      actorRole: input.userRole,
    }),
  );
  void import("../communications/maintenanceBridge").then(({ scheduleMaintenanceCaseBridge }) =>
    scheduleMaintenanceCaseBridge({
      organizationId: request.organizationId,
      maintenanceRequestId: request.id,
      title: request.title,
      description: request.description,
      priority: request.priority,
      propertyId: request.propertyId,
      blockId: request.blockId,
      reportedByUserId: request.reportedBy,
      source: request.source,
    }),
  );

  return request;
}

export async function handleOperatorIvyMaintenanceChat(input: {
  organizationId: string;
  userId: string;
  role?: string | null;
  conversationId?: string | null;
  message: string;
  imageUrl?: string | null;
  contextType?: string | null;
  contextId?: string | null;
}): Promise<{
  handled: boolean;
  conversationId?: string;
  response?: string;
  maintenanceIntake?: ReturnType<typeof operatorMaintenanceUiState>;
  sources?: Array<{ type: string; id: string; label: string; href?: string }>;
}> {
  const message = (input.message || "").trim();
  let conversation =
    input.conversationId
      ? (
          await db
            .select()
            .from(ivyConversations)
            .where(eq(ivyConversations.id, input.conversationId))
            .limit(1)
        )[0]
      : undefined;
  if (
    conversation &&
    (conversation.organizationId !== input.organizationId || conversation.userId !== input.userId)
  ) {
    conversation = undefined;
  }
  const current = parseOperatorMaintenanceIntake(conversation?.maintenanceIntakeJson);
  const active = current.status === "intake" || current.status === "awaiting_confirm";
  const starting =
    !active &&
    (isOperatorMaintenanceLogIntent(message) ||
      (current.status === "submitted" && operatorWantsMaintenanceLogged(message)));

  if (!active && !starting) {
    return { handled: false, conversationId: conversation?.id };
  }

  if (!OPERATOR_MAINTENANCE_ROLES.has(String(input.role || ""))) {
    const reply =
      "Maintenance logging through IVY is available to owners, clerks, and maintenance admins.";
    if (conversation) {
      await persistAskTurn({
        organizationId: input.organizationId,
        userId: input.userId,
        conversationId: conversation.id,
        message: message || "Maintenance",
        responseText: reply,
        sources: [],
        metadataJson: { operatorMaintenance: true, refused: true },
        auditAction: "ivy.operator.maintenance.denied",
      });
    }
    return {
      handled: true,
      conversationId: conversation?.id,
      response: reply,
      maintenanceIntake: operatorMaintenanceUiState(current),
    };
  }

  if (!conversation) {
    conversation = await ensureConversation({
      organizationId: input.organizationId,
      userId: input.userId,
      conversationId: input.conversationId,
      mode: "ask",
      title: message.slice(0, 80) || "Maintenance",
    });
  }

  const [properties, categories] = await Promise.all([
    loadOrgProperties(input.organizationId),
    listOrgMaintenanceCategories(input.organizationId),
  ]);

  if (!properties.length) {
    const reply = "I cannot log a maintenance request because this organisation has no properties yet.";
    await persistAskTurn({
      organizationId: input.organizationId,
      userId: input.userId,
      conversationId: conversation.id,
      message: message || "Maintenance",
      responseText: reply,
      sources: [],
      metadataJson: { operatorMaintenance: true },
    });
    return { handled: true, conversationId: conversation.id, response: reply };
  }

  const wantsConfirm =
    current.status === "awaiting_confirm" &&
    /^(yes|yeah|yep|yup|ok|okay|please|sure|do it|log it|add it|submit|confirm)\b/i.test(message);

  if (wantsConfirm) {
    try {
      if (input.imageUrl) {
        current.draft = {
          ...current.draft,
          photoUrls: Array.from(new Set([...current.draft.photoUrls, input.imageUrl])),
          photosAsked: true,
        };
      }
      if (current.requestId) {
        const existing = await storage.getMaintenanceRequest(current.requestId);
        if (existing) {
          const submitted = { ...current, status: "submitted" as const, requestId: existing.id };
          await saveIntake(conversation.id, submitted);
          const reply = `This maintenance request is already logged for ${current.propertyName || "the selected property"}.`;
          await persistAskTurn({
            organizationId: input.organizationId,
            userId: input.userId,
            conversationId: conversation.id,
            message,
            responseText: reply,
            sources: [{ type: "maintenance", id: existing.id, label: existing.title, href: `/maintenance/${existing.id}` }],
            metadataJson: { operatorMaintenance: true, requestId: existing.id },
          });
          return {
            handled: true,
            conversationId: conversation.id,
            response: reply,
            maintenanceIntake: operatorMaintenanceUiState(submitted),
            sources: [{ type: "maintenance", id: existing.id, label: existing.title, href: `/maintenance/${existing.id}` }],
          };
        }
      }

      const request = await createOperatorMaintenanceRequest({
        organizationId: input.organizationId,
        userId: input.userId,
        userRole: String(input.role || "owner"),
        intake: current,
      });
      const submitted: OperatorMaintenanceIntake = {
        ...current,
        status: "submitted",
        requestId: request.id,
        pendingField: null,
      };
      await saveIntake(conversation.id, submitted);
      const reply = `Maintenance request logged for ${current.propertyName}. The maintenance team can see it now.`;
      const sources = [
        {
          type: "maintenance",
          id: request.id,
          label: request.title,
          href: `/maintenance/${request.id}`,
        },
      ];
      await persistAskTurn({
        organizationId: input.organizationId,
        userId: input.userId,
        conversationId: conversation.id,
        message,
        responseText: reply,
        sources,
        metadataJson: { operatorMaintenance: true, requestId: request.id },
        auditAction: "ivy.operator.maintenance.created",
      });
      return {
        handled: true,
        conversationId: conversation.id,
        response: reply,
        maintenanceIntake: operatorMaintenanceUiState(submitted),
        sources,
      };
    } catch (error: any) {
      const reply = error?.message || "I could not create the maintenance request. Please try again.";
      await persistAskTurn({
        organizationId: input.organizationId,
        userId: input.userId,
        conversationId: conversation.id,
        message,
        responseText: reply,
        sources: [],
        metadataJson: { operatorMaintenance: true },
      });
      return {
        handled: true,
        conversationId: conversation.id,
        response: reply,
        maintenanceIntake: operatorMaintenanceUiState(current),
      };
    }
  }

  const next = starting
    ? startOperatorMaintenanceIntake({
        message,
        categories,
        properties,
        contextPropertyId: input.contextType === "property" ? input.contextId : null,
      })
    : continueOperatorMaintenanceIntake({
        intake: current,
        message,
        imageUrl: input.imageUrl,
        categories,
        properties,
      });

  await saveIntake(conversation.id, next.intake);
  await persistAskTurn({
    organizationId: input.organizationId,
    userId: input.userId,
    conversationId: conversation.id,
    message: displayOperatorMaintenanceMessage(message || "Maintenance photo", {
      propertyName: next.intake.propertyName,
      needsProperty: operatorMaintenanceUiState(next.intake).needsProperty,
    }),
    responseText: next.reply,
    sources: next.intake.propertyId
      ? [
          {
            type: "property",
            id: next.intake.propertyId,
            label: next.intake.propertyName || "Property",
            href: `/properties/${next.intake.propertyId}`,
          },
        ]
      : [],
    metadataJson: {
      operatorMaintenance: true,
      maintenanceIntake: operatorMaintenanceUiState(next.intake),
    },
    auditAction: "ivy.operator.maintenance.intake",
  });

  return {
    handled: true,
    conversationId: conversation.id,
    response: next.reply,
    maintenanceIntake: operatorMaintenanceUiState(next.intake),
  };
}

export async function listOperatorMaintenanceProperties(organizationId: string) {
  return loadOrgProperties(organizationId);
}
