/**
 * Browser-local snooze preset helpers (Charlie-style).
 * Times are computed in the browser timezone.
 */

export type SnoozePresetId = "1h" | "tomorrow8" | "nextMonday8";

export type SnoozePreset = {
  id: SnoozePresetId;
  label: string;
  until: Date;
};

const MAX_SNOOZE_DAYS = 14;

/** Cap used by both client and server. */
export function maxSnoozeUntil(from = new Date()): Date {
  return new Date(from.getTime() + MAX_SNOOZE_DAYS * 24 * 60 * 60 * 1000);
}

export function assertSnoozeWithinCap(until: Date, from = new Date()): void {
  if (!(until instanceof Date) || Number.isNaN(until.getTime())) {
    throw new Error("Invalid snooze until date");
  }
  if (until.getTime() <= from.getTime()) {
    throw new Error("Snooze until must be in the future");
  }
  if (until.getTime() > maxSnoozeUntil(from).getTime()) {
    throw new Error("Snooze cannot exceed 14 days");
  }
}

/**
 * Build available snooze presets for `now` in local browser time.
 * Next-Monday option is omitted on Sundays (Charlie behaviour).
 */
export function buildSnoozePresets(now = new Date()): SnoozePreset[] {
  const presets: SnoozePreset[] = [];

  const oneHour = new Date(now.getTime() + 60 * 60 * 1000);
  presets.push({ id: "1h", label: "1 hour", until: oneHour });

  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(8, 0, 0, 0);
  if (tomorrow.getTime() <= now.getTime()) {
    tomorrow.setDate(tomorrow.getDate() + 1);
  }
  presets.push({ id: "tomorrow8", label: "Tomorrow 8:00", until: tomorrow });

  // Sunday = 0 — omit next Monday option
  if (now.getDay() !== 0) {
    const nextMon = new Date(now);
    const day = nextMon.getDay(); // 0 Sun … 6 Sat
    const daysUntilMon = day === 0 ? 1 : 8 - day;
    nextMon.setDate(nextMon.getDate() + daysUntilMon);
    nextMon.setHours(8, 0, 0, 0);
    presets.push({ id: "nextMonday8", label: "Next Monday 8:00", until: nextMon });
  }

  return presets.filter((p) => {
    try {
      assertSnoozeWithinCap(p.until, now);
      return true;
    } catch {
      return false;
    }
  });
}

/** Fingerprint for early return of snoozed alerts when content changes. */
export function alertContentFingerprint(input: {
  severity?: string | null;
  title?: string | null;
  href?: string | null;
}): string {
  return `${String(input.severity || "")}|${String(input.title || "")}|${String(input.href || "")}`;
}
