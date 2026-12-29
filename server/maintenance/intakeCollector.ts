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
  priorityAsked: boolean;
  categoryAsked: boolean;
  descriptionAsked: boolean;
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
const OPTIONAL_SKIP = "If you don't want to add anything here, just skip it.";

export function emptyIntakeDraft(): IntakeDraft {
  return {
    photoUrls: [],
    photosAsked: false,
    commentsAsked: false,
    priorityAsked: false,
    categoryAsked: false,
    descriptionAsked: false,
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
  const photosAsked = value.photosAsked === true;
  const commentsAsked = value.commentsAsked === true;
  const summaryShown = value.summaryShown === true;
  const legacyReady = commentsAsked && photosAsked;
  const title = typeof value.title === "string" ? value.title : undefined;
  const description = typeof value.description === "string" ? value.description : undefined;
  const category = typeof value.category === "string" ? value.category : undefined;
  return {
    ...base,
    title,
    description,
    category,
    priority: typeof value.priority === "string" ? value.priority : "medium",
    photoUrls: Array.isArray(value.photoUrls)
      ? value.photoUrls.filter((u): u is string => typeof u === "string" && u.length > 0)
      : [],
    extraComments: typeof value.extraComments === "string" ? value.extraComments : undefined,
    accessNotes: typeof value.accessNotes === "string" ? value.accessNotes : undefined,
    photosAsked,
    commentsAsked,
    priorityAsked: value.priorityAsked === true || legacyReady || summaryShown,
    categoryAsked: value.categoryAsked === true || Boolean(category?.trim()) || legacyReady || summaryShown,
    descriptionAsked: value.descriptionAsked === true || Boolean(description?.trim()) || legacyReady || summaryShown,
    summaryShown,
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
  if (categories.length && !draft.categoryAsked && !draft.category?.trim()) missing.push("category");
  if (!draft.priorityAsked) missing.push("priority");
  if (!draft.descriptionAsked && !draft.description?.trim()) missing.push("description");
  return missing;
}

export function isReadyToConfirm(draft: IntakeDraft, categories: string[]): boolean {
  return requiredFieldsMissing(draft, categories).length === 0 && draft.photosAsked;
}

function matchCategory(text: string, categories: string[]): string | null {
  const lower = text.trim().toLowerCase();
  const exact = categories.find((c) => c.toLowerCase() === lower);
  if (exact) return exact;
  const partial = categories.find((c) => lower.includes(c.toLowerCase()) || c.toLowerCase().includes(lower));
  return partial || null;
}

function matchPriority(text: string): string | null {
  const lower = text.trim().toLowerCase();
  return PRIORITIES.find((priority) => new RegExp(`\\b${priority}\\b`, "i").test(lower)) || null;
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
    next.descriptionAsked = true;
    return next;
  }
  if (lower.startsWith("change category") || lower.startsWith("category:")) {
    const raw = text.replace(/^(change category( to)?|category:)\s*/i, "").trim();
    const matched = matchCategory(raw, categories);
    if (matched) {
      next.category = matched;
      next.categoryAsked = true;
    }
    return next;
  }
  if (lower.startsWith("change priority") || lower.startsWith("priority:")) {
    const raw = text.replace(/^(change priority( to)?|priority:)\s*/i, "").trim();
    const matched = matchPriority(raw);
    if (matched) {
      next.priority = matched;
      next.priorityAsked = true;
    }
    return next;
  }
  return null;
}

function summaryText(draft: IntakeDraft, categories: string[] = []): string {
  const lines = [
    "Please check this summary before we submit:",
    `Issue: ${draft.title}`,
    categories.length ? (draft.category ? `Category: ${draft.category}` : "Category: skipped") : null,
    `Priority: ${draft.priority || "medium"}`,
    `Description: ${draft.description || "skipped"}`,
    draft.photoUrls.length ? `Photos: ${draft.photoUrls.length} attached` : "Photos: skipped",
    draft.extraComments ? `Comments: ${draft.extraComments}` : null,
    draft.accessNotes ? `Access notes: ${draft.accessNotes}` : null,
    "Press Confirm to submit, or tell me what to change (for example: change category to Plumbing).",
  ];
  return lines.filter(Boolean).join("\n");
}

function nextPendingField(draft: IntakeDraft, categories: string[]): string {
  if (!draft.title?.trim()) return "title";
  if (categories.length && !draft.categoryAsked && !draft.category?.trim()) return "category";
  if (!draft.priorityAsked) return "priority";
  if (!draft.descriptionAsked && !draft.description?.trim()) return "description";
  if (!draft.photosAsked) return "photos";
  return "confirm";
}

function nextQuestion(draft: IntakeDraft, categories: string[]): { draft: IntakeDraft; reply: string } {
  const next = { ...draft };
  const field = nextPendingField(next, categories);
  next.pendingField = field;
  if (field === "title") {
    return { draft: next, reply: "What is the issue? A short title is enough. This is required." };
  }
  if (field === "category") {
    return {
      draft: next,
      reply: `Which category fits best? ${categories.join(", ")}. ${OPTIONAL_SKIP}`,
    };
  }
  if (field === "priority") {
    return {
      draft: next,
      reply: `What priority should this request have? Reply low, medium, high, or urgent. The default is medium. ${OPTIONAL_SKIP}`,
    };
  }
  if (field === "description") {
    return { draft: next, reply: `Please describe what is happening. ${OPTIONAL_SKIP}` };
  }
  if (field === "photos") {
    return {
      draft: next,
      reply: `You can attach a photo. ${OPTIONAL_SKIP}`,
    };
  }
  next.summaryShown = true;
  return { draft: next, reply: summaryText(next, categories) };
}

function cloneDraft(draft: IntakeDraft): IntakeDraft {
  return {
    ...draft,
    photoUrls: [...draft.photoUrls],
    safetyMatches: [...draft.safetyMatches],
    priorityAsked: draft.priorityAsked === true,
    commentsAsked: draft.commentsAsked === true,
    categoryAsked: draft.categoryAsked === true || Boolean(draft.category?.trim()),
    descriptionAsked: draft.descriptionAsked === true || Boolean(draft.description?.trim()),
    photosAsked: draft.photosAsked === true,
  };
}

export function advanceIntakeDraft(input: {
  draft: IntakeDraft;
  message: string;
  imageUrl?: string | null;
  categories: string[];
}): IntakeAdvanceResult {
  const categories = input.categories;
  let draft = cloneDraft(input.draft);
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
      draft = cloneDraft({ ...corrected, summaryShown: false });
    } else if (CONFIRM_RE.test(text) && isReadyToConfirm(draft, categories)) {
      draft.summaryShown = true;
      draft.pendingField = "confirm";
      const safetyNote = draft.safetyEscalated
        ? " This looks like a safety issue and will be escalated for immediate attention after you confirm."
        : "";
      return {
        draft,
        reply: `${summaryText(draft, categories)}${safetyNote}\nNothing is submitted until you press Confirm.`,
        readyToConfirm: true,
        safetyEscalated: draft.safetyEscalated,
      };
    } else {
      const field = draft.pendingField && draft.pendingField !== "comments"
        ? draft.pendingField
        : nextPendingField(draft, categories);
      if (field === "title") {
        if (SKIP_RE.test(text) || !text) {
          return {
            draft: { ...draft, pendingField: "title" },
            reply: "What is the issue? A short title is enough. This is required.",
            readyToConfirm: false,
            safetyEscalated: draft.safetyEscalated,
          };
        }
        draft.title = text.slice(0, 200);
      } else if (field === "description") {
        draft.descriptionAsked = true;
        if (!SKIP_RE.test(text)) draft.description = text;
        else if (!draft.description?.trim() && draft.title?.trim()) draft.description = draft.title;
      } else if (field === "category") {
        if (SKIP_RE.test(text)) {
          draft.categoryAsked = true;
        } else {
          const matched = matchCategory(text, categories);
          if (!matched) {
            return {
              draft: { ...draft, pendingField: "category" },
              reply: `Please pick one of: ${categories.join(", ")}. ${OPTIONAL_SKIP}`,
              readyToConfirm: false,
              safetyEscalated: draft.safetyEscalated,
            };
          }
          draft.category = matched;
          draft.categoryAsked = true;
        }
      } else if (field === "priority") {
        if (SKIP_RE.test(text)) {
          draft.priority = draft.priority || "medium";
          draft.priorityAsked = true;
        } else {
          const matched = matchPriority(text);
          if (!matched) {
            return {
              draft: { ...draft, pendingField: "priority" },
              reply: `Please reply with low, medium, or high. ${OPTIONAL_SKIP}`,
              readyToConfirm: false,
              safetyEscalated: draft.safetyEscalated,
            };
          }
          draft.priority = matched;
          draft.priorityAsked = true;
        }
      } else if (field === "photos") {
        if (input.imageUrl || SKIP_RE.test(text)) {
          draft.photosAsked = true;
        } else {
          return {
            draft: { ...draft, pendingField: "photos" },
            reply: `Please attach a photo. ${OPTIONAL_SKIP}`,
            readyToConfirm: false,
            safetyEscalated: draft.safetyEscalated,
          };
        }
      } else if (field === "confirm") {
        draft.summaryShown = true;
      } else if (!draft.title) {
        draft.title = text.slice(0, 200);
      }
    }
  }

  if (!categories.length) {
    draft.categoryAsked = true;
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
