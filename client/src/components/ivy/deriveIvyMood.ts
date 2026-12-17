/**
 * Derive decorative mascot mood from panel/FAB activity.
 * Moods are visual only (aria-hidden via character when decorative).
 */

export type IvyMood =
  | "idle"
  | "listening"
  | "working"
  | "thinking"
  | "cheering"
  | "alert"
  | "oops"
  | "sleepy"
  | "completed"
  | "needs_decision"
  | "urgent"
  | "paused";

export function deriveIvyMood(input: {
  pending?: boolean;
  justSucceeded?: boolean;
  error?: boolean;
  highCount?: number;
  idleMs?: number;
  paused?: boolean;
}): IvyMood {
  if (input.paused) return "paused";
  if (input.error) return "oops";
  if (input.pending) return "thinking";
  if (input.justSucceeded) return "cheering";
  if ((input.highCount || 0) > 0) return "alert";
  if ((input.idleMs || 0) >= 60_000) return "sleepy";
  return "idle";
}

/** Map mood aliases onto IvyCharacter visual states (Charlie-parity motion). */
export function moodToCharacterState(mood: IvyMood): IvyMood {
  return mood;
}
