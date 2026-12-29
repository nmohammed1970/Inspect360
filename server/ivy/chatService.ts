import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { ivyConversations, ivyMessages } from "@shared/ivySchema";
import { getChatModel } from "../aiModels";
import { loadIvyOrgContext } from "./contextLoader";
import { writeIvyAudit } from "./audit";
import {
  IVY_RESPONSE_FORMAT_RULES,
  buildCompactAskPayload,
  compactChatHistory,
  formatIvySnapshotMarkdown,
} from "./responseFormat";
import { buildPageGroundedAsk, resolvePageKey, type AskPageContext } from "./pageAsk";
import {
  evaluateAskGuardrails,
  isCheckInIntent,
  isFollowUpQuestion,
  formatGreetingReply,
  IVY_ASK_GUARDRAIL_RULES,
} from "./askGuardrails";
import { selectSourcesForReply } from "./askSources";
import {
  formatFindingAskMarkdown,
  loadFindingAskContext,
  type FindingAskInput,
} from "./findingAsk";

type OpenAIClient = {
  chat: {
    completions: {
      create: (args: any) => Promise<any>;
    };
  };
};

export async function ensureConversation(input: {
  organizationId: string;
  userId: string;
  conversationId?: string | null;
  mode?: string;
  title?: string;
}) {
  if (input.conversationId) {
    const [existing] = await db
      .select()
      .from(ivyConversations)
      .where(eq(ivyConversations.id, input.conversationId))
      .limit(1);
    if (existing && existing.organizationId === input.organizationId && existing.userId === input.userId) {
      return existing;
    }
  }
  const [created] = await db
    .insert(ivyConversations)
    .values({
      organizationId: input.organizationId,
      userId: input.userId,
      mode: input.mode || "ask",
      title: input.title || "IVY conversation",
    })
    .returning();
  return created;
}

/** A conversation belongs to one person; returns null when it is not this user's. */
export async function listConversationMessages(input: {
  conversationId: string;
  organizationId: string;
  userId: string;
}) {
  const [conversation] = await db
    .select({ id: ivyConversations.id })
    .from(ivyConversations)
    .where(
      and(
        eq(ivyConversations.id, input.conversationId),
        eq(ivyConversations.organizationId, input.organizationId),
        eq(ivyConversations.userId, input.userId),
      ),
    )
    .limit(1);
  if (!conversation) return null;
  return db
    .select()
    .from(ivyMessages)
    .where(eq(ivyMessages.conversationId, conversation.id))
    // A question and its answer can share a timestamp: the question goes first.
    .orderBy(asc(ivyMessages.createdAt), sql`case when ${ivyMessages.role} = 'user' then 0 else 1 end`);
}

type AskSourceRef = {
  type: string;
  id: string;
  label: string;
  href?: string;
  updatedAt?: string;
  propertyId?: string;
  blockId?: string;
  propertyName?: string;
  propertyHref?: string;
};

export async function persistAskTurn(input: {
  organizationId: string;
  userId: string;
  conversationId?: string | null;
  message: string;
  responseText: string;
  sources: AskSourceRef[];
  metadataJson: Record<string, unknown>;
  auditAction?: string;
}) {
  const conversation = await ensureConversation({
    organizationId: input.organizationId,
    userId: input.userId,
    conversationId: input.conversationId,
    mode: "ask",
    title: input.message.slice(0, 80),
  });

  await db.insert(ivyMessages).values({
    conversationId: conversation.id,
    organizationId: input.organizationId,
    role: "user",
    content: input.message,
    sourcesJson: [],
  });

  await db.insert(ivyMessages).values({
    conversationId: conversation.id,
    organizationId: input.organizationId,
    role: "assistant",
    content: input.responseText,
    sourcesJson: input.sources,
    metadataJson: input.metadataJson,
  });

  // Keeps the history list in "last used" order.
  await db
    .update(ivyConversations)
    .set({ updatedAt: new Date() })
    .where(eq(ivyConversations.id, conversation.id));

  await writeIvyAudit({
    organizationId: input.organizationId,
    actorType: "user",
    actorId: input.userId,
    action: input.auditAction || "ivy.ask",
    entityType: "ivy_conversation",
    entityId: conversation.id,
    rationale: input.message.slice(0, 500),
  });

  return conversation;
}

/** The question names one of this organisation's properties, blocks or tenants. */
async function namesOwnRecord(organizationId: string, message: string): Promise<boolean> {
  const { storage } = await import("../storage");
  const { findNamedTargets } = await import("./askFocus");
  const [properties, blocks, tenants] = await Promise.all([
    storage.getPropertiesByOrganization(organizationId),
    storage.getBlocksByOrganization(organizationId),
    storage.getTenantAssignmentsByOrganization(organizationId),
  ]);
  return findNamedTargets(message, { properties, blocks, tenants }).length > 0;
}

/** Start of the period a "what changed since…" question refers to. */
export function changesSince(message: string, now = new Date()): Date | undefined {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const back = (days: number) => new Date(start.getTime() - days * 24 * 60 * 60 * 1000);
  if (/\byesterday|last night\b/i.test(message)) return back(1);
  if (/\btoday|this morning\b/i.test(message)) return start;
  if (/\bweek\b/i.test(message)) return back(7);
  if (/\bmonth\b/i.test(message)) return back(30);
  return undefined;
}

export async function runIvyAsk(input: {
  organizationId: string;
  userId: string;
  message: string;
  conversationId?: string | null;
  history?: Array<{ role: string; content: string }>;
  openai: OpenAIClient | null;
  page?: AskPageContext | null;
  viewerRole?: string | null;
  finding?: FindingAskInput | null;
}) {
  let guard = evaluateAskGuardrails(input.message, input.page?.contextType);
  if (
    !guard.allowed &&
    guard.reason === "out_of_scope" &&
    ((input.history?.length && isFollowUpQuestion(input.message)) ||
      (await namesOwnRecord(input.organizationId, input.message)))
  ) {
    guard = { allowed: true, reason: "own_record_or_follow_up" };
  }

  // Strict refuse before loading org DATA / calling the model
  if (!guard.allowed) {
    const conversation = await persistAskTurn({
      organizationId: input.organizationId,
      userId: input.userId,
      conversationId: input.conversationId,
      message: input.message,
      responseText: guard.refusal,
      sources: [],
      metadataJson: {
        guardrail: guard.reason,
        refused: true,
        pageLabel: input.page?.pageLabel || null,
        location: input.page?.location || null,
      },
      auditAction: "ivy.ask.refused",
    });

    return {
      conversationId: conversation.id,
      response: guard.refusal,
      sources: [],
      snapshotAt: new Date().toISOString(),
      summary: null,
      gaps: ["Question refused by IVY Ask guardrails"],
      refused: true,
      refuseReason: guard.reason,
    };
  }

  // Greetings / thanks — friendly reply, no org load required
  if (guard.directReply) {
    const reply =
      guard.reason === "greeting" || guard.reason === "ack"
        ? formatGreetingReply(input.page?.pageLabel)
        : guard.directReply;
    const conversation = await persistAskTurn({
      organizationId: input.organizationId,
      userId: input.userId,
      conversationId: input.conversationId,
      message: input.message,
      responseText: reply,
      sources: [],
      metadataJson: {
        guardrail: guard.reason,
        refused: false,
        pageLabel: input.page?.pageLabel || null,
        location: input.page?.location || null,
      },
      auditAction: "ivy.ask.greeting",
    });

    return {
      conversationId: conversation.id,
      response: reply,
      sources: [],
      snapshotAt: null,
      summary: null,
      gaps: [],
      refused: false,
      refuseReason: null,
    };
  }

  const { planAskRetrieval, findAmbiguousEntities, topicSlices, CHECK_IN_PLAN, BRIEFING_ANSWER_RULES, CHECK_IN_ALWAYS_ANSWER } = await import("./askPlan");
  const asked = planAskRetrieval(input.message);
  // "Any updates?" names no topic, so it gets the briefing and not a guess at one.
  const checkIn = isCheckInIntent(input.message) && ["general", "overview", "what_changed"].includes(asked.intent);
  const plan = checkIn ? CHECK_IN_PLAN : asked;
  const briefing = plan.intent === "check_in" || plan.intent === "what_changed";

  const context = await loadIvyOrgContext(input.organizationId, {
    viewerRole: input.viewerRole,
    focus: { message: input.message, location: input.page?.location },
    // A plain "what's new?" looks back a week, so a Monday question still covers Friday.
    changedSince: briefing ? changesSince(input.message) || changesSince("week") : undefined,
  });
  const focus = context.focus;

  const ambiguous = findAmbiguousEntities(input.message, [
    ...context.propertiesList.map((p) => ({
      id: String(p.id),
      name: String(p.name || ""),
      kind: "property" as const,
    })),
    ...context.blocksList.map((b) => ({
      id: String(b.id),
      name: String(b.name || ""),
      kind: "block" as const,
    })),
    ...context.tenantsList.map((t) => ({
      id: String(t.id),
      name: String(t.name || ""),
      kind: "tenant" as const,
    })),
  ]);

  const findingContext = input.finding
    ? await loadFindingAskContext(input.organizationId, input.finding)
    : null;

  if (!findingContext && !focus && plan.clarifyIfAmbiguous && ambiguous.length > 0) {
    const clarify = ambiguous
      .map(
        (a) =>
          `“${a.query}” matches ${a.matches.length} ${a.kind}s: ${a.matches
            .map((m) => m.name)
            .join(", ")}. Which one?`,
      )
      .join("\n");
    const conversation = await persistAskTurn({
      organizationId: input.organizationId,
      userId: input.userId,
      conversationId: input.conversationId,
      message: input.message,
      responseText: `I need a clarification before answering:\n\n${clarify}`,
      sources: [],
      metadataJson: {
        askPlan: plan,
        ambiguous,
        refused: false,
        clarification: true,
      },
      auditAction: "ivy.ask.clarify",
    });
    return {
      conversationId: conversation.id,
      response: `I need a clarification before answering:\n\n${clarify}`,
      sources: [],
      snapshotAt: context.snapshotAt,
      summary: context.summary,
      gaps: context.gaps,
      refused: false,
      refuseReason: null,
      askPlan: plan,
      ambiguous,
    };
  }

  const orgData = {
    // With the record itself at hand, the organisation-wide lists only need a taste.
    ...buildCompactAskPayload(context, focus?.records.length ? 2 : 4, {
      slices: [...plan.slices, ...topicSlices(input.message)],
      limit: focus?.records.length ? 4 : 15,
    }),
    askPlan: plan,
    gaps: context.gaps,
    missingData: context.gaps,
    recentChanges: context.recentChanges || undefined,
    evidenceNote:
      "Keep recommendations separate from facts. updatedAt is only when a record was last saved.",
  };
  const orgFallback = formatIvySnapshotMarkdown(context);

  const grounded = await buildPageGroundedAsk({
    organizationId: input.organizationId,
    page: input.page || {},
    message: input.message,
    orgData,
    orgFallbackMarkdown: orgFallback,
    orgSnapshotAt: context.snapshotAt,
  });
  const findingFallback = findingContext ? formatFindingAskMarkdown(findingContext) : null;
  const askData = findingContext
    ? { finding: findingContext, page: grounded.data }
    : grounded.data;
  const findingExtra = findingContext
    ? `The user asked about one attention item. Use DATA.finding first.
Explain why this item is on the upcoming/attention list from DATA.finding.whyUpcoming and DATA.finding.alert.
State the current status from DATA.finding.record.
Then say what should be done next from DATA.finding.nextStep.
Do not say you cannot verify the alert when DATA.finding.alert or DATA.finding.record is present.`
    : "";

  const focusRules = focus?.records.length
    ? `The focus records hold everything on file for ${focus.records.map((r) => r.name).join(", ")}${focus.from === "page" ? " (open on screen: use them for \"this\", \"here\" or \"it\")" : ""}. Answer from them first; "none" is only true if their list or count is empty.`
    : focus?.candidates.length
      ? "Several records match the name used (nameMatches). Answer for each if that is short, then ask which one is meant."
      : "";

  let responseText: string;

  // Attention-card Ask: answer from the loaded alert and live record.
  if (findingFallback) {
    responseText = findingFallback;
  } else if (grounded.preferDeterministicExplain || !input.openai) {
    responseText = grounded.fallbackMarkdown;
    if (context.gaps.length) {
      responseText += `\n\n### Missing / unavailable data\n${context.gaps.map((g) => `- ${g}`).join("\n")}`;
    }
  } else {
    const systemPrompt = `IVY (AI) for Inspect360 ops. Use ONLY DATA. Never invent figures.
Retrieval plan: ${plan.label} (${plan.intent}). Prefer slices: ${plan.slices.join(", ")}.
Today is ${new Date().toISOString().slice(0, 10)}.
You have organisation knowledge for: properties/blocks, tenants, inspections, compliance, maintenance/work orders, finance/rent arrears (role-gated), communications inbox, tasks/decisions, documents, quotes awaiting approval, and organisation staff/teams (read-only).
${IVY_ASK_GUARDRAIL_RULES}
IMPORTANT: unit === property in Inspect360. Questions about vacant/occupied units are about vacant/occupied properties (same count). Do not treat them as different entities.
Do not invent team invites, outbound SMS, or rent ledger writes — those stay gated.
Call out gaps/missing-data from DATA.gaps explicitly.
Totals come from summary, never from counting a list. Lists show only the most pressing rows, so never say a record or document does not exist because it is missing from a list.
${focusRules}
${briefing && !findingContext ? BRIEFING_ANSWER_RULES : ""}
${checkIn && !findingContext ? CHECK_IN_ALWAYS_ANSWER : ""}
${findingExtra}
${grounded.systemExtra}
${IVY_RESPONSE_FORMAT_RULES}
DATA:${JSON.stringify(askData)}`;
    const history = compactChatHistory(input.history, { maxMessages: 4, maxChars: 400 });
    try {
      const completion = await input.openai.chat.completions.create({
        model: getChatModel(),
        messages: [
          { role: "system", content: systemPrompt },
          ...history.map((m) => ({ role: m.role, content: m.content })),
          { role: "user", content: String(input.message).slice(0, 800) },
        ],
        max_completion_tokens: 450,
        temperature: 0.2,
      });
      responseText =
        completion.choices[0]?.message?.content?.trim() || findingFallback || grounded.fallbackMarkdown;
      try {
        const { recordCostEvent } = await import("../billing/costEvents");
        const usage = completion.usage || {};
        await recordCostEvent({
          organizationId: input.organizationId,
          workflowType: "ask",
          model: getChatModel(),
          inputTokens: usage.prompt_tokens || usage.input_tokens || 0,
          outputTokens: usage.completion_tokens || usage.output_tokens || 0,
          outcome: "ok",
        });
      } catch {
        /* cost ledger is internal and non-fatal */
      }
    } catch (error: any) {
      responseText = findingFallback || grounded.fallbackMarkdown;
      if (error?.code === "AI_LIMIT_REACHED") responseText = `${error.message}\n\n${responseText}`;
    }
  }

  const pageKey = resolvePageKey(input.page || {});
  const sources = findingContext?.source
    ? [findingContext.source]
    : selectSourcesForReply({
        message: input.message,
        pageKey,
        reply: responseText,
        sources: context.sources,
        focusSources: focus?.sources,
        ambiguous: !!focus?.candidates.length,
        preferDeterministicExplain: grounded.preferDeterministicExplain,
      });
  const conversation = await persistAskTurn({
    organizationId: input.organizationId,
    userId: input.userId,
    conversationId: input.conversationId,
    message: input.message,
    responseText,
    sources,
    metadataJson: {
      snapshotAt: sources.length ? context.snapshotAt : null,
      summary: context.summary,
      pageLabel: input.page?.pageLabel || null,
      location: input.page?.location || null,
      guardrail: guard.reason,
      refused: false,
      askPlan: plan,
      gaps: context.gaps,
    },
  });

  return {
    conversationId: conversation.id,
    response: responseText,
    sources,
    snapshotAt: sources.length ? context.snapshotAt : null,
    summary: context.summary,
    gaps: context.gaps,
    refused: false,
    refuseReason: null,
    askPlan: plan,
  };
}
