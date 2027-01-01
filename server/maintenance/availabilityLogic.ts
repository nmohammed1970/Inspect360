export type AvailabilitySlot = {
  weekday: number;
  startTime: string;
  endTime: string;
  isAvailable: boolean;
};

export type UnavailabilityBlock = {
  startsAt: Date | string;
  endsAt: Date | string;
  fullDay?: boolean | null;
  kind?: string | null;
  weekday?: number | null;
};

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function parseTimeToMinutes(value: string): number | null {
  const match = TIME_RE.exec(String(value || "").trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function isValidAvailabilitySlot(slot: Partial<AvailabilitySlot>): boolean {
  if (!Number.isInteger(slot.weekday) || (slot.weekday as number) < 0 || (slot.weekday as number) > 6) {
    return false;
  }
  if (parseTimeToMinutes(String(slot.startTime || "")) == null) return false;
  if (parseTimeToMinutes(String(slot.endTime || "")) == null) return false;
  return true;
}

/** Working hours are UK clock times, whatever time zone the server runs in. */
export const WORKING_TIME_ZONE = "Europe/London";

const clockParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: WORKING_TIME_ZONE,
  weekday: "short",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The day and time on a UK clock at this moment. `day` is YYYY-MM-DD. */
export function ukClock(date: Date): { weekday: number; minutes: number; hour: number; day: string } {
  const parts = Object.fromEntries(clockParts.formatToParts(date).map((part) => [part.type, part.value]));
  const hour = Number(parts.hour);
  return {
    weekday: WEEKDAYS.indexOf(parts.weekday),
    hour,
    minutes: hour * 60 + Number(parts.minute),
    day: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

/** Overnight windows (end < start) span midnight into the next calendar day. */
export function isInsideWorkingWindow(now: Date, slot: AvailabilitySlot): boolean {
  if (!slot.isAvailable) return false;
  const start = parseTimeToMinutes(slot.startTime);
  const end = parseTimeToMinutes(slot.endTime);
  if (start == null || end == null) return false;
  const { weekday, minutes } = ukClock(now);

  if (start === end) {
    return weekday === slot.weekday;
  }

  if (start < end) {
    return weekday === slot.weekday && minutes >= start && minutes < end;
  }

  // Overnight: weekday evening through the following morning
  if (weekday === slot.weekday && minutes >= start) return true;
  const nextWeekday = (slot.weekday + 1) % 7;
  if (weekday === nextWeekday && minutes < end) return true;
  return false;
}

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

export function overlapsUnavailability(now: Date, block: UnavailabilityBlock): boolean {
  const start = asDate(block.startsAt);
  const end = asDate(block.endsAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false;

  if (block.kind === "recurring" && Number.isInteger(block.weekday)) {
    const clock = ukClock(now);
    if (clock.weekday !== block.weekday) return false;
    if (block.fullDay) return true;
    const minutes = clock.minutes;
    const startMin = ukClock(start).minutes;
    const endMin = ukClock(end).minutes;
    if (startMin <= endMin) return minutes >= startMin && minutes < endMin;
    return minutes >= startMin || minutes < endMin;
  }

  if (block.fullDay) {
    // Any part of today, by the UK calendar. The end moment itself is not included.
    const today = ukClock(now).day;
    return ukClock(start).day <= today && ukClock(new Date(end.getTime() - 1)).day >= today;
  }

  return now >= start && now < end;
}

/**
 * A member with no working hours set can be offered a job at any time: most teams never fill
 * them in, and leaving them out must not stop jobs being offered. Time off still counts.
 */
export function isMemberAvailableAt(input: {
  slots: AvailabilitySlot[];
  unavailability: UnavailabilityBlock[];
  now?: Date;
  certificatesExpired?: boolean;
}): { available: boolean; reason: string } {
  const now = input.now ?? new Date();
  if (input.certificatesExpired) {
    return { available: false, reason: "certificate_expired" };
  }
  const inHours = !input.slots.length || input.slots.some((slot) => isInsideWorkingWindow(now, slot));
  if (!inHours) {
    return { available: false, reason: "outside_working_hours" };
  }
  const blocked = input.unavailability.some((block) => overlapsUnavailability(now, block));
  if (blocked) {
    return { available: false, reason: "unavailable" };
  }
  return { available: true, reason: "available" };
}

export function skillMatchesCategory(skills: string[] | null | undefined, category: string | null | undefined): boolean {
  const cat = String(category || "").trim().toLowerCase();
  if (!cat) return true;
  const list = (skills || []).map((s) => String(s).trim().toLowerCase()).filter(Boolean);
  if (!list.length) return true;
  // "Plumber" does "Plumbing", and "Electrician" does "Electrical": compare how the words start.
  const starts = (text: string) => (text.match(/[a-z]{4,}/g) || []).filter((word) => !/^(general|repairs?|water|areas?|services?)$/.test(word)).map((word) => word.slice(0, 5));
  const wanted = starts(cat);
  if (!wanted.length && cat.length > 3) return true;
  return list.some((skill) => skill === cat || skill.includes(cat) || cat.includes(skill) || starts(skill).some((word) => wanted.includes(word)));
}
