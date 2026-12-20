export type OperatorMaintenanceIntakeUi = {
  status: string;
  pendingField?: string | null;
  needsProperty?: boolean;
  canConfirm?: boolean;
  canSkip?: boolean;
  propertyId?: string | null;
  propertyName?: string | null;
  requestId?: string | null;
};

const LOG_RE =
  /\b(log(?:ged)?|add|create|raise|submit|open)\b[\s\S]{0,40}\b(maintenance|request|repair)\b|\bi want to log\b|\blog it as maintenance\b|\badd (?:it|this) as (?:a )?maintenance\b/i;

const ISSUE_RE =
  /\b(broken|break|broke|leak(?:ing)?|drip(?:ping)?|blocked|blockage|not working|tap|toilet|sink|boiler|radiator|damp|mould|mold|drain)\b/i;

const LIST_RE =
  /\b(show|list|summarise|summarize|how many|urgent|overdue|open)\b[\s\S]{0,40}\bmaintenance\b/i;

export function isOperatorMaintenanceLogIntent(text: string): boolean {
  const value = String(text || "").trim();
  if (!value || LIST_RE.test(value)) return false;
  return LOG_RE.test(value) || ISSUE_RE.test(value);
}

export function displayOperatorMaintenanceMessage(
  text: string,
  intake?: OperatorMaintenanceIntakeUi | null,
): string {
  const value = String(text || "").trim();
  if (
    /^property:[a-zA-Z0-9_-]+$/i.test(value) &&
    intake?.propertyName &&
    !intake.needsProperty
  ) {
    return intake.propertyName;
  }
  return value || text;
}

export function intakeFromMessages(
  rows: Array<{ role?: string; metadataJson?: any }>,
): OperatorMaintenanceIntakeUi | null {
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const meta = rows[i]?.metadataJson;
    if (meta?.maintenanceIntake) return meta.maintenanceIntake as OperatorMaintenanceIntakeUi;
  }
  return null;
}
