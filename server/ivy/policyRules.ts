/**
 * Typed helpers for ivyPolicies.rulesJson — monitoring, briefing, notifications.
 */

export type IvyMonitorRules = {
  reminderWindowsDays: number[];
  /** Days without meaningful update before a task is "stale" */
  staleTaskDays: number;
  /** Quiet hours (local TZ from policy.briefingTimezone) */
  quietHoursStart: number;
  quietHoursEnd: number;
  notifyCriticalInApp: boolean;
  notifyBriefingInApp: boolean;
  escalateSafetyAlways: boolean;
};

export const DEFAULT_MONITOR_RULES: IvyMonitorRules = {
  reminderWindowsDays: [30, 14, 7, 3, 0],
  staleTaskDays: 7,
  quietHoursStart: 22,
  quietHoursEnd: 7,
  notifyCriticalInApp: true,
  notifyBriefingInApp: true,
  escalateSafetyAlways: true,
};

export function resolveMonitorRules(rulesJson: Record<string, unknown> | null | undefined): IvyMonitorRules {
  const r = rulesJson || {};
  const windows = Array.isArray(r.reminderWindowsDays)
    ? (r.reminderWindowsDays as unknown[]).map(Number).filter((n) => Number.isFinite(n) && n >= 0)
    : DEFAULT_MONITOR_RULES.reminderWindowsDays;
  return {
    reminderWindowsDays: windows.length ? windows : DEFAULT_MONITOR_RULES.reminderWindowsDays,
    staleTaskDays:
      typeof r.staleTaskDays === "number" && r.staleTaskDays >= 1
        ? Math.floor(r.staleTaskDays)
        : DEFAULT_MONITOR_RULES.staleTaskDays,
    quietHoursStart:
      typeof r.quietHoursStart === "number" ? Math.min(23, Math.max(0, Math.floor(r.quietHoursStart))) : 22,
    quietHoursEnd:
      typeof r.quietHoursEnd === "number" ? Math.min(23, Math.max(0, Math.floor(r.quietHoursEnd))) : 7,
    notifyCriticalInApp: r.notifyCriticalInApp !== false,
    notifyBriefingInApp: r.notifyBriefingInApp !== false,
    escalateSafetyAlways: r.escalateSafetyAlways !== false,
  };
}

/** Roles that may see rent/finance balances in IVY Ask / Pulse. */
export function canViewIvyFinance(role: string | null | undefined): boolean {
  const r = String(role || "").toLowerCase();
  return r === "owner" || r === "compliance" || r === "clerk";
}
