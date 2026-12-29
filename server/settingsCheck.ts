/**
 * Which settings the server needs, and what stops working without each.
 * Only names and reasons are ever reported, never a value.
 */
type Env = Record<string, string | undefined>;

type Setting = {
  /** All of these must be present. */
  names: string[];
  affects: string;
  /** Essential: the live site must not be released without it. */
  essential: boolean;
  /** A reason the value is unusable, when it is present but wrong. */
  problem?: (env: Env) => string | null;
};

const SETTINGS: Setting[] = [
  { names: ["DATABASE_URL"], affects: "everything", essential: true },
  {
    names: ["SESSION_SECRET"],
    affects: "sign-in and links to uploaded files",
    essential: true,
    problem: (env) => ((env.SESSION_SECRET || "").trim().length < 16 ? "is shorter than 16 characters" : null),
  },
  {
    names: ["BASE_URL"],
    affects: "links in emails and text messages",
    essential: true,
    problem: (env) => {
      try {
        const url = new URL(env.BASE_URL || "");
        return url.protocol === "https:" ? null : "must start with https://";
      } catch {
        return "is not a web address";
      }
    },
  },
  { names: ["STRIPE_SECRET_KEY"], affects: "payments and subscriptions", essential: true },
  { names: ["STRIPE_WEBHOOK_SECRET"], affects: "payment confirmations from Stripe", essential: true },
  { names: ["RESEND_API_KEY", "RESEND_FROM_EMAIL"], affects: "all emails, including password resets", essential: false },
  {
    names: ["AI_INTEGRATIONS_OPENAI_API_KEY", "AI_INTEGRATIONS_OPENAI_BASE_URL"],
    affects: "AI analysis, IVY answers and voice notes",
    essential: false,
  },
  { names: ["GOOGLE_MAPS_API_KEY"], affects: "address suggestions and photo location checks", essential: false },
  { names: ["TEXTMAGIC_USERNAME", "TEXTMAGIC_API_KEY"], affects: "text messages", essential: false },
];

export type SettingsReport = {
  ok: boolean;
  /** Essential settings missing or unusable. */
  missing: { names: string[]; affects: string; reason: string }[];
  /** Optional features that are not set up. */
  notSetUp: { names: string[]; affects: string; reason: string }[];
};

export function checkSettings(env: Env = process.env): SettingsReport {
  const missing: SettingsReport["missing"] = [];
  const notSetUp: SettingsReport["notSetUp"] = [];
  for (const setting of SETTINGS) {
    const absent = setting.names.filter((name) => !(env[name] || "").trim());
    const reason = absent.length
      ? `${absent.join(" and ")} ${absent.length === 1 ? "is" : "are"} not set`
      : setting.problem?.(env)
        ? `${setting.names[0]} ${setting.problem(env)}`
        : null;
    if (!reason) continue;
    (setting.essential ? missing : notSetUp).push({ names: setting.names, affects: setting.affects, reason });
  }
  return { ok: missing.length === 0, missing, notSetUp };
}

export function settingsReportLines(report: SettingsReport): string[] {
  const lines: string[] = [];
  for (const item of report.missing) lines.push(`MISSING  ${item.reason} — needed for ${item.affects}`);
  for (const item of report.notSetUp) lines.push(`not set up  ${item.reason} — ${item.affects} will not work`);
  if (lines.length === 0) lines.push("All settings are present.");
  return lines;
}

/** `node dist/index.js --check-settings`: run by a release before the running server is replaced. */
export const CHECK_SETTINGS_FLAG = "--check-settings";
