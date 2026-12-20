import {
  advanceIntakeDraft,
  emptyIntakeDraft,
  type IntakeDraft,
} from "../maintenance/intakeCollector";

export const IVY_MAINTENANCE_OFFER =
  "Do you want me to add this as a maintenance request? Reply yes to log it, or no if the suggestions are enough.";

export const IVY_MAINTENANCE_DECLINED =
  "Okay, I have not logged a maintenance request. Tell me if you want to add it later, or ask about anything else on your property.";

const ISSUE_RE =
  /\b(broken|break|broke|leak(?:ing)?|drip(?:ping)?|blocked|blockage|not working|won't|wont|no hot water|no heating|tap|tab|toilet|sink|boiler|radiator|socket|fuse|damp|mould|mold|window|door lock|drain|flush)\b/i;

const STATUS_RE =
  /\b(status|progress|update|updates|open requests?|my requests?|existing request)\b/i;

const YES_RE =
  /^(yes|yeah|yep|yup|ok|okay|please|sure|do it|log it|add it|submit|confirm)\b/i;

const LOG_RE =
  /\b(log(?:ged)?|add|create|raise|submit|open)\b[\s\S]{0,40}\b(maintenance|request|repair)\b|\bi want to log\b|\blog it as maintenance\b|\badd (?:it|this) as (?:a )?maintenance\b/i;

const NO_RE = /^(no|nope|nah|not now|no thanks|it's fine|its fine|all good)\b/i;

const PROPERTY_ASK_RE =
  /\b(which property|what(?:'s| is) your property|property name|which block|what block|block name)\b/i;

export type TenantIvyMaintenanceStatus =
  | "idle"
  | "offering"
  | "intake"
  | "awaiting_confirm"
  | "submitted"
  | "declined";

export function isMaintenanceStatusQuestion(text: string): boolean {
  const value = text.trim();
  return STATUS_RE.test(value) && /\b(maintenance|request|repair|issue)\b/i.test(value);
}

export function detectTenantMaintenanceIssue(text: string): boolean {
  const value = text.trim();
  if (!value || isMaintenanceStatusQuestion(value)) return false;
  return ISSUE_RE.test(value);
}

export function tenantWantsMaintenanceLogged(text: string): boolean {
  const value = text.trim();
  return YES_RE.test(value) || LOG_RE.test(value);
}

export function tenantDeclinesMaintenanceLog(text: string): boolean {
  return NO_RE.test(text.trim());
}

export function intakeAsksForPropertyOrBlock(reply: string): boolean {
  return PROPERTY_ASK_RE.test(reply);
}

export function buildSuggestionReply(suggestions: string): string {
  const body = suggestions.trim() || "I can help you log this for the maintenance team.";
  return `${body}\n\n${IVY_MAINTENANCE_OFFER}`;
}

function inferCategory(issue: string, categories: string[]): string | undefined {
  const lower = issue.toLowerCase();
  const plumbing = /\b(tap|tab|sink|toilet|leak|drip|drain|plumb|boiler|hot water)\b/i.test(lower);
  const electrical = /\b(socket|fuse|electric|light|power)\b/i.test(lower);
  if (plumbing) {
    return categories.find((category) => /plumb/i.test(category));
  }
  if (electrical) {
    return categories.find((category) => /electric/i.test(category));
  }
  return undefined;
}

export function seedIntakeFromIssue(issue: string, categories: string[]): IntakeDraft {
  const text = issue.trim();
  const draft = emptyIntakeDraft();
  return {
    ...draft,
    title: text.slice(0, 200),
    description: text,
    category: inferCategory(text, categories),
    categoryAsked: !categories.length,
    pendingField: null,
  };
}

export function startIntakeReply(draft: IntakeDraft, categories: string[]) {
  const advanced = advanceIntakeDraft({
    draft: {
      ...draft,
      photosAsked: draft.photosAsked === true || draft.photoUrls.length > 0,
      commentsAsked: false,
      priorityAsked: false,
      categoryAsked: Boolean(draft.category?.trim()) || !categories.length,
      descriptionAsked: Boolean(draft.description?.trim()),
      summaryShown: false,
    },
    message: "",
    categories,
  });
  const reply = intakeAsksForPropertyOrBlock(advanced.reply)
    ? "I already have your property and block from your tenancy. Let's finish the maintenance details."
    : advanced.reply;
  return {
    ...advanced,
    reply: `I'll log this against your assigned property. ${reply}`,
  };
}

export function continueIntake(input: {
  draft: IntakeDraft;
  message: string;
  imageUrl?: string | null;
  categories: string[];
}) {
  const advanced = advanceIntakeDraft(input);
  if (intakeAsksForPropertyOrBlock(advanced.reply)) {
    return {
      ...advanced,
      reply: "I already have your property and block from your tenancy. Please continue with the maintenance details.",
    };
  }
  return advanced;
}
