/**
 * IVY Act (Instruct/CRUD) domain policy.
 * IVY may perform organisation ops CRUD via preview→confirm, except hard-denied domains.
 */

export type ActDenyReason = "contacts" | "team";

/** Hard deny — IVY must never create/update/delete these. */
export const IVY_ACT_HARD_DENY: Array<{
  reason: ActDenyReason;
  re: RegExp;
  message: string;
}> = [
  {
    reason: "contacts",
    re: /\b(contacts?|address\s*book|vendor\s+contacts?|supplier\s+contacts?)\b/i,
    message:
      "I can’t change contacts. Add, edit, or delete contacts in the Contacts area of Inspect360 — not through IVY.",
  },
  {
    reason: "team",
    re: /\b(teams?|team\s+members?|staff\s+members?|invite\s+(?:a\s+)?(?:user|member|colleague)|add\s+(?:a\s+)?(?:user|member|colleague)\s+to\s+(?:the\s+)?(?:team|org)|remove\s+(?:a\s+)?(?:user|member)\s+from\s+(?:the\s+)?team|change\s+(?:someone'?s?|a\s+)?role|deactivate\s+(?:a\s+)?user)\b/i,
    message:
      "I can’t manage team members, roles, or staff accounts. Use Team settings in Inspect360 for that.",
  },
];

/**
 * Domains IVY is allowed to Act on (create/update/delete/assign where adapters exist).
 * Keep in sync with EMPLOYEE_DEFAULT_ACTIONS adapters.
 */
export const IVY_ACT_ALLOWED_DOMAINS = [
  "property", // unit === property
  "block",
  "inspection",
  "maintenance",
  "work_order",
  "compliance",
  "communications",
  "operational_case",
  "briefing",
  "monitor",
  "report",
  "rent_ops", // fetch/propose only where permitted; rent_change stays gated
] as const;

const ACT_VERB =
  /\b(add|create|delete|remove|update|edit|rename|assign|schedule|close|complete|raise|open|mark|set|move|flag|escalate|triage|pause)\b/i;

const ACT_NOUN =
  /\b(unit|units|property|properties|flat|flats|block|blocks|building|buildings|inspection|inspections|maintenance|repair|repairs|work[- ]?orders?|compliance|certificate|certificates|case|cases|liveflow|briefing|monitor|report|quotation|quotes?)\b/i;

/** True when the message looks like an Instruct/CRUD Act (not a read-only Ask). */
export function isIvyActInstructIntent(message: string): boolean {
  const t = String(message || "").trim();
  if (!t) return false;
  if (classifyIvyActDeny(t)) return false;
  return ACT_VERB.test(t) && ACT_NOUN.test(t);
}

/** Hard-deny contacts / team Acts. Returns null when allowed to proceed. */
export function classifyIvyActDeny(message: string): {
  reason: ActDenyReason;
  message: string;
} | null {
  const raw = String(message || "").trim();
  if (!raw) return null;

  // Avoid false positives: "team" in "team briefing" / "maintenance team assign" —
  // only deny when clearly about org team/staff/contacts management.
  for (const rule of IVY_ACT_HARD_DENY) {
    if (!rule.re.test(raw)) continue;

    if (rule.reason === "team") {
      // Allow "assign maintenance to …" style ops language
      if (
        /\b(maintenance|inspection|work[- ]?order|compliance|case)\b/i.test(raw) &&
        /\b(assign|schedule|update|status)\b/i.test(raw) &&
        !/\b(invite|hire|onboard|deactivate|role|staff\s+member|team\s+member)\b/i.test(raw)
      ) {
        continue;
      }
    }

    if (rule.reason === "contacts") {
      // Allow "contact the contractor" phrasing about chasing work — still deny CRUD on Contacts entity
      if (
        /\b(add|create|delete|remove|update|edit|sync)\b/i.test(raw) &&
        /\bcontacts?\b/i.test(raw)
      ) {
        return { reason: rule.reason, message: rule.message };
      }
      if (/\b(contacts?\s+(?:list|page|directory)|address\s*book)\b/i.test(raw)) {
        // Read-only Ask about contacts page is fine — only block write-shaped asks here
        if (!/\b(add|create|delete|remove|update|edit|sync)\b/i.test(raw)) continue;
      }
      if (!/\b(add|create|delete|remove|update|edit|sync)\b/i.test(raw)) continue;
    }

    return { reason: rule.reason, message: rule.message };
  }
  return null;
}

export function formatIvyActDenyMessage(reason: ActDenyReason): string {
  const hit = IVY_ACT_HARD_DENY.find((r) => r.reason === reason);
  return hit?.message || "I can’t perform that action.";
}
