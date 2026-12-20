export type TenantRentBucket = "overdue" | "scheduled" | "paid" | "other";

export function tenantRentBucket(
  status: string | null | undefined,
  dueDate?: string | Date | null,
  today: Date = new Date(),
): TenantRentBucket {
  const value = String(status || "").toLowerCase();
  if (value === "paid") return "paid";
  if (value === "overdue") return "overdue";
  if (value === "reversed" || value === "adjusted") return "other";

  if (value === "due" || value === "part_paid" || value === "scheduled") {
    if (isPastDue(dueDate, today) && value !== "scheduled") return "overdue";
    if (value === "scheduled" && isPastDue(dueDate, today)) return "overdue";
    return "scheduled";
  }

  if (isPastDue(dueDate, today)) return "overdue";
  return "scheduled";
}

export function countOverdueCharges(
  charges: Array<{ status?: string | null; dueDate?: string | Date | null }>,
  today: Date = new Date(),
): number {
  return charges.filter((charge) => tenantRentBucket(charge.status, charge.dueDate, today) === "overdue").length;
}

function isPastDue(dueDate: string | Date | null | undefined, today: Date): boolean {
  if (!dueDate) return false;
  const due = new Date(dueDate);
  if (Number.isNaN(due.getTime())) return false;
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const startDue = new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime();
  return startDue < startToday;
}

export function leaseProgress(
  startValue: string | Date | null | undefined,
  endValue: string | Date | null | undefined,
  today: Date = new Date(),
): { percent: number; daysLeft: number | null } | null {
  if (!startValue || !endValue) return null;
  const start = new Date(startValue);
  const end = new Date(endValue);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end.getTime() <= start.getTime()) {
    return null;
  }
  const now = today.getTime();
  const percent = Math.min(100, Math.max(0, ((now - start.getTime()) / (end.getTime() - start.getTime())) * 100));
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const startEnd = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  const daysLeft = Math.round((startEnd.getTime() - startToday.getTime()) / 86_400_000);
  return { percent, daysLeft };
}

export function leaseMonthsLeft(
  endValue: string | Date | null | undefined,
  today: Date = new Date(),
): number | null {
  if (!endValue) return null;
  const end = new Date(endValue);
  if (Number.isNaN(end.getTime())) return null;
  let months = (end.getFullYear() - today.getFullYear()) * 12 + (end.getMonth() - today.getMonth());
  if (end.getDate() < today.getDate()) months -= 1;
  return months;
}

export function leaseRemainingLabel(
  endValue: string | Date | null | undefined,
  endLabel: string,
  today: Date = new Date(),
): string {
  if (!endValue) return "Not specified";
  const end = new Date(endValue);
  if (Number.isNaN(end.getTime())) return "Not specified";
  if (today.getTime() >= end.getTime()) return "Ended";
  const months = leaseMonthsLeft(end, today) ?? 0;
  const remaining =
    months < 1 ? "Less than a month left" : months === 1 ? "1 month left" : `${months} months left`;
  return `${remaining} · ends ${endLabel}`;
}

const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function parseCalendarDay(
  value: string | Date | null | undefined,
): { year: number; month: number; day: number } | null {
  if (!value) return null;
  const raw = typeof value === "string" ? value : value.toISOString();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (match) {
    return { year: Number(match[1]), month: Number(match[2]) - 1, day: Number(match[3]) };
  }
  const due = new Date(value);
  if (Number.isNaN(due.getTime())) return null;
  return { year: due.getFullYear(), month: due.getMonth(), day: due.getDate() };
}

export function calendarDayDiff(
  dueDate: string | Date | null | undefined,
  today: Date = new Date(),
): number | null {
  const due = parseCalendarDay(dueDate);
  if (!due) return null;
  const startToday = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const startDue = Date.UTC(due.year, due.month, due.day);
  return Math.round((startDue - startToday) / 86_400_000);
}

function dayCountLabel(days: number): string {
  const count = Math.abs(days);
  return count === 1 ? "1 day" : `${count} days`;
}

export function chargeWhenLabel(
  bucket: TenantRentBucket,
  dueDate: string | Date | null | undefined,
  today: Date = new Date(),
): string {
  const days = calendarDayDiff(dueDate, today);
  if (days == null) return "";
  if (bucket === "overdue") return `${dayCountLabel(days)} late`;
  if (bucket === "scheduled") {
    if (days === 0) return "Due today";
    if (days < 0) return `${dayCountLabel(days)} late`;
    return `Due in ${dayCountLabel(days)}`;
  }
  return "";
}

export function dueDayHint(dueDate: string | Date | null | undefined): string {
  const due = parseCalendarDay(dueDate);
  if (!due) return "Current tenancy rent";
  const day = due.day;
  const suffix =
    day % 10 === 1 && day % 100 !== 11
      ? "st"
      : day % 10 === 2 && day % 100 !== 12
        ? "nd"
        : day % 10 === 3 && day % 100 !== 13
          ? "rd"
          : "th";
  return `Due on the ${day}${suffix}`;
}

export function nextDueHint(
  dueDate: string | Date | null | undefined,
  today: Date = new Date(),
): string {
  const days = calendarDayDiff(dueDate, today);
  if (days == null) return "Upcoming charge";
  if (days < 0) return "Overdue";
  if (days === 0) return "Due today";
  return `In ${dayCountLabel(days)}`;
}

export function nextDueProgress(
  dueDate: string | Date | null | undefined,
  today: Date = new Date(),
): number {
  const days = calendarDayDiff(dueDate, today);
  if (days == null) return 0;
  if (days <= 0) return 100;
  return Math.max(8, Math.min(100, ((31 - Math.min(days, 31)) / 31) * 100));
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatHandoffDate(value: string | Date | null | undefined): string {
  const day = parseCalendarDay(value);
  if (!day) return "—";
  return `${day.day} ${MONTHS_SHORT[day.month]} ${day.year}`;
}

export function rentChargeTitle(
  dueDate: string | Date | null | undefined,
  type?: string | null,
): string {
  if (!dueDate) return String(type || "Rent").replace(/_/g, " ");
  const due = parseCalendarDay(dueDate);
  if (!due) return String(type || "Rent").replace(/_/g, " ");
  const typeLabel = String(type || "rent").replace(/_/g, " ").toLowerCase();
  if (typeLabel.includes("rent")) {
    return `${MONTHS_LONG[due.month]} ${due.year} rent`;
  }
  return `${MONTHS_LONG[due.month]} ${due.year} ${typeLabel}`;
}
