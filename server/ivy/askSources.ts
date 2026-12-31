/**
 * Only attach evidence cards that match what the user asked.
 * Prevents overdue-inspection chips from appearing on every reply.
 */

import type { IvyEvidenceSource } from "./contextLoader";

export function selectRelevantAskSources(
  message: string,
  pageKey: string | null | undefined,
  allSources: IvyEvidenceSource[],
  opts?: { preferDeterministicExplain?: boolean },
): IvyEvidenceSource[] {
  const m = String(message || "").toLowerCase();
  const sources = Array.isArray(allSources) ? allSources : [];

  const take = (type: string, limit = 6) =>
    sources.filter((s) => s.type === type).slice(0, limit);

  // Explain-this-page: only page-relevant evidence, never a global overdue dump
  if (opts?.preferDeterministicExplain) {
    if (pageKey === "inspections" || pageKey === "inspection" || pageKey === "watch") {
      return take("inspection");
    }
    if (pageKey === "compliance" || pageKey === "hmo") return take("compliance");
    if (
      pageKey === "maintenance_list" ||
      pageKey === "maintenance" ||
      pageKey === "work_orders" ||
      pageKey === "work_order" ||
      pageKey === "analytics"
    ) {
      return take("maintenance");
    }
    if (pageKey === "communications" || pageKey === "inbox" || pageKey === "case") {
      return take("communications");
    }
    if (pageKey === "rent" || pageKey === "finance" || pageKey === "billing") {
      return take("finance");
    }
    if (pageKey === "tenants" || pageKey === "tenant" || pageKey === "tenancies") {
      return take("tenant");
    }
    if (pageKey === "documents" || pageKey === "packs") return take("document");
    if (pageKey === "team" || pageKey === "settings" || pageKey === "ivy_settings") {
      return take("organisation");
    }
    if (pageKey === "ivy" || pageKey === "decisions" || pageKey === "workspace") {
      return take("task");
    }
    if (pageKey === "properties" || pageKey === "property" || pageKey === "blocks") {
      return take("property");
    }
    return [];
  }

  // Vacancy / occupancy / unit|property counts — no inspection cards
  // (In Inspect360, unit === property.)
  if (
    /\b(vacant|vacancy|occupanc|how many (?:units|properties)|(?:units?|properties)\b.*\b(vacant|occupied)|occupied (?:units|properties))\b/.test(
      m,
    )
  ) {
    return take("property", 4);
  }

  // Blocks list without asking about overdue/inspections
  if (
    /\bblocks?\b/.test(m) &&
    !/\b(overdue|inspection|compliance|maintenance)\b/.test(m)
  ) {
    return take("property", 6);
  }

  const picked: IvyEvidenceSource[] = [];
  const wantsUnassigned = /\bunassign(?:ed)?\b/.test(m);
  const wantsInspection = /\binspection/.test(m);
  const wantsOverdue = /\boverdue\b/.test(m);

  // "Unassigned inspections" → only unassigned inspection cards (not overdue dump / maintenance)
  if (wantsUnassigned && wantsInspection) {
    picked.push(
      ...sources
        .filter((s) => s.type === "inspection" && /unassigned/i.test(s.label))
        .slice(0, 8),
    );
  } else if (wantsOverdue && wantsInspection) {
    picked.push(
      ...sources
        .filter((s) => s.type === "inspection" && /overdue/i.test(s.label))
        .slice(0, 8),
    );
  } else if (wantsInspection || wantsOverdue) {
    // Prefer overdue-labeled cards first when both labels exist for the same id
    const inspectionSources = sources.filter((s) => s.type === "inspection");
    const overdueFirst = [
      ...inspectionSources.filter((s) => /overdue/i.test(s.label)),
      ...inspectionSources.filter((s) => !/overdue/i.test(s.label)),
    ];
    picked.push(...overdueFirst.slice(0, 8));
  }
  if (/\b(compliance|certificate|expir(?:y|ies|ed|ing)|gas safe|epc|eicr|insurance)\b/.test(m)) {
    picked.push(...take("compliance", 8));
  }
  if (
    /\b(maintenance|repair|defect|fault|work[- ]?order|urgent|assignee|smoke alarm|leak)\b/.test(m) ||
    (wantsUnassigned && !wantsInspection)
  ) {
    picked.push(...take("maintenance", 8));
  }
  const wantsMoney = /\b(rent|arrears|owe[sd]?|owing|payment|invoice|finance|deposit)\b/.test(m);
  if (wantsMoney) {
    picked.push(...take("finance", 8));
  }
  // "Which tenants are behind on rent?" is about the debts, not the tenant list
  if (!wantsMoney && /\b(tenants?|tenanc(?:y|ies)|lease|occupant)\b/.test(m)) {
    picked.push(...take("tenant", 8));
  }
  if (/\b(inbox|message|complaint|communication|conversation)\b/.test(m)) {
    picked.push(...take("communications", 8));
  }
  if (/\b(task|decision|assignment|due date|responsib|priority)\b/.test(m)) {
    picked.push(...take("task", 8));
  }
  if (/\b(document|upload|file|pack|evidence)\b/.test(m)) {
    picked.push(...take("document", 8));
  }
  if (/\b(team|staff|user|role|organisation|organization|policy|portfolio)\b/.test(m)) {
    picked.push(...take("organisation", 8));
  }
  if (/\b(propert(?:y|ies)|units?|blocks?|buildings?)\b/.test(m)) {
    picked.push(...take("property", 6));
  }
  if (/\bwork[\s-]?orders?\b/.test(m)) {
    picked.unshift(...take("work_order", 8));
  }
  // "What needs attention?" – a mix of the most pressing work, not whichever list loaded first
  if (
    !picked.length &&
    /\b(needs? (?:my |our )?attention|who still|action required|focus on|priorit\w+|summary|overview|today)\b/.test(m)
  ) {
    const overdue = sources.filter((s) => s.type === "inspection" && /overdue/i.test(s.label));
    picked.push(
      ...sources.filter((s) => s.type === "maintenance" && /urgent/i.test(s.label)).slice(0, 3),
      ...take("compliance", 3),
      ...overdue.slice(0, 2),
    );
  }

  const seen = new Set<string>();
  return picked.filter((s) => {
    const k = `${s.type}:${s.id}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Label words that say nothing about which record it is. */
const GENERIC_PART =
  /^(?:expired|document|repair|urgent repair|inspection|overdue inspection|unassigned inspection|tenant|block|property|inbox|task|decision|user|team|delayed|work order|job|rent arrears|maintenance|whole organisation|compliance)$/i;

function plain(text: string): string {
  return ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
}

/** How many identifying parts of the card (title, place, person) the answer mentions. */
function mentionScore(source: IvyEvidenceSource, reply: string): number {
  return source.label
    .split("·")
    .map((part) => part.trim())
    .filter((part) => part.length >= 3 && !GENERIC_PART.test(part))
    .filter((part) => reply.includes(plain(part))).length;
}

/**
 * Cards for a finished answer: records the answer actually talks about first,
 * otherwise the ones that fit the question's topic.
 */
export function selectSourcesForReply(input: {
  message: string;
  pageKey?: string | null;
  reply: string;
  sources: IvyEvidenceSource[];
  /** Records of the property/block in question. */
  focusSources?: IvyEvidenceSource[];
  ambiguous?: boolean;
  preferDeterministicExplain?: boolean;
}): IvyEvidenceSource[] {
  const focus = input.focusSources || [];
  // A name that fits several records: offer them all.
  if (input.ambiguous && focus.length) return focus.slice(0, 6);
  const pool = focus.length ? focus : input.sources;
  const topical = selectRelevantAskSources(input.message, input.pageKey, pool, {
    preferDeterministicExplain: input.preferDeterministicExplain,
  });
  if (input.preferDeterministicExplain && topical.length) return topical;

  const reply = plain(input.reply);
  const topicalKeys = new Set(topical.map((s) => `${s.type}:${s.id}`));
  const seen = new Set<string>();
  const mentioned = pool
    .map((source) => ({
      source,
      score: mentionScore(source, reply),
      topical: topicalKeys.has(`${source.type}:${source.id}`),
    }))
    // For one property every card shares its name, so the title has to match too.
    .filter((row) => row.score >= (focus.length && row.source.type !== "property" ? 2 : 1))
    .sort((a, b) => b.score - a.score || Number(b.topical) - Number(a.topical))
    // Drop loose matches (same building, different record) once there are exact ones
    .filter((row, _index, rows) => row.score === rows[0].score || row.topical)
    .map((row) => row.source)
    .filter((source) => {
      // The same record can be listed twice, e.g. as a document and as expired compliance.
      const key = source.href || `${source.type}:${source.id}`;
      return seen.has(key) ? false : (seen.add(key), true);
    });
  if (mentioned.length) return mentioned.slice(0, 6);
  if (focus.length) return topical.length ? topical.slice(0, 6) : focus.slice(0, 1);
  return topical.slice(0, 8);
}
