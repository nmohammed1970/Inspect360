/** Skip is available for optional intake prompts, never for required title or confirm. */
export function canSkipIvyIntakeStep(
  status: string | null | undefined,
  lastAssistantText: string | null | undefined,
): boolean {
  if (status !== "intake") return false;
  const text = String(lastAssistantText || "").trim();
  if (!text) return false;
  if (/\bthis is required\b/i.test(text)) return false;
  return /\bskip\b/i.test(text) || /\battach a photo\b/i.test(text);
}
