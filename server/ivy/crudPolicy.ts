/**
 * IVY Act CRUD policy — what the digital employee may change in this instance.
 *
 * Allowed: portfolio ops entities (properties/units, blocks, inspections,
 * maintenance, work orders, compliance metadata, communications triage, tags…).
 * Forbidden: contacts directory + any team/staff/user identity management.
 */

export type ForbiddenCrudDomain = "contacts" | "team";

const MUTATE =
  /\b(add|create|delete|remove|update|edit|invite|hire|fire|deactivate|activate|rename|change|set)\b/i;

/** Hard-blocked domains — never create adapters or route NL into Act for these. */
export function detectForbiddenCrudDomain(message: string): ForbiddenCrudDomain | null {
  const t = String(message || "").toLowerCase();
  const mutating = MUTATE.test(t);

  // Contacts / address book — only when asking to change them
  if (
    mutating &&
    (/\bcontacts?\b/.test(t) ||
      /\b(address\s*book|directory)\b/.test(t) ||
      /\b(vendor\s+contact|landlord\s+contact)\b/.test(t))
  ) {
    return "contacts";
  }

  // Team / staff / org users / maintenance teams / invites / roles — only mutating
  if (
    mutating &&
    (/\b(team\s*members?|staff|colleagues?|employees?\s+account)\b/.test(t) ||
      /\b(team|staff|users?|members?|inspector\s+account|clerk\s+account)\b/.test(t) ||
      /\b(role|permissions?|password)\b/.test(t) ||
      /\b(maintenance\s+)?teams?\b/.test(t) ||
      /\b\/api\/team\b/.test(t))
  ) {
    // Avoid false positives: "update work order assigned to team" / assign maintenance to user
    if (
      /\b(work[\s-]?order|maintenance|inspection|property|unit|block|compliance|case)\b/.test(t) &&
      !/\b(team\s*members?|staff\s+account|invite|role|password)\b/.test(t)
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
  return "I can't manage team members, staff accounts, roles, or teams. Use Team settings for that — identity and access stay human-only.";
}

/**
 * Broad Act CRUD shape: mutating verbs + ops nouns (excluding forbidden domains).
 * Update/edit/rename/schedule/assign also count.
 */
export function isActCrudIntent(message: string): boolean {
  if (detectForbiddenCrudDomain(message)) return false;
  const t = String(message || "").toLowerCase();
  const verb =
    /\b(add|create|delete|remove|update|edit|rename|change|set|assign|schedule|move|close|reopen|raise|open)\b/.test(
      t,
    );
  const noun =
    /\b(unit|units|propert(?:y|ies)|block|blocks|building|buildings|flat|flats|inspection|inspections|maintenance|repair|repairs|work[\s-]?order|work[\s-]?orders|compliance|certificate|certificates|tag|tags|case|cases|liveflow)\b/.test(
      t,
    );
  return verb && noun;
}

export function formatActCrudHint(): string {
  return [
    "I can make changes in this organisation for you — properties/units, blocks, inspections, maintenance, work orders, compliance notes, and similar ops data.",
    "I can create, schedule, and assign inspections. I can't carry out an inspection.",
    "I can't touch contacts or team/staff accounts.",
    "I'll ask for any missing required fields, then show a confirm preview before applying.",
  ].join(" ");
}
