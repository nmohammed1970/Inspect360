/**
 * IVY Charlie Parity Stage 3 — snooze cap + presets + fingerprint.
 * Run: npx tsx server/ivy/ivyCharlieParityStage3.test.ts
 */
import assert from "node:assert/strict";
import { assertSnoozeUntilValid, alertContentFingerprint } from "./snoozeRules";
import {
  buildSnoozePresets,
  assertSnoozeWithinCap,
} from "../../client/src/components/ivy/ivySnoozePresets";

{
  const now = new Date("2026-06-15T12:00:00");
  assert.doesNotThrow(() =>
    assertSnoozeUntilValid(new Date(now.getTime() + 60 * 60 * 1000), now),
  );
  assert.throws(
    () => assertSnoozeUntilValid(new Date(now.getTime() - 1000), now),
    /future/i,
  );
  assert.throws(
    () =>
      assertSnoozeUntilValid(
        new Date(now.getTime() + 15 * 24 * 60 * 60 * 1000),
        now,
      ),
    /14 days/i,
  );
}

{
  // Wednesday — includes next Monday
  const wed = new Date(2026, 5, 17, 12, 0, 0); // local Wed Jun 17 2026
  assert.equal(wed.getDay(), 3);
  const presets = buildSnoozePresets(wed);
  assert.ok(presets.some((p) => p.id === "1h"));
  assert.ok(presets.some((p) => p.id === "tomorrow8"));
  assert.ok(presets.some((p) => p.id === "nextMonday8"));
  for (const p of presets) {
    assert.doesNotThrow(() => assertSnoozeWithinCap(p.until, wed));
  }
}

{
  // Sunday — omit next Monday
  const sun = new Date(2026, 5, 21, 12, 0, 0);
  assert.equal(sun.getDay(), 0);
  const presets = buildSnoozePresets(sun);
  assert.equal(presets.some((p) => p.id === "nextMonday8"), false);
}

{
  const a = alertContentFingerprint({
    severity: "high",
    title: "Leak",
    href: "/maintenance/1",
  });
  const b = alertContentFingerprint({
    severity: "high",
    title: "Leak",
    href: "/maintenance/1",
  });
  const c = alertContentFingerprint({
    severity: "urgent",
    title: "Leak",
    href: "/maintenance/1",
  });
  assert.equal(a, b);
  assert.notEqual(a, c);
}

console.log("ivyCharlieParityStage3.test.ts: all assertions passed");
