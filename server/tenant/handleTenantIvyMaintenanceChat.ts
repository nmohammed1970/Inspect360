import OpenAI from "openai";
import { storage } from "../storage";
import { getChatModel, wrapOpenAIClient } from "../aiModels";
import { detectSafetyKeywords } from "../communications/ai";
import { parseIntakeDraft } from "../maintenance/intakeCollector";
import { confirmTenantMaintenanceChat, listOrgMaintenanceCategories } from "../maintenance/tenantConfirmService";
import { pickPreferredTenancy } from "./tenantIvyScope";
import {
  IVY_MAINTENANCE_DECLINED,
  buildSuggestionReply,
  continueIntake,
  detectTenantMaintenanceIssue,
  isMaintenanceStatusQuestion,
  seedIntakeFromIssue,
  startIntakeReply,
  tenantDeclinesMaintenanceLog,
  tenantWantsMaintenanceLogged,
} from "./tenantIvyMaintenance";

function getOpenAI(): OpenAI {
  if (!process.env.AI_INTEGRATIONS_OPENAI_BASE_URL || !process.env.AI_INTEGRATIONS_OPENAI_API_KEY) {
    throw new Error("OpenAI integration not configured. Please set up the AI Integrations.");
  }
  return wrapOpenAIClient(new OpenAI({
    baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
    apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
  }));
}

async function generateDiySuggestions(issue: string): Promise<string> {
  const safety = detectSafetyKeywords(issue);
  const safetyLead = safety.length
    ? "This may be a safety issue. If there is gas, smoke, flooding, or exposed wiring, leave the area if needed and seek urgent help.\n\n"
    : "";
  try {
    const completion = await getOpenAI().chat.completions.create({
      model: getChatModel(),
      max_tokens: 450,
      temperature: 0.4,
      messages: [
        {
          role: "system",
          content:
            "You are IVY helping a tenant with a maintenance problem at their own home. Give short practical DIY or safe first steps, then say when a professional is needed. Do not ask for the property name, address, or block. Do not mention other properties.",
        },
        { role: "user", content: issue },
      ],
    });
    const text = completion.choices[0]?.message?.content?.trim();
    return `${safetyLead}${text || "Try the safe checks you can do yourself, and stop if the issue gets worse."}`;
  } catch (error) {
    console.error("[Tenant IVY] DIY suggestion failed:", error);
    return `${safetyLead}I can help you log this for the maintenance team if the issue continues.`;
  }
}

async function resolveTenantProperty(userId: string) {
  const assignments = await storage.getTenantAssignmentsByTenantId(userId);
  const tenancy = pickPreferredTenancy(assignments);
  if (!tenancy?.propertyId) return null;
  const property = await storage.getProperty(tenancy.propertyId);
  if (!property) return null;
  return {
    tenancy,
    property,
    blockId: property.blockId || tenancy.blockId || null,
  };
}

async function ensureMaintenanceChat(input: {
  conversation: any;
  userId: string;
  organizationId: string;
  propertyId: string;
  issue: string;
  draft: unknown;
}) {
  if (input.conversation.ivyMaintenanceChatId) {
    const existing = await storage.getMaintenanceChatById(input.conversation.ivyMaintenanceChatId);
    if (existing && !existing.maintenanceRequestId && existing.status !== "resolved") return existing;
  }
  return storage.createTenantMaintenanceChat({
    tenantId: input.userId,
    organizationId: input.organizationId,
    propertyId: input.propertyId,
    title: input.issue.substring(0, 50) || "Maintenance issue",
    status: "collecting",
    draftJson: input.draft,
  });
}

export async function handleTenantIvyMaintenanceChat(input: {
  user: { id: string; role?: string | null; organizationId?: string | null };
  conversation: any;
  content: string;
  imageUrl?: string | null;
}): Promise<{ handled: boolean; reply?: string }> {
  if (input.user.role !== "tenant" || !input.user.organizationId) {
    return { handled: false };
  }

  const content = (input.content || "").trim();
  const status = (input.conversation.ivyMaintenanceStatus || "idle") as string;
  const categories = await listOrgMaintenanceCategories(input.user.organizationId);

  if (status === "intake" || status === "awaiting_confirm") {
    const draft = parseIntakeDraft(input.conversation.ivyIntakeDraft);
    const wantsConfirm =
      status === "awaiting_confirm" &&
      (tenantWantsMaintenanceLogged(content) || /^(confirm|submit)$/i.test(content));
    if (wantsConfirm && input.conversation.ivyMaintenanceChatId) {
      try {
        if (input.imageUrl) {
          const nextDraft = {
            ...draft,
            photoUrls: Array.from(new Set([...draft.photoUrls, input.imageUrl])),
            photosAsked: true,
          };
          if (input.conversation.ivyMaintenanceChatId) {
            await storage.updateTenantMaintenanceChat(input.conversation.ivyMaintenanceChatId, {
              draftJson: nextDraft,
            });
          }
          await storage.updateChatConversation(input.conversation.id, {
            ivyIntakeDraft: nextDraft,
          });
        }
        const result = await confirmTenantMaintenanceChat({
          userId: input.user.id,
          chatId: input.conversation.ivyMaintenanceChatId,
          submitId: `${input.conversation.id}:${input.conversation.ivyMaintenanceChatId}`,
        });
        if (result.request?.id && input.conversation.ivySuggestedFixes) {
          await storage.updateMaintenanceRequest(result.request.id, {
            aiSuggestedFixes: input.conversation.ivySuggestedFixes,
          });
        }
        await storage.updateChatConversation(input.conversation.id, {
          ivyMaintenanceStatus: "submitted",
          ivyMaintenanceRequestId: result.request?.id || null,
        });
        return {
          handled: true,
          reply: result.request
            ? `Your maintenance request has been logged for your assigned property${result.request.blockId ? " and block" : ""}. The maintenance team can see it now.`
            : "I could not create the maintenance request. Please try again.",
        };
      } catch (error: any) {
        return {
          handled: true,
          reply: error?.message || "I could not create the maintenance request. Please finish the remaining details and try again.",
        };
      }
    }

    const advanced = continueIntake({
      draft,
      message: content,
      imageUrl: input.imageUrl,
      categories,
    });
    if (input.conversation.ivyMaintenanceChatId) {
      await storage.updateTenantMaintenanceChat(input.conversation.ivyMaintenanceChatId, {
        draftJson: advanced.draft,
        status: advanced.readyToConfirm ? "awaiting_confirm" : "collecting",
        title: advanced.draft.title || input.conversation.ivyMaintenanceIssue,
      });
    }
    await storage.updateChatConversation(input.conversation.id, {
      ivyIntakeDraft: advanced.draft,
      ivyMaintenanceStatus: advanced.readyToConfirm ? "awaiting_confirm" : "intake",
    });
    return { handled: true, reply: advanced.reply };
  }

  if (status === "offering") {
    if (tenantDeclinesMaintenanceLog(content)) {
      await storage.updateChatConversation(input.conversation.id, {
        ivyMaintenanceStatus: "declined",
      });
      return { handled: true, reply: IVY_MAINTENANCE_DECLINED };
    }
    if (tenantWantsMaintenanceLogged(content)) {
      const resolved = await resolveTenantProperty(input.user.id);
      if (!resolved) {
        return {
          handled: true,
          reply: "I cannot log a maintenance request because no assigned property is on file. Please contact your property manager.",
        };
      }
      const issue = input.conversation.ivyMaintenanceIssue || content;
      const draft = seedIntakeFromIssue(issue, categories);
      const started = startIntakeReply(draft, categories);
      const chat = await ensureMaintenanceChat({
        conversation: input.conversation,
        userId: input.user.id,
        organizationId: input.user.organizationId,
        propertyId: resolved.property.id,
        issue,
        draft: started.draft,
      });
      await storage.updateTenantMaintenanceChat(chat.id, {
        draftJson: started.draft,
        status: started.readyToConfirm ? "awaiting_confirm" : "collecting",
      });
      await storage.updateChatConversation(input.conversation.id, {
        ivyMaintenanceStatus: started.readyToConfirm ? "awaiting_confirm" : "intake",
        ivyIntakeDraft: started.draft,
        ivyMaintenanceChatId: chat.id,
      });
      return { handled: true, reply: started.reply };
    }
    return { handled: false };
  }

  if (!content && !input.imageUrl) return { handled: false };
  if (isMaintenanceStatusQuestion(content)) return { handled: false };

  const explicitLog = tenantWantsMaintenanceLogged(content) && detectTenantMaintenanceIssue(content);
  if (!detectTenantMaintenanceIssue(content) && !explicitLog) {
    if (tenantWantsMaintenanceLogged(content) && /\bmaintenance\b/i.test(content)) {
      const resolved = await resolveTenantProperty(input.user.id);
      if (!resolved) {
        return {
          handled: true,
          reply: "I cannot log a maintenance request because no assigned property is on file. Please contact your property manager.",
        };
      }
      const draft = seedIntakeFromIssue(content, categories);
      const started = startIntakeReply(
        { ...draft, title: undefined, description: undefined, pendingField: "title" },
        categories,
      );
      const chat = await ensureMaintenanceChat({
        conversation: input.conversation,
        userId: input.user.id,
        organizationId: input.user.organizationId,
        propertyId: resolved.property.id,
        issue: content,
        draft: started.draft,
      });
      await storage.updateChatConversation(input.conversation.id, {
        ivyMaintenanceStatus: "intake",
        ivyMaintenanceIssue: content,
        ivyIntakeDraft: started.draft,
        ivyMaintenanceChatId: chat.id,
      });
      return { handled: true, reply: started.reply };
    }
    return { handled: false };
  }

  const issue = content || "Maintenance issue from photo";
  const suggestions = await generateDiySuggestions(issue);
  if (explicitLog) {
    const resolved = await resolveTenantProperty(input.user.id);
    if (!resolved) {
      return {
        handled: true,
        reply: `${suggestions}\n\nI cannot log a maintenance request because no assigned property is on file.`,
      };
    }
    const draft = seedIntakeFromIssue(issue, categories);
    const started = startIntakeReply(draft, categories);
    const chat = await ensureMaintenanceChat({
      conversation: input.conversation,
      userId: input.user.id,
      organizationId: input.user.organizationId,
      propertyId: resolved.property.id,
      issue,
      draft: started.draft,
    });
    await storage.updateChatConversation(input.conversation.id, {
      ivyMaintenanceStatus: started.readyToConfirm ? "awaiting_confirm" : "intake",
      ivyMaintenanceIssue: issue,
      ivySuggestedFixes: suggestions,
      ivyIntakeDraft: started.draft,
      ivyMaintenanceChatId: chat.id,
    });
    return { handled: true, reply: `${suggestions}\n\n${started.reply}` };
  }

  await storage.updateChatConversation(input.conversation.id, {
    ivyMaintenanceStatus: "offering",
    ivyMaintenanceIssue: issue,
    ivySuggestedFixes: suggestions,
  });
  return { handled: true, reply: buildSuggestionReply(suggestions) };
}
