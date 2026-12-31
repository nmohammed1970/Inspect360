/**
 * IVY Charlie Parity Stage 5 — mood derivation.
 * Run: npx tsx server/ivy/ivyCharlieParityStage5.test.ts
 */
import assert from "node:assert/strict";
import {
  deriveIvyMood,
  moodToCharacterState,
} from "../../client/src/components/ivy/deriveIvyMood";

{
  assert.equal(deriveIvyMood({ pending: true }), "thinking");
  assert.equal(deriveIvyMood({ justSucceeded: true }), "cheering");
  assert.equal(deriveIvyMood({ error: true }), "oops");
  assert.equal(deriveIvyMood({ highCount: 2 }), "alert");
  assert.equal(deriveIvyMood({ idleMs: 60_000 }), "sleepy");
  assert.equal(deriveIvyMood({ paused: true }), "paused");
  assert.equal(deriveIvyMood({}), "idle");
  // Priority: error beats pending
  assert.equal(deriveIvyMood({ pending: true, error: true }), "oops");
  // paused beats highCount
  assert.equal(deriveIvyMood({ paused: true, highCount: 9 }), "paused");
}

{
  // Moods keep their own Charlie-parity motion classes (no collapse to paused/working).
  assert.equal(moodToCharacterState("thinking"), "thinking");
  assert.equal(moodToCharacterState("cheering"), "cheering");
  assert.equal(moodToCharacterState("alert"), "alert");
  assert.equal(moodToCharacterState("oops"), "oops");
  assert.equal(moodToCharacterState("sleepy"), "sleepy");
  assert.equal(moodToCharacterState("idle"), "idle");
}

console.log("ivyCharlieParityStage5.test.ts: all assertions passed");
