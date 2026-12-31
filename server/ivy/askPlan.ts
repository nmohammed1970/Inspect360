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
  | "check_in"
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
    intent: "what_changed",
    re: /\b(what(?:'s| has| have)? changed|what(?:'s| is) new|any changes|what(?:'s| has)? happened (?:today|yesterday|this|last|since|over)|since (yesterday|last|this morning)|new (alerts?|issues?)|delta|digest)\b/i,
    slices: ["recentChanges", "summary", "overdueInspections", "expiredCompliance", "expiringCompliance", "urgentMaintenance"],
    label: "What changed",
  },
  {
    intent: "overview",
    re: /\b(overview|summary|how (is|are) (we|things|everything)|portfolio status|dashboard)\b/i,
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
];

/** Lists a question mentions by name, whatever its main intent is. */
const TOPIC_SLICES: Array<{ re: RegExp; slices: string[] }> = [
  { re: /\binspect/i, slices: ["overdueInspections", "unassignedInspections"] },
  { re: /\b(compliance|certificates?|expir\w*|epc|eicr|gas safe|insurance)\b/i, slices: ["expiredCompliance", "expiringCompliance"] },
  { re: /\b(maintenance|repairs?|jobs?|leaks?|faults?|defects?|urgent)\b/i, slices: ["urgentMaintenance", "unassignedMaintenance", "delayedMaintenance"] },
  { re: /\bwork[\s-]?orders?\b/i, slices: ["openWorkOrders"] },
  { re: /\b(tenants?|tenanc\w+|leases?|occup\w+)\b/i, slices: ["tenants"] },
  { re: /\b(rent|arrears|owe[sd]?|owing|payments?)\b/i, slices: ["financeArrears"] },
  { re: /\b(propert\w+|units?|flats?|houses?|blocks?|buildings?|vacan\w+|empty)\b/i, slices: ["properties"] },
  { re: /\b(inbox|messages?|complaints?|cases?)\b/i, slices: ["communications", "awaitingResponse"] },
  { re: /\b(quotes?|approvals?|decisions?)\b/i, slices: ["quotesAwaiting", "tasks"] },
  { re: /\b(team|staff|workload|users?)\b/i, slices: ["organisation"] },
  { re: /\b(documents?|files?)\b/i, slices: ["documents"] },
];

export function topicSlices(message: string): string[] {
  return TOPIC_SLICES.filter((row) => row.re.test(message)).flatMap((row) => row.slices);
}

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

/** A manager checking in without naming a topic: what is new, then what needs attention. */
export const CHECK_IN_PLAN: AskRetrievalPlan = {
  intent: "check_in",
  slices: [
    "recentChanges", "summary", "overdueInspections", "unassignedInspections", "expiredCompliance",
    "expiringCompliance", "urgentMaintenance", "unassignedMaintenance", "alerts",
  ],
  clarifyIfAmbiguous: false,
  includeChangeDigest: true,
  label: "What's new and what needs attention",
};

/** How to word the answer when the question is "what's new?" or a general check-in. */
export const BRIEFING_ANSWER_RULES = `The user is checking in on the organisation, not asking about one topic. Answer as a short briefing:
Use the organisation-wide data (under "portfolio" when a page is open), not only the open page.
1. "What's new" since recentChanges.since: only the groups with a count above 0 (new inspections scheduled, inspections completed, repairs reported or finished, work orders raised, certificates added or expired, properties and tenancies added), each with its count and one or two examples.
2. "Needs attention": overdue or unassigned inspections, expired or soon-to-expire certificates, urgent or unassigned repairs, using the totals in summary.
3. One suggested next step.
If nothing is new, say so in one line and still give "Needs attention". If nothing needs attention either, say everything is up to date.`;

/** Added when the question named no topic at all, so there is nothing to refuse or to clarify. */
export const CHECK_IN_ALWAYS_ANSWER = "This question is in scope. Do not refuse it and do not ask what the user means.";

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
