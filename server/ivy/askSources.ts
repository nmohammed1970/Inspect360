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
  if (/\b(tenants?|tenanc(?:y|ies)|lease|occupant)\b/.test(m)) {
    picked.push(...take("tenant", 8));
  }
  if (/\b(rent|arrears|payment|invoice|finance|deposit)\b/.test(m)) {
    picked.push(...take("finance", 8));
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
  if (/\b(needs? attention|who still|action required)\b/.test(m)) {
    return sources.slice(0, 8);
  }

  const seen = new Set<string>();
  return picked.filter((s) => {
    const k = `${s.type}:${s.id}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
