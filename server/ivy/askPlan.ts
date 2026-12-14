/**
 * Ask retrieval plans — intent → which context slices to emphasise.
 */

export type AskIntent =
  | "overview"
  | "attention"
  | "expiries"
  | "overdue"
  | "approvals"
  | "property_history"
  | "finance"
  | "communications"
  | "what_changed"
  | "general";

export type AskRetrievalPlan = {
  intent: AskIntent;
  slices: string[];
  clarifyIfAmbiguous: boolean;
  includeChangeDigest: boolean;
  label: string;
};

const INTENT_PATTERNS: Array<{ intent: AskIntent; re: RegExp; slices: string[]; label: string }> = [
  {
    intent: "overview",
    re: /\b(overview|summary|how (is|are) (we|things)|portfolio status|dashboard)\b/i,
    slices: ["summary", "priorities"],
    label: "Organisation overview",
  },
  {
    intent: "attention",
    re: /\b(needs? attention|urgent|priority|critical|safety|what should i)\b/i,
    slices: ["urgentMaintenance", "overdueInspections", "expiredCompliance", "alerts"],
    label: "Items needing attention",
  },
  {
    intent: "expiries",
    re: /\b(expir(y|ing|es)|certificate|compliance (due|window)|gas safe|epc|eicr)\b/i,
    slices: ["expiringCompliance", "expiredCompliance", "documents"],
    label: "Expiries and compliance",
  },
  {
    intent: "overdue",
    re: /\b(overdue|late|missed|past due|behind)\b/i,
    slices: ["overdueInspections", "expiredCompliance", "financeArrears", "delayedMaintenance"],
    label: "Overdue items",
  },
  {
    intent: "approvals",
    re: /\b(approv(al|e|ing)|quote(s)? (waiting|pending)|decision(s)? (pending|needed))\b/i,
    slices: ["quotesAwaiting", "tasks", "pendingDecisions"],
    label: "Approvals and quotes",
  },
  {
    intent: "property_history",
    re: /\b(history|timeline|what happened|at .+ (property|flat|unit|block))\b/i,
    slices: ["properties", "tenants", "findings", "communications"],
    label: "Property / tenancy history",
  },
  {
    intent: "finance",
    re: /\b(rent|arrears|balance|payment|finance|owing)\b/i,
    slices: ["financeArrears"],
    label: "Rent and finance",
  },
  {
    intent: "communications",
    re: /\b(inbox|complaint|message|thread|awaiting response|comms)\b/i,
    slices: ["communications", "awaitingResponse"],
    label: "Communications",
  },
  {
    intent: "what_changed",
    re: /\b(what changed|since (yesterday|last|this morning)|new (alerts?|issues?)|delta|digest)\b/i,
    slices: ["changeDigest", "summary"],
    label: "What changed",
  },
];

export function planAskRetrieval(message: string): AskRetrievalPlan {
  const text = String(message || "").trim();
  for (const row of INTENT_PATTERNS) {
    if (row.re.test(text)) {
      return {
        intent: row.intent,
        slices: row.slices,
        clarifyIfAmbiguous: row.intent === "property_history",
        includeChangeDigest: row.intent === "what_changed" || row.intent === "overview",
        label: row.label,
      };
    }
  }
  return {
    intent: "general",
    slices: ["summary", "urgentMaintenance", "overdueInspections", "expiredCompliance"],
    clarifyIfAmbiguous: true,
    includeChangeDigest: false,
    label: "General grounded answer",
  };
}

/** Detect ambiguous property/tenant name mentions needing clarification. */
export function findAmbiguousEntities(
  message: string,
  candidates: Array<{ id: string; name: string; kind: "property" | "tenant" | "block" }>,
): Array<{ kind: string; query: string; matches: Array<{ id: string; name: string }> }> {
  const ambiguous: Array<{
    kind: string;
    query: string;
    matches: Array<{ id: string; name: string }>;
  }> = [];
  const lower = message.toLowerCase();

  // Group candidates by shared short name tokens (3+ chars)
  const nameHits = new Map<string, Array<{ id: string; name: string; kind: string }>>();
  for (const c of candidates) {
    const name = String(c.name || "").trim();
    if (name.length < 3) continue;
    if (!lower.includes(name.toLowerCase())) continue;
    const key = name.toLowerCase();
    const list = nameHits.get(key) || [];
    list.push({ id: c.id, name, kind: c.kind });
    nameHits.set(key, list);
  }

  for (const [query, matches] of nameHits) {
    if (matches.length > 1) {
      ambiguous.push({
        kind: matches[0].kind,
        query,
        matches: matches.map((m) => ({ id: m.id, name: m.name })),
      });
    }
  }
  return ambiguous;
}
