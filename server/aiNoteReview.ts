/** Keeps track of notes that hold AI-written text nobody has read yet. */
import { and, eq, inArray, sql } from "drizzle-orm";
import { inspectionEntries, inspections, type InspectionEntry } from "@shared/schema";
import { db } from "./db";

export type AiNoteStatus = "unreviewed" | "reviewed";

/** AI text was handed to the app for one point. It counts once it is saved into a note. */
export async function rememberAiNote(inspectionId: string, text: string) {
  await db
    .update(inspections)
    .set({ aiPendingNotes: sql`array_append(coalesce(${inspections.aiPendingNotes}, '{}'), ${text})` })
    .where(eq(inspections.id, inspectionId));
}

/**
 * What a saved note means for its mark: AI text arriving makes it unreviewed, and any other change
 * to an unreviewed note is the inspector reviewing it. Undefined leaves the mark as it is.
 */
export async function aiNoteStatusOnSave(
  inspectionId: string,
  previous: Pick<InspectionEntry, "note" | "aiNoteStatus"> | undefined,
  note: string | null | undefined,
): Promise<AiNoteStatus | undefined> {
  if (note === undefined || (note ?? "") === (previous?.note ?? "")) return undefined;
  if (note) {
    const [inspection] = await db
      .select({ pending: inspections.aiPendingNotes })
      .from(inspections)
      .where(eq(inspections.id, inspectionId));
    const arrived = inspection?.pending?.find((text) => note.includes(text));
    if (arrived) {
      await db
        .update(inspections)
        .set({ aiPendingNotes: sql`array_remove(${inspections.aiPendingNotes}, ${arrived})` })
        .where(eq(inspections.id, inspectionId));
      return "unreviewed";
    }
  }
  return previous?.aiNoteStatus === "unreviewed" ? "reviewed" : undefined;
}

/** The inspector has read these notes (all of the inspection's, unless some are named). */
export async function confirmAiNotes(inspectionId: string, entryIds?: string[]): Promise<number> {
  const confirmed = await db
    .update(inspectionEntries)
    .set({ aiNoteStatus: "reviewed", updatedAt: new Date() })
    .where(and(
      eq(inspectionEntries.inspectionId, inspectionId),
      eq(inspectionEntries.aiNoteStatus, "unreviewed"),
      entryIds ? inArray(inspectionEntries.id, entryIds) : undefined,
    ))
    .returning({ id: inspectionEntries.id });
  return confirmed.length;
}
