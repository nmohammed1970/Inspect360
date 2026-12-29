import type OpenAI from "openai";
import { getChatModel } from "./aiModels";
import { UK_ENGLISH_REPORTING_PROMPT } from "@shared/inspectionNoteSections";

const MAX_NOTE = 4_000;

/** Older versions saved this text when the AI failed, so it counts as missing. */
export const isMissingNotesComparison = (text: unknown) =>
  typeof text !== "string" || !text.trim() || text.startsWith("[AI Comparison Unavailable]");

const promptFor = (checkInNote: string, checkOutNote: string) => `You are a professional UK BTR property inspector. Compare the check-in and check-out inspection notes and identify every change, damage and condition difference between them.

${UK_ENGLISH_REPORTING_PROMPT}

CHECK-IN NOTES (baseline condition at move-in):
${checkInNote.slice(0, MAX_NOTE)}

CHECK-OUT NOTES (current condition at move-out):
${checkOutNote.slice(0, MAX_NOTE)}

Cover:
1. What was in good condition at check-in and is now damaged, broken or missing
2. New damage or problems that were not there at check-in
3. What was damaged at check-in and is now repaired or improved
4. Changes in condition descriptions, such as "good" to "poor" or "clean" to "dirty"

Use bullet points, 100 to 150 words in total. Focus on differences that matter for tenant liability. Only use what the notes say.

Respond with ONLY valid JSON, no markdown: {"notes_comparison": "• Point 1\\n• Point 2"}`;

function readComparison(text: string): string | null {
  const json = text.replace(/\*\*/g, "").match(/\{[\s\S]*\}/);
  if (!json) return null;
  try {
    const value = JSON.parse(json[0])?.notes_comparison;
    return typeof value === "string" && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

/** Asks once, and once more if the answer cannot be used. Returns null when both fail. */
export async function generateNotesComparison(client: OpenAI, checkInNote: string, checkOutNote: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await client.responses.create({
      model: getChatModel(),
      input: [{ role: "user", content: [{ type: "input_text", text: promptFor(checkInNote, checkOutNote) }] }],
      max_output_tokens: 600,
    });
    const comparison = readComparison(response.output_text || "");
    if (comparison) return comparison;
  }
  return null;
}
