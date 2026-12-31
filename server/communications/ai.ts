/**
 * Ivy-assisted triage — suggestions only; never auto-apply or auto-send.
 * Safety keywords escalate immediately (deterministic, independent of LLM).
 */

export type AiTriageSuggestion = {
  categoryKey: string | null;
  priority: "low" | "medium" | "high" | "urgent";
  summary: string;
  intents: string[];
  suggestedTeamKey: string | null;
  suggestedActions: string[];
  draftReply: string;
  confidence: number;
  riskFlags: string[];
  multiIntentSuggestSecondCase: boolean;
  model: string;
  generatedAt: string;
  /** When true, operator must take over — do not wait on AI. */
  forceHumanEscalate?: boolean;
  escalateReason?: string | null;
};

const SAFETY_KEYWORDS = [
  "gas leak",
  "smell of gas",
  "smells of gas",
  "smell gas",
  "gas smell",
  "i can smell gas",
  "i smell gas",
  "carbon monoxide",
  "co alarm",
  "fire",
  "smoke",
  "flood",
  "flooding",
  "electrical spark",
  "exposed wire",
  "asbestos",
  "collapse",
  "no heating" /* winter emergency heuristic */,
  "no hot water",
  "broken lock",
  "can't get in",
  "cannot get in",
  "intruder",
  "break-in",
  "break in",
];

export function detectSafetyKeywords(text: string): string[] {
  const lower = (text || "").toLowerCase();
  return SAFETY_KEYWORDS.filter((kw) => lower.includes(kw));
}

/** Damp and mould: a health risk to deal with quickly, but not an emergency call-out. */
export function detectHealthHazards(text: string): string[] {
  return [...new Set((text || "").toLowerCase().match(/\b(damp|mould|mold)(?=y?\b)/g) || [])];
}

/** Rule-based triage fallback when AI is unavailable. */
export function ruleBasedTriage(input: {
  subject: string;
  body: string;
  shortcut?: string | null;
}): AiTriageSuggestion {
  const text = `${input.subject}\n${input.body}`.toLowerCase();
  const safety = detectSafetyKeywords(text);
  const riskFlags = safety.map((s) => `safety:${s}`);

  let categoryKey: string | null = input.shortcut || null;
  let priority: AiTriageSuggestion["priority"] = "medium";
  let intents: string[] = ["general_enquiry"];
  let confidence = 0.55;

  if (safety.length) {
    categoryKey = "health_safety";
    priority = "urgent";
    intents = ["health_safety"];
    confidence = 0.95;
    riskFlags.push("requires_human_triage");
  } else if (
    input.shortcut === "maintenance" ||
    /\b(repair|broken|leak|boiler|heating|plumber|electrician|damp|mould|mold)\b/.test(text)
  ) {
    categoryKey = "maintenance";
    priority = /\burgent|emergency|asap\b/.test(text) ? "high" : "medium";
    if (detectHealthHazards(text).length) {
      priority = "high";
      riskFlags.push("health:damp_mould");
    }
    intents = ["maintenance_repair"];
    confidence = 0.7;
  } else if (/\b(rent|arrears|payment|direct debit|invoice)\b/.test(text)) {
    categoryKey = "rent_payments";
    intents = ["rent_payment"];
    confidence = 0.65;
  } else if (/\b(tenancy|notice|evict|deposit|ast|lease)\b/.test(text)) {
    categoryKey = "tenancy";
    intents = ["tenancy"];
    confidence = 0.65;
  } else if (/\b(complaint|unhappy|dissatisfied)\b/.test(text)) {
    categoryKey = "complaints";
    priority = "high";
    intents = ["complaint"];
    confidence = 0.6;
  } else if (/\b(access|keys|key safe|viewing)\b/.test(text)) {
    categoryKey = "access";
    intents = ["access"];
    confidence = 0.6;
  } else if (/\b(move[- ]?in)\b/.test(text)) {
    categoryKey = "move_in";
    intents = ["move_in"];
  } else if (/\b(move[- ]?out)\b/.test(text)) {
    categoryKey = "move_out";
    intents = ["move_out"];
  } else if (/\b(inspection)\b/.test(text)) {
    categoryKey = "inspections";
    intents = ["inspection"];
  }

  const multiIntent =
    intents.includes("maintenance_repair") &&
    (/\b(rent|tenancy)\b/.test(text) || intents.length > 1);

  const draftReply = safety.length
    ? "Thank you for contacting us. This looks like it may need urgent attention. If anyone is in immediate danger, please call the emergency services. A member of our team will review this shortly."
    : "Thank you for your message. We have received your request and a member of the team will review it shortly.";

  return {
    categoryKey,
    priority,
    summary: (input.subject || input.body).slice(0, 200),
    intents,
    suggestedTeamKey: categoryKey === "maintenance" ? "maintenance" : null,
    suggestedActions: safety.length
      ? ["Escalate to on-call", "Confirm safety guidance sent"]
      : ["Acknowledge tenant", "Assign owner"],
    draftReply,
    confidence,
    riskFlags,
    multiIntentSuggestSecondCase: multiIntent,
    model: "rules-v1",
    generatedAt: new Date().toISOString(),
    forceHumanEscalate: safety.length > 0,
    escalateReason: safety.length ? `Safety keywords: ${safety.join(", ")}` : null,
  };
}

async function llmTriageSuggestion(input: {
  subject: string;
  body: string;
  shortcut?: string | null;
}): Promise<AiTriageSuggestion | null> {
  const apiKey = process.env.AI_INTEGRATIONS_OPENAI_API_KEY || process.env.OPENAI_API_KEY;
  if (!apiKey) return null;

  try {
    const OpenAI = (await import("openai")).default;
    const { getChatModel, wrapOpenAIClient } = await import("../aiModels");
    const client = wrapOpenAIClient(new OpenAI({
      apiKey,
      baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL || undefined,
    }));

    const completion = await client.chat.completions.create({
      model: getChatModel(),
      messages: [
        {
          role: "system",
          content:
            "You triage property-management inbox messages. Return ONLY compact JSON with keys: categoryKey, priority (low|medium|high|urgent), summary, intents (string[]), suggestedTeamKey, suggestedActions (string[]), draftReply, confidence (0-1), riskFlags (string[]). Never invent property IDs. Prefer maintenance|rent_payments|tenancy|complaints|access|health_safety|inspections|move_in|move_out.",
        },
        {
          role: "user",
          content: JSON.stringify({
            subject: input.subject,
            body: (input.body || "").slice(0, 4000),
            shortcut: input.shortcut || null,
          }),
        },
      ],
      max_completion_tokens: 500,
      temperature: 0.2,
    });

    const raw = completion.choices[0]?.message?.content || "";
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]);
    return {
      categoryKey: parsed.categoryKey ?? null,
      priority: ["low", "medium", "high", "urgent"].includes(parsed.priority)
        ? parsed.priority
        : "medium",
      summary: String(parsed.summary || input.subject || "").slice(0, 200),
      intents: Array.isArray(parsed.intents) ? parsed.intents.map(String) : ["general_enquiry"],
      suggestedTeamKey: parsed.suggestedTeamKey ?? null,
      suggestedActions: Array.isArray(parsed.suggestedActions)
        ? parsed.suggestedActions.map(String)
        : ["Acknowledge tenant"],
      draftReply:
        String(parsed.draftReply || "").trim() ||
        "Thank you for your message. A member of the team will review it shortly.",
      confidence: Math.max(0, Math.min(1, Number(parsed.confidence) || 0.5)),
      riskFlags: Array.isArray(parsed.riskFlags) ? parsed.riskFlags.map(String) : [],
      multiIntentSuggestSecondCase: false,
      model: "ivy-llm-triage-v1",
      generatedAt: new Date().toISOString(),
      forceHumanEscalate: false,
      escalateReason: null,
    };
  } catch (e) {
    console.warn("[comms/ai] LLM triage failed, using rules:", (e as Error)?.message);
    return null;
  }
}

/**
 * Full triage: safety keywords first (never wait on AI), then LLM, then rules fallback.
 * Suggestions only — callers must not auto-apply.
 */
export async function generateTriageSuggestion(input: {
  subject: string;
  body: string;
  shortcut?: string | null;
}): Promise<AiTriageSuggestion> {
  const text = `${input.subject}\n${input.body}`;
  const safety = detectSafetyKeywords(text);
  if (safety.length) {
    const base = ruleBasedTriage(input);
    return {
      ...base,
      forceHumanEscalate: true,
      escalateReason: `Immediate human escalate — safety keywords: ${safety.join(", ")}`,
      riskFlags: [...new Set([...base.riskFlags, ...safety.map((s) => `safety:${s}`), "requires_human_triage"])],
      priority: "urgent",
      categoryKey: "health_safety",
      model: "safety-deterministic-v1",
    };
  }

  const llm = await llmTriageSuggestion(input);
  if (llm) {
    if (detectHealthHazards(text).length) {
      if (llm.priority !== "urgent") llm.priority = "high";
      llm.riskFlags = [...new Set([...llm.riskFlags, "health:damp_mould"])];
    }
    if (shouldForceHumanTriage(llm)) {
      return {
        ...llm,
        forceHumanEscalate: true,
        escalateReason: llm.escalateReason || "Policy requires human triage",
        riskFlags: [...llm.riskFlags, "requires_human_triage"],
      };
    }
    return llm;
  }

  return ruleBasedTriage(input);
}

export function shouldForceHumanTriage(suggestion: AiTriageSuggestion): boolean {
  if (suggestion.forceHumanEscalate) return true;
  if (suggestion.confidence < 0.6) return true;
  if (suggestion.riskFlags.some((f) => f.startsWith("safety:"))) return true;
  if (["rent_payments", "tenancy", "health_safety"].includes(suggestion.categoryKey || "")) {
    return true;
  }
  return false;
}
