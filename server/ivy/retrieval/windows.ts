/**
 * Deterministic deadline window calculators for IVY monitoring.
 * Pure functions — AI never invents windows.
 */

export type DeadlineWindowKey =
  | "d30"
  | "d14"
  | "d7"
  | "d3"
  | "d0"
  | "overdue"
  | "stale"
  | "immediate";

export type WindowMatch = {
  windowKey: DeadlineWindowKey;
  daysUntilDue: number;
  severity: "info" | "medium" | "high" | "urgent" | "safety";
};

const MS_DAY = 24 * 60 * 60 * 1000;

export function zonedLocalDateTimeToUtc(
  local: { year: number; month: number; day: number; hour: number; minute: number },
  timeZone: string,
): Date {
  const desiredAsUtc = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
    0,
  );
  let candidate = desiredAsUtc;
  for (let attempt = 0; attempt < 4; attempt++) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(candidate));
    const value = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((part) => part.type === type)?.value);
    const representedAsUtc = Date.UTC(
      value("year"),
      value("month") - 1,
      value("day"),
      value("hour"),
      value("minute"),
      0,
    );
    const correction = desiredAsUtc - representedAsUtc;
    if (correction === 0) return new Date(candidate);
    candidate += correction;
  }
  const resolved = new Date(candidate);
  if (Number.isNaN(resolved.getTime())) {
    throw new Error(`Invalid local date/time for ${timeZone}`);
  }
  return resolved;
}

/** Start of local calendar day in a given IANA timezone (approximation via Intl). */
export function startOfDayInTz(date: Date, timeZone: string): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = Number(parts.find((p) => p.type === "year")?.value);
  const m = Number(parts.find((p) => p.type === "month")?.value);
  const d = Number(parts.find((p) => p.type === "day")?.value);
  // Use UTC noon to avoid DST edge when converting back
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
}

/** Whole days from `now` to `due` (negative = overdue). Uses date-only in TZ. */
export function daysUntilDue(due: Date, now: Date, timeZone = "Europe/London"): number {
  const a = startOfDayInTz(now, timeZone).getTime();
  const b = startOfDayInTz(due, timeZone).getTime();
  return Math.round((b - a) / MS_DAY);
}

/**
 * Pick the tightest matching reminder window for a due date.
 * windowsDays should be sorted descending (e.g. [30,14,7,3,0]).
 * Returns overdue when daysUntil < 0.
 */
export function matchDeadlineWindow(
  due: Date | string | null | undefined,
  now: Date,
  windowsDays: number[],
  timeZone = "Europe/London",
): WindowMatch | null {
  if (!due) return null;
  const dueDate = due instanceof Date ? due : new Date(due);
  if (Number.isNaN(dueDate.getTime())) return null;

  const days = daysUntilDue(dueDate, now, timeZone);
  if (days < 0) {
    return {
      windowKey: "overdue",
      daysUntilDue: days,
      severity: days <= -7 ? "urgent" : "high",
    };
  }

  const sorted = [...windowsDays].filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => b - a);
  // Find smallest window that still covers `days` (i.e. days <= window)
  let matched: number | null = null;
  for (const w of [...sorted].sort((a, b) => a - b)) {
    if (days <= w) {
      matched = w;
      break;
    }
  }
  if (matched === null) return null;

  const windowKey: DeadlineWindowKey =
    matched === 0 ? "d0" : matched === 3 ? "d3" : matched === 7 ? "d7" : matched === 14 ? "d14" : matched === 30 ? "d30" : (`d${matched}` as DeadlineWindowKey);

  let severity: WindowMatch["severity"] = "info";
  if (matched === 0) severity = "high";
  else if (matched <= 3) severity = "urgent";
  else if (matched <= 7) severity = "high";
  else if (matched <= 14) severity = "medium";

  return { windowKey, daysUntilDue: days, severity };
}

/** Stale when last activity older than thresholdDays. */
export function matchStaleWindow(
  lastActivityAt: Date | string | null | undefined,
  now: Date,
  thresholdDays: number,
): WindowMatch | null {
  if (!lastActivityAt) return null;
  const last = lastActivityAt instanceof Date ? lastActivityAt : new Date(lastActivityAt);
  if (Number.isNaN(last.getTime())) return null;
  const ageDays = Math.floor((now.getTime() - last.getTime()) / MS_DAY);
  if (ageDays < thresholdDays) return null;
  return {
    windowKey: "stale",
    daysUntilDue: -ageDays,
    severity: ageDays >= thresholdDays * 2 ? "high" : "medium",
  };
}

export function isInQuietHours(
  now: Date,
  timeZone: string,
  quietStart: number,
  quietEnd: number,
): boolean {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "numeric",
      hour12: false,
    }).format(now),
  );
  if (quietStart === quietEnd) return false;
  if (quietStart < quietEnd) {
    return hour >= quietStart && hour < quietEnd;
  }
  // wraps midnight e.g. 22–7
  return hour >= quietStart || hour < quietEnd;
}
