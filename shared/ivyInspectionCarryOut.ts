/**
 * IVY may handle inspection admin (create, assign, schedule, summarise).
 * Carrying out / performing the inspection itself is not allowed.
 */

import { isQuestionNotCommand } from "./ivyCommandIntent";

export const IVY_CARRY_OUT_INSPECTION_REPLY = "Sorry, I'm not allowed to do this.";

const CARRY_OUT_STATUSES = new Set(["in_progress", "completed", "complete"]);

export function isInspectionCarryOutStatus(status: unknown): boolean {
  return CARRY_OUT_STATUSES.has(String(status || "").trim().toLowerCase());
}

function isInformationalInspectionAsk(text: string): boolean {
  return (
    /^(what|which|who|when|where|why|how|show|list|summaris[ee]|summarize|count|how many)\b/.test(text) &&
    !/\b(carry(?:ing)?\s*out|perform|conduct|start|begin|complete|finish|submit)\b/.test(text)
  );
}

/** True when the user is asking IVY to perform the inspection, not administer it. */
export function isCarryOutInspectionIntent(
  message: string,
  contextType?: string | null,
): boolean {
  const text = String(message || "").toLowerCase().trim();
  if (!text) return false;

  const aboutInspection = /\binspections?\b/.test(text) || contextType === "inspection";
  if (!aboutInspection) return false;
  if (isInformationalInspectionAsk(text) || isQuestionNotCommand(text)) return false;

  if (/\bcarry(?:ing)?\s*out\b|\bcarried\s*out\b|\bcarryout\b/.test(text)) return true;
  if (/\b(perform|performing|conduct|conducting)\b/.test(text)) return true;
  if (/\b(capture|fill(?:ing)?\s*(?:in|out)|take\s+photos?)\b/.test(text)) return true;
  if (/\bdo(?:ing)?\s+(?:the\s+|this\s+|that\s+)?inspection\b/.test(text)) return true;
  if (/\b(start|begin|commence)\b/.test(text)) {
    const adminCreate =
      /\b(create|add|book|schedule|new)\b/.test(text) &&
      !/\b(carry(?:ing)?\s*out|perform|conduct|capture)\b/.test(text);
    if (!adminCreate) return true;
  }
  if (/\b(complete|finish|submit)\b/.test(text) && !/\breport\b/.test(text)) return true;
  if (/\bmark(?:ed)?\s+(?:as\s+)?(?:complete|completed|in[\s_-]?progress)\b/.test(text)) return true;
  if (/\b(set|move|change)\b.{0,24}\b(in[\s_-]?progress|completed)\b/.test(text)) return true;
  if (contextType === "inspection" && /\b(start|begin|complete|finish|submit)\s+it\b/.test(text)) {
    return true;
  }
  return false;
}
