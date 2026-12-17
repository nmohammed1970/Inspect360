/** Shared snooze validation (server). */

export const MAX_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

export function assertSnoozeUntilValid(until: Date, now = new Date()): void {
  if (!(until instanceof Date) || Number.isNaN(until.getTime())) {
    throw new Error("Invalid snooze until date");
  }
  if (until.getTime() <= now.getTime()) {
    throw new Error("Snooze until must be in the future");
  }
  if (until.getTime() > now.getTime() + MAX_SNOOZE_MS) {
    throw new Error("Snooze cannot exceed 14 days");
  }
}

export function alertContentFingerprint(input: {
  severity?: string | null;
  title?: string | null;
  href?: string | null;
}): string {
  return `${String(input.severity || "")}|${String(input.title || "")}|${String(input.href || "")}`;
}
