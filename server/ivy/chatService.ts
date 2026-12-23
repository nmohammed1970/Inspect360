import { eq } from "drizzle-orm";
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
  formatGreetingReply,
  IVY_ASK_GUARDRAIL_RULES,
} from "./askGuardrails";
import { selectRelevantAskSources } from "./askSources";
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

export async function listConversationMessages(conversationId: string, organizationId: string) {
  const rows = await db.select().from(ivyMessages).where(eq(ivyMessages.conversationId, conversationId));
  return rows.filter((r) => r.organizationId === organizationId);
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
  const guard = evaluateAskGuardrails(input.message, input.page?.contextType);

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

  const { planAskRetrieval, findAmbiguousEntities } = await import("./askPlan");
  const plan = planAskRetrieval(input.message);

  const context = await loadIvyOrgContext(input.organizationId, {
    viewerRole: input.viewerRole,
  });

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

  if (!findingContext && plan.clarifyIfAmbiguous && ambiguous.length > 0) {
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

  let changeDigestBlock: Record<string, unknown> | null = null;
  if (plan.includeChangeDigest) {
    try {
      const { buildChangeDigest } = await import("./retrieval/changeDigest");
      changeDigestBlock = (await buildChangeDigest(input.organizationId)) as unknown as Record<
        string,
        unknown
      >;
    } catch {
      changeDigestBlock = null;
    }
  }

  const orgData = {
    ...buildCompactAskPayload(context, 5),
    askPlan: plan,
    gaps: context.gaps,
    missingData: context.gaps,
    changeDigest: changeDigestBlock,
    quotesAwaiting: context.quotesAwaitingList.slice(0, 5),
    delayedMaintenance: context.delayedMaintenanceList.slice(0, 5),
    awaitingResponse: context.awaitingResponseList.slice(0, 5),
    evidenceNote:
      "Recommendations are labelled separately from facts. Source timestamps are on evidence refs (updatedAt).",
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
Label recommendations as [Recommendation] vs facts as [Fact]. Include source updatedAt when present.
You have organisation knowledge for: properties/blocks, tenants, inspections, compliance, maintenance/work orders, finance/rent arrears (role-gated), communications inbox, tasks/decisions, documents, quotes awaiting approval, and organisation staff/teams (read-only).
${IVY_ASK_GUARDRAIL_RULES}
IMPORTANT: unit === property in Inspect360. Questions about vacant/occupied units are about vacant/occupied properties (same count). Do not treat them as different entities.
Do not invent team invites, outbound SMS, or rent ledger writes — those stay gated.
Call out gaps/missing-data from DATA.gaps explicitly.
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
        const { recordIvyCost } = await import("../billing/managedUnitService");
        const usage = completion.usage || {};
        await recordIvyCost({
          organizationId: input.organizationId,
          workflowType: "ask",
          model: getChatModel(),
          inputTokens: usage.prompt_tokens || usage.input_tokens || 0,
          outputTokens: usage.completion_tokens || usage.output_tokens || 0,
          estimatedCostMinor: 0,
          outcome: "ok",
        });
      } catch {
        /* cost ledger is internal and non-fatal */
      }
    } catch {
      responseText = findingFallback || grounded.fallbackMarkdown;
    }
  }

  const pageKey = resolvePageKey(input.page || {});
  const sources = findingContext?.source
    ? [findingContext.source]
    : selectRelevantAskSources(input.message, pageKey, context.sources, {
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
