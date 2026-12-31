const PROMPT_PREFIX =
  /^(please (describe|check|pick|confirm|reply|tell|choose|select|provide|enter|share|answer)\b|reply (yes|no)\b|press confirm\b|nothing is submitted\b)/i;

function stripMarkupAndUrls(raw: string): string {
  return String(raw || "")
    .replace(/[*_`]/g, "")
    .replace(/\[[^\]]*\]\([^)]+\)/g, " ")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** True when an IVY paragraph is asking the user to answer or confirm. */
export function isChatFollowUpPrompt(raw: string): boolean {
  const text = stripMarkupAndUrls(raw);
  if (!text) return false;
  if (text.includes("?")) return true;
  if (PROMPT_PREFIX.test(text)) return true;
  if (/\btype skip\b/i.test(text)) return true;
  if (/\bjust skip it\b/i.test(text)) return true;
  if (/^you can attach a photo\b/i.test(text)) return true;
  if (/^please attach a photo\b/i.test(text)) return true;
  if (/\bthis is required\b/i.test(text)) return true;
  return false;
}
