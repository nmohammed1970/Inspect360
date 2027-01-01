/**
 * One place that decides whether a message asks IVY to change something or just
 * asks a question. Shared by the chat panel and the server so they agree.
 */

export type ForbiddenCrudDomain = "contacts" | "team" | "deleting";

const LEAD_IN =
  /^(?:(?:hi|hello|hey|ok|okay|so|and|also|please|thanks|ivy)\b[\s,.!-]*)+/;

/** "Can you add…", "I want to create…", "How do I add…" – wants the change flow. */
const REQUEST_LEAD =
  /^(?:(?:can|could|would|will)\s+(?:you|we|i)\b|i(?:'d| would)?\s+(?:want|need|like)\b|is\s+it\s+possible\s+to\b|how\s+(?:can|do|should|would)\s+(?:i|we)\b|how\s+to\b)/;

const CHANGE_VERB =
  /\b(?:add|create|delete|remove|update(?!s?\s+(?:on|about|regarding)\b)|edit|rename|change|set|assign|schedule|move(?![\s-]?(?:in|out)\b)|close|reopen|raise|log|book|invite|hire|fire|activate|deactivate|open\s+(?:a|an|new|another)\b)\b/;

const QUESTION_LEAD =
  /^(?:how|which|what|what's|whats|who|who's|when|where|why|is|are|am|do|does|did|has|had|was|were|should|any|anything|show|list|tell|give|view|see|find|summari[sz]e|explain|describe|count|compare|(?:have|will|can|could|would)\s+(?:we|i|you|they|any|all|the|it|there))\b/;

const PORTFOLIO_NOUN =
  /\b(?:units?|propert(?:y|ies)|blocks?|buildings?|flats?|inspections?|maintenance|repairs?|work[\s-]?orders?|compliance|certificates?|tags?|cases?|liveflow)\b/;

const DELETE_PLACE =
  /\b(?:delete|remove)\s+(?:(?:the|this|that|my|our|a|an|empty|old|whole|entire)\s+)*(?:units?|propert(?:y|ies)|flats?|blocks?|buildings?)\b/;

function normalise(message: string): string {
  return String(message || "")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .trim()
    .replace(LEAD_IN, "")
    .trim();
}

/** True for "how many open work orders do we have?", false for "open a work order". */
export function isQuestionNotCommand(message: string): boolean {
  const text = normalise(message);
  if (!text) return false;
  if (REQUEST_LEAD.test(text) && CHANGE_VERB.test(text)) return false;
  if (QUESTION_LEAD.test(text)) {
    // "Find the urgent repairs and assign them to Sam" is still a command.
    return !new RegExp(`(?:\\band\\b|\\bthen\\b|,)\\s*(?:then\\s+)?${CHANGE_VERB.source}`).test(text);
  }
  // "Inspection schedule for this week?" – a question that does not open with a verb.
  return text.endsWith("?") && !new RegExp(`^${CHANGE_VERB.source}`).test(text);
}

/** Contacts and team/staff accounts can never be changed by IVY, and it never deletes a property or block. */
export function detectForbiddenCrudDomain(message: string): ForbiddenCrudDomain | null {
  if (isQuestionNotCommand(message)) return null;
  const text = normalise(message);
  if (!CHANGE_VERB.test(text)) return null;

  if (/\bcontacts?\b/.test(text) || /\b(?:address\s*book|directory)\b/.test(text)) {
    return "contacts";
  }
  // "Delete block B", "remove the empty flat 2": deleting a property or block is for people only.
  if (DELETE_PLACE.test(text)) return "deleting";
  if (
    /\b(?:staff|colleagues?|employees?\s+account|teams?|users?|members?|inspector\s+account|clerk\s+account|role|permissions?|password)\b/.test(
      text,
    )
  ) {
    // "Assign maintenance to a user" is portfolio work, not account management.
    if (
      /\b(?:work[\s-]?orders?|maintenance|inspections?|property|unit|block|compliance|case)\b/.test(text) &&
      !/\b(?:team\s*members?|staff\s+account|invite|role|password)\b/.test(text)
    ) {
      return null;
    }
    return "team";
  }
  return null;
}

export function formatForbiddenCrudReply(domain: ForbiddenCrudDomain): string {
  if (domain === "contacts") {
    return "I can't create, edit, or delete contacts. Use the Contacts page for that — it's outside what I'm allowed to change.";
  }
  if (domain === "deleting") {
    return "I can't delete properties or blocks. Please delete it yourself from the Properties page, so nothing is removed by mistake.";
  }
  return "I can't manage team members, staff accounts, roles, or teams. Use Team settings for that — identity and access stay human-only.";
}

/** A request to change portfolio records (goes to preview + confirm). */
export function isActCrudIntent(message: string): boolean {
  if (isQuestionNotCommand(message) || detectForbiddenCrudDomain(message)) return false;
  const text = normalise(message);
  return CHANGE_VERB.test(text) && PORTFOLIO_NOUN.test(text);
}
