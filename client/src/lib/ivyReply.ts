const LABEL = /\[(fact|recommendation|recommended|inference|assumption|gap)\]\s*:?\s*/gi;
const RECOMMENDED = /^\s*(?:[-*+]|\d+\.)?\s*(?:\*\*)?\[(?:recommendation|recommended)\]/i;
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*";
const DAY = `\\d{1,2}\\s+${MONTH}(?:\\s+\\d{4})?|\\d{4}-\\d{2}-\\d{2}(?:T[\\d:.]+Z?)?`;
/** "Updated 28 Nov 2026." at the end of a line: when the record was saved, not something to act on. */
const SAVED_ON = new RegExp(`\\s*\\(?(?:last\\s+)?updated(?:\\s+(?:at|on))?:?\\s+(?:${DAY})(?:\\s*(?:,|and|&)\\s*(?:${DAY}))*\\)?\\.?\\s*$`, "i");
const NEXT_HEADING = "## What to do next";

/**
 * Tidies an IVY answer for reading, including answers saved before the wording rules changed:
 * drops the [Fact] / [Recommendation] labels and saved-on dates, and moves recommendations
 * under their own heading.
 */
export function tidyIvyReply(content: string): string {
  const lines = String(content || "").replace(/\r\n/g, "\n").split("\n");
  if (!lines.some((line) => line.search(LABEL) >= 0)) return String(content || "");

  const clean = (line: string) => line.replace(LABEL, "").replace(SAVED_ON, "").trimEnd();
  const kept: string[] = [];
  const next: string[] = [];
  for (const line of lines) {
    if (RECOMMENDED.test(line)) next.push(`- ${clean(line).replace(/^\s*(?:[-*+]|\d+\.)\s*/, "")}`);
    else kept.push(clean(line));
  }
  const body = kept.join("\n").trim();
  return next.length ? `${body}\n\n${NEXT_HEADING}\n${next.join("\n")}` : body;
}
