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
  /** Org-level gate for IVY morning/urgent email digests (default OFF). */
  emailDigestsEnabled: boolean;
};

export const DEFAULT_MONITOR_RULES: IvyMonitorRules = {
  reminderWindowsDays: [30, 14, 7, 3, 0],
  staleTaskDays: 7,
  quietHoursStart: 22,
  quietHoursEnd: 7,
  notifyCriticalInApp: true,
  notifyBriefingInApp: true,
  escalateSafetyAlways: true,
  emailDigestsEnabled: false,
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
    emailDigestsEnabled: r.emailDigestsEnabled === true,
  };
}

/** Roles that may see rent/finance balances in IVY Ask / Pulse. */
export function canViewIvyFinance(role: string | null | undefined): boolean {
  const r = String(role || "").toLowerCase();
  return r === "owner" || r === "compliance" || r === "clerk";
}

export type IvyStage1Rules = {
  tenantCoordinationEnabled: boolean;
  autoContractorOffersEnabled: boolean;
  evidenceClosureEnforced: boolean;
  contractorAcceptanceTimeoutMinutes: number;
  routineFollowUpHours: number;
};

export const DEFAULT_STAGE1_RULES: IvyStage1Rules = {
  tenantCoordinationEnabled: false,
  autoContractorOffersEnabled: false,
  evidenceClosureEnforced: true,
  contractorAcceptanceTimeoutMinutes: 60,
  routineFollowUpHours: 24,
};

export function isMaintenanceAutopilotPipelineEnabled(
  rulesJson: Record<string, unknown> | null | undefined,
): boolean {
  return rulesJson?.maintenance_autopilot_pipeline === true;
}

export function resolveStage1Rules(
  rulesJson: Record<string, unknown> | null | undefined,
): IvyStage1Rules {
  const rules = rulesJson || {};
  return {
    tenantCoordinationEnabled: rules.stage1_tenant_coordination === true,
    autoContractorOffersEnabled: rules.stage1_auto_contractor_offers === true,
    evidenceClosureEnforced: rules.stage1_evidence_closure_enforced !== false,
    contractorAcceptanceTimeoutMinutes:
      typeof rules.stage1_contractor_acceptance_timeout_minutes === "number"
        ? Math.max(5, Math.floor(rules.stage1_contractor_acceptance_timeout_minutes))
        : DEFAULT_STAGE1_RULES.contractorAcceptanceTimeoutMinutes,
    routineFollowUpHours:
      typeof rules.stage1_routine_follow_up_hours === "number"
        ? Math.max(1, Math.floor(rules.stage1_routine_follow_up_hours))
        : DEFAULT_STAGE1_RULES.routineFollowUpHours,
  };
}
