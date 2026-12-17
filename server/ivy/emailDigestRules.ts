/**
 * Pure timing / eligibility rules for IVY email digests.
 */

import { isHighSeverity, type AttentionItem } from "./attentionRules";

export type EmailSettingsLike = {
  morningEnabled: boolean;
  morningHour: number;
  morningMinute: number;
  daysMask: number;
  urgentEnabled: boolean;
  lastMorningSentOn?: string | Date | null;
  lastUrgentSentAt?: Date | string | null;
  timezone?: string | null;
};

/** Local wall-clock parts in a timezone (best-effort via Intl). */
export function localParts(
  now: Date,
  timeZone: string,
): { year: number; month: number; day: number; hour: number; minute: number; weekday: number; dateKey: string } {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(now).map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  return {
    year,
    month,
    day,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    weekday: weekdayMap[parts.weekday] ?? now.getUTCDay(),
    dateKey: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
  };
}

export function isDayEnabled(daysMask: number, weekday: number): boolean {
  return ((daysMask >> weekday) & 1) === 1;
}

/**
 * Morning is due when enabled, day matches, local time is at/after scheduled
 * time within a 3-hour grace window, and not already sent today.
 */
export function isMorningDue(settings: EmailSettingsLike, now: Date): boolean {
  if (!settings.morningEnabled) return false;
  const tz = settings.timezone || "Europe/London";
  const local = localParts(now, tz);
  if (!isDayEnabled(settings.daysMask, local.weekday)) return false;

  const last =
    settings.lastMorningSentOn == null
      ? null
      : String(settings.lastMorningSentOn).slice(0, 10);
  if (last === local.dateKey) return false;

  const scheduledMinutes = settings.morningHour * 60 + settings.morningMinute;
  const nowMinutes = local.hour * 60 + local.minute;
  if (nowMinutes < scheduledMinutes) return false;
  if (nowMinutes > scheduledMinutes + 180) return false; // 3h grace
  return true;
}

/**
 * Urgent: enabled, at least one high item, not sent in last hour,
 * and (optionally) not while recently active.
 */
export function isUrgentDue(
  settings: EmailSettingsLike,
  now: Date,
  highItems: AttentionItem[],
  recentlyActive = false,
): boolean {
  if (!settings.urgentEnabled) return false;
  if (recentlyActive) return false;
  if (!highItems.some((i) => isHighSeverity(i.severity))) return false;
  if (settings.lastUrgentSentAt) {
    const last = new Date(settings.lastUrgentSentAt).getTime();
    if (Number.isFinite(last) && now.getTime() - last < 60 * 60 * 1000) return false;
  }
  return true;
}

export function morningItems(items: AttentionItem[]): AttentionItem[] {
  return items
    .filter((i) => {
      const s = String(i.severity || "").toLowerCase();
      return s === "safety" || s === "urgent" || s === "high" || s === "medium";
    })
    .slice(0, 10);
}

export function urgentItems(items: AttentionItem[]): AttentionItem[] {
  return items.filter((i) => isHighSeverity(i.severity)).slice(0, 10);
}

export function buildDigestHtml(input: {
  kind: "morning" | "urgent" | "test";
  recipientName: string;
  items: AttentionItem[];
  offUrl?: string;
}): { subject: string; html: string } {
  const title =
    input.kind === "urgent"
      ? "IVY urgent attention"
      : input.kind === "test"
        ? "IVY test digest"
        : "IVY morning briefing";
  const rows = input.items
    .map(
      (i) =>
        `<li style="margin-bottom:8px;"><strong style="text-transform:uppercase;font-size:11px;color:#666;">${escapeHtml(i.severity)}</strong> — ${escapeHtml(i.title)}</li>`,
    )
    .join("");
  const off = input.offUrl
    ? `<p style="margin-top:24px;font-size:12px;color:#888;"><a href="${escapeHtml(input.offUrl)}">Turn off IVY emails</a></p>`
    : "";
  const html = `<!DOCTYPE html><html><body style="font-family:system-ui,sans-serif;max-width:600px;margin:0 auto;padding:20px;background:#f5f5f5;">
  <div style="background:#fff;border-radius:8px;padding:24px;">
    <h1 style="margin:0 0 8px;font-size:20px;color:#1a1a1a;">${escapeHtml(title)}</h1>
    <p style="margin:0 0 16px;color:#555;">Hi ${escapeHtml(input.recipientName)},</p>
    <p style="margin:0 0 16px;color:#555;">Here is what needs attention in Inspect360:</p>
    <ul style="padding-left:20px;margin:0 0 16px;">${rows || "<li>Nothing urgent right now.</li>"}</ul>
    <p style="margin:0;font-size:13px;color:#888;">Open Inspect360 → IVY Workspace for details. No tenant message bodies are included.</p>
    ${off}
  </div></body></html>`;
  return { subject: title, html };
}

function escapeHtml(s: string): string {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
