import { detectSafetyKeywords } from "../communications/ai";

export type IntakeDraft = {
  title?: string;
  description?: string;
  category?: string;
  priority?: string;
  photoUrls: string[];
  extraComments?: string;
  accessNotes?: string;
  photosAsked: boolean;
  commentsAsked: boolean;
  summaryShown: boolean;
  safetyEscalated: boolean;
  safetyMatches: string[];
  pendingField?: string | null;
};

export type IntakeAdvanceResult = {
  draft: IntakeDraft;
  reply: string;
  readyToConfirm: boolean;
  safetyEscalated: boolean;
};

const SKIP_RE = /^(skip|no|none|n\/a|na|not now)$/i;
const CONFIRM_RE = /^(confirm|yes|submit|ok|okay)$/i;
const PRIORITIES = ["low", "medium", "high", "urgent"];

export function emptyIntakeDraft(): IntakeDraft {
  return {
    photoUrls: [],
    photosAsked: false,
    commentsAsked: false,
    summaryShown: false,
    safetyEscalated: false,
    safetyMatches: [],
    pendingField: "title",
    priority: "medium",
  };
}

export function parseIntakeDraft(raw: unknown): IntakeDraft {
  const base = emptyIntakeDraft();
  if (!raw || typeof raw !== "object") return base;
  const value = raw as Record<string, unknown>;
  return {
    ...base,
    title: typeof value.title === "string" ? value.title : undefined,
    description: typeof value.description === "string" ? value.description : undefined,
    category: typeof value.category === "string" ? value.category : undefined,
    priority: typeof value.priority === "string" ? value.priority : "medium",
    photoUrls: Array.isArray(value.photoUrls)
      ? value.photoUrls.filter((u): u is string => typeof u === "string" && u.length > 0)
      : [],
    extraComments: typeof value.extraComments === "string" ? value.extraComments : undefined,
    accessNotes: typeof value.accessNotes === "string" ? value.accessNotes : undefined,
    photosAsked: value.photosAsked === true,
    commentsAsked: value.commentsAsked === true,
    summaryShown: value.summaryShown === true,
    safetyEscalated: value.safetyEscalated === true,
    safetyMatches: Array.isArray(value.safetyMatches)
      ? value.safetyMatches.filter((s): s is string => typeof s === "string")
      : [],
    pendingField: typeof value.pendingField === "string" ? value.pendingField : null,
  };
}

export function requiredFieldsMissing(draft: IntakeDraft, categories: string[]): string[] {
  const missing: string[] = [];
  if (!draft.title?.trim()) missing.push("title");
  if (!draft.description?.trim()) missing.push("description");
  if (categories.length && !draft.category?.trim()) missing.push("category");
  return missing;
}

export function isReadyToConfirm(draft: IntakeDraft, categories: string[]): boolean {
  return requiredFieldsMissing(draft, categories).length === 0 && draft.photosAsked && draft.commentsAsked;
}

function matchCategory(text: string, categories: string[]): string | null {
  const lower = text.trim().toLowerCase();
  const exact = categories.find((c) => c.toLowerCase() === lower);
  if (exact) return exact;
  const partial = categories.find((c) => lower.includes(c.toLowerCase()) || c.toLowerCase().includes(lower));
  return partial || null;
}

function applyCorrection(draft: IntakeDraft, text: string, categories: string[]): IntakeDraft | null {
  const lower = text.toLowerCase();
  const next = { ...draft, photoUrls: [...draft.photoUrls] };
  if (lower.startsWith("change title") || lower.startsWith("title:")) {
    next.title = text.replace(/^(change title( to)?|title:)\s*/i, "").trim() || next.title;
    return next;
  }
  if (lower.startsWith("change description") || lower.startsWith("description:")) {
    next.description = text.replace(/^(change description( to)?|description:)\s*/i, "").trim() || next.description;
    return next;
  }
  if (lower.startsWith("change category") || lower.startsWith("category:")) {
    const raw = text.replace(/^(change category( to)?|category:)\s*/i, "").trim();
    const matched = matchCategory(raw, categories);
    if (matched) next.category = matched;
    return next;
  }
  if (lower.startsWith("change priority") || lower.startsWith("priority:")) {
    const raw = text.replace(/^(change priority( to)?|priority:)\s*/i, "").trim().toLowerCase();
    if (PRIORITIES.includes(raw)) next.priority = raw;
    return next;
  }
  return null;
}

function summaryText(draft: IntakeDraft): string {
  const lines = [
    "Please check this summary before we submit:",
    `Issue: ${draft.title}`,
    `Description: ${draft.description}`,
    draft.category ? `Category: ${draft.category}` : null,
    `Priority: ${draft.priority || "medium"}`,
    draft.photoUrls.length ? `Photos: ${draft.photoUrls.length} attached` : "Photos: skipped",
    draft.extraComments ? `Comments: ${draft.extraComments}` : "Comments: none",
    "Press Confirm to submit, or tell me what to change (for example: change category to Plumbing).",
  ];
  return lines.filter(Boolean).join("\n");
}

function nextQuestion(draft: IntakeDraft, categories: string[]): { draft: IntakeDraft; reply: string } {
  const next = { ...draft };
  if (!next.title?.trim()) {
    next.pendingField = "title";
    return { draft: next, reply: "What is the issue? A short title is enough. This is required." };
  }
  if (!next.description?.trim()) {
    next.pendingField = "description";
    return { draft: next, reply: "Please describe what is happening. This is required." };
  }
  if (categories.length && !next.category?.trim()) {
    next.pendingField = "category";
    return {
      draft: next,
      reply: `Which category fits best? ${categories.join(", ")}. This is required.`,
    };
  }
  if (!next.photosAsked) {
    next.pendingField = "photos";
    return { draft: next, reply: "You can attach a photo, or type skip. Photos are optional." };
  }
  if (!next.commentsAsked) {
    next.pendingField = "comments";
    return { draft: next, reply: "Any extra comments or access notes? Or type skip. This is optional." };
  }
  next.pendingField = "confirm";
  next.summaryShown = true;
  return { draft: next, reply: summaryText(next) };
}

export function advanceIntakeDraft(input: {
  draft: IntakeDraft;
  message: string;
  imageUrl?: string | null;
  categories: string[];
}): IntakeAdvanceResult {
  const categories = input.categories;
  let draft: IntakeDraft = {
    ...input.draft,
    photoUrls: [...input.draft.photoUrls],
    safetyMatches: [...input.draft.safetyMatches],
  };
  const text = (input.message || "").trim();
  const safety = detectSafetyKeywords(`${draft.title || ""} ${draft.description || ""} ${text}`);
  if (safety.length) {
    draft.safetyEscalated = true;
    draft.safetyMatches = Array.from(new Set([...draft.safetyMatches, ...safety]));
  }

  if (input.imageUrl) {
    draft.photoUrls = Array.from(new Set([...draft.photoUrls, input.imageUrl]));
    draft.photosAsked = true;
  }

  if (text) {
    const corrected = applyCorrection(draft, text, categories);
    if (corrected) {
      draft = { ...corrected, summaryShown: false };
    } else if (CONFIRM_RE.test(text) && isReadyToConfirm(draft, categories)) {
      draft.summaryShown = true;
      draft.pendingField = "confirm";
      const safetyNote = draft.safetyEscalated
        ? " This looks like a safety issue and will be escalated for immediate attention after you confirm."
        : "";
      return {
        draft,
        reply: `${summaryText(draft)}${safetyNote}\nNothing is submitted until you press Confirm.`,
        readyToConfirm: true,
        safetyEscalated: draft.safetyEscalated,
      };
    } else {
      const field = draft.pendingField || requiredFieldsMissing(draft, categories)[0] || (!draft.photosAsked ? "photos" : !draft.commentsAsked ? "comments" : "confirm");
      if (field === "title" && !draft.title) {
        draft.title = text.slice(0, 120);
        if (!draft.description) draft.description = text;
      } else if (field === "description") {
        draft.description = text;
      } else if (field === "category") {
        const matched = matchCategory(text, categories);
        if (!matched) {
          return {
            draft: { ...draft, pendingField: "category" },
            reply: `Please pick one of: ${categories.join(", ")}.`,
            readyToConfirm: false,
            safetyEscalated: draft.safetyEscalated,
          };
        }
        draft.category = matched;
      } else if (field === "photos") {
        draft.photosAsked = true;
        if (!SKIP_RE.test(text) && !input.imageUrl) {
          draft.extraComments = draft.extraComments || text;
        }
      } else if (field === "comments") {
        draft.commentsAsked = true;
        if (!SKIP_RE.test(text)) draft.extraComments = text;
      } else if (field === "confirm") {
        draft.summaryShown = true;
      } else if (!draft.title) {
        draft.title = text.slice(0, 120);
        draft.description = draft.description || text;
      }
    }
  }

  if (!categories.length && !draft.category) {
    draft.category = "general";
  }

  const prompted = nextQuestion(draft, categories);
  const ready = isReadyToConfirm(prompted.draft, categories);
  const safetyNote = prompted.draft.safetyEscalated
    ? "\nThis looks like a safety issue. After you confirm, it will be escalated for immediate human attention. It will not be closed automatically."
    : "";
  return {
    draft: prompted.draft,
    reply: `${prompted.reply}${safetyNote}`,
    readyToConfirm: ready,
    safetyEscalated: prompted.draft.safetyEscalated,
  };
}
