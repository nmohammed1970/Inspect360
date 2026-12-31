/** The one line a report carries when AI wrote any of its notes. Null when it wrote none. */
export function aiNotesStatement(entries: Array<{ aiNoteStatus?: string | null }>): string | null {
  const marked = entries.filter((entry) => entry?.aiNoteStatus);
  if (marked.length === 0) return null;
  return marked.every((entry) => entry.aiNoteStatus === "reviewed")
    ? "AI assisted with the notes in this report. They were reviewed by the inspector."
    : "AI assisted with the notes in this report.";
}
