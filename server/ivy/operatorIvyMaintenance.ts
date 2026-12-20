import {
  advanceIntakeDraft,
  emptyIntakeDraft,
  parseIntakeDraft,
  type IntakeDraft,
} from "../maintenance/intakeCollector";
import {
  findUniquePropertyMention,
  formatPropertyChoices,
  matchOperatorProperty,
  type OperatorPropertyOption,
} from "./operatorPropertyMatch";

export const OPERATOR_MAINTENANCE_ROLES = new Set(["owner", "clerk", "maintenance_admin"]);

export type OperatorMaintenanceStatus =
  | "idle"
  | "intake"
  | "awaiting_confirm"
  | "submitted";

export type OperatorMaintenanceIntake = {
  status: OperatorMaintenanceStatus;
  issue?: string;
  propertyId?: string;
  propertyName?: string;
  blockId?: string | null;
  pendingField?: string | null;
  draft: IntakeDraft;
  requestId?: string | null;
};

const ISSUE_RE =
  /\b(broken|break|broke|leak(?:ing)?|drip(?:ping)?|blocked|blockage|not working|won't|wont|no hot water|no heating|tap|tab|toilet|sink|boiler|radiator|socket|fuse|damp|mould|mold|window|door lock|drain|flush)\b/i;

const STATUS_RE =
  /\b(status|progress|update|updates|open requests?|existing request)\b/i;

const YES_RE =
  /^(yes|yeah|yep|yup|ok|okay|please|sure|do it|log it|add it|submit|confirm)\b/i;

const LOG_RE =
  /\b(log(?:ged)?|add|create|raise|submit|open)\b[\s\S]{0,40}\b(maintenance|request|repair)\b|\bi want to log\b|\blog it as maintenance\b|\badd (?:it|this) as (?:a )?maintenance\b/i;

const LIST_RE =
  /\b(show|list|summarise|summarize|how many|urgent|overdue|open)\b[\s\S]{0,40}\bmaintenance\b/i;

export function emptyOperatorMaintenanceIntake(): OperatorMaintenanceIntake {
  return {
    status: "idle",
    draft: emptyIntakeDraft(),
    pendingField: null,
    requestId: null,
  };
}

export function parseOperatorMaintenanceIntake(raw: unknown): OperatorMaintenanceIntake {
  const base = emptyOperatorMaintenanceIntake();
  if (!raw || typeof raw !== "object") return base;
  const value = raw as Record<string, unknown>;
  const status = String(value.status || "idle") as OperatorMaintenanceStatus;
  return {
    status: ["idle", "intake", "awaiting_confirm", "submitted"].includes(status) ? status : "idle",
    issue: typeof value.issue === "string" ? value.issue : undefined,
    propertyId: typeof value.propertyId === "string" ? value.propertyId : undefined,
    propertyName: typeof value.propertyName === "string" ? value.propertyName : undefined,
    blockId: typeof value.blockId === "string" ? value.blockId : null,
    pendingField: typeof value.pendingField === "string" ? value.pendingField : null,
    draft: parseIntakeDraft(value.draft),
    requestId: typeof value.requestId === "string" ? value.requestId : null,
  };
}

export function isOperatorMaintenanceStatusQuestion(text: string): boolean {
  const value = text.trim();
  return STATUS_RE.test(value) && /\b(maintenance|request|repair|issue)\b/i.test(value);
}

export function detectOperatorMaintenanceIssue(text: string): boolean {
  const value = text.trim();
  if (!value || isOperatorMaintenanceStatusQuestion(value) || LIST_RE.test(value)) return false;
  return ISSUE_RE.test(value);
}

export function operatorWantsMaintenanceLogged(text: string): boolean {
  const value = text.trim();
  if (LIST_RE.test(value) || isOperatorMaintenanceStatusQuestion(value)) return false;
  return YES_RE.test(value) || LOG_RE.test(value);
}

export function isOperatorMaintenanceLogIntent(text: string): boolean {
  return operatorWantsMaintenanceLogged(text) || detectOperatorMaintenanceIssue(text);
}

export function displayOperatorMaintenanceMessage(
  text: string,
  intake?: Pick<OperatorMaintenanceIntake, "propertyName"> & { needsProperty?: boolean } | null,
): string {
  const value = String(text || "").trim();
  if (
    /^property:[a-zA-Z0-9_-]+$/i.test(value) &&
    intake?.propertyName &&
    intake.needsProperty !== true
  ) {
    return intake.propertyName;
  }
  return value || text;
}

export function operatorMaintenanceUiState(intake: OperatorMaintenanceIntake) {
  const active = intake.status === "intake" || intake.status === "awaiting_confirm";
  return {
    status: intake.status,
    pendingField: intake.pendingField || intake.draft.pendingField || null,
    needsProperty: active && !intake.propertyId,
    canConfirm: intake.status === "awaiting_confirm",
    canSkip:
      intake.status === "intake" &&
      Boolean(intake.propertyId) &&
      intake.draft.pendingField !== "title" &&
      intake.draft.pendingField !== "confirm",
    propertyId: intake.propertyId || null,
    propertyName: intake.propertyName || null,
    requestId: intake.requestId || null,
  };
}

function inferCategory(issue: string, categories: string[]): string | undefined {
  const lower = issue.toLowerCase();
  if (/\b(tap|tab|sink|toilet|leak|drip|drain|plumb|boiler|hot water)\b/i.test(lower)) {
    return categories.find((category) => /plumb/i.test(category));
  }
  if (/\b(socket|fuse|electric|light|power)\b/i.test(lower)) {
    return categories.find((category) => /electric/i.test(category));
  }
  return undefined;
}

export function seedOperatorIntakeFromIssue(issue: string, categories: string[]): IntakeDraft {
  const text = issue.trim();
  const draft = emptyIntakeDraft();
  if (!text) return draft;
  return {
    ...draft,
    title: text.slice(0, 200),
    description: text,
    descriptionAsked: true,
    category: inferCategory(text, categories),
    categoryAsked: Boolean(inferCategory(text, categories)) || !categories.length,
    pendingField: null,
  };
}

function askForProperty(intake: OperatorMaintenanceIntake): {
  intake: OperatorMaintenanceIntake;
  reply: string;
} {
  return {
    intake: {
      ...intake,
      status: "intake",
      pendingField: "property",
    },
    reply:
      "Which property is this for? Type the property name, or pick it from the searchable list. I will only continue if it matches a property in this organisation.",
  };
}

function withProperty(
  intake: OperatorMaintenanceIntake,
  property: OperatorPropertyOption,
): OperatorMaintenanceIntake {
  return {
    ...intake,
    propertyId: property.id,
    propertyName: property.name,
    blockId: property.blockId || null,
    pendingField: null,
  };
}

function continueDetails(
  intake: OperatorMaintenanceIntake,
  message: string,
  categories: string[],
  imageUrl?: string | null,
) {
  const advanced = advanceIntakeDraft({
    draft: intake.draft,
    message,
    imageUrl,
    categories,
  });
  const propertyLine = intake.propertyName ? `Property: ${intake.propertyName}\n` : "";
  const reply = advanced.draft.summaryShown || advanced.readyToConfirm
    ? `${propertyLine}${advanced.reply}`
    : advanced.reply;
  return {
    intake: {
      ...intake,
      status: advanced.readyToConfirm ? "awaiting_confirm" : "intake",
      pendingField: advanced.draft.pendingField,
      draft: advanced.draft,
    } satisfies OperatorMaintenanceIntake,
    reply,
    readyToConfirm: advanced.readyToConfirm,
  };
}

export function startOperatorMaintenanceIntake(input: {
  message: string;
  categories: string[];
  properties: OperatorPropertyOption[];
  contextPropertyId?: string | null;
}): { intake: OperatorMaintenanceIntake; reply: string } {
  const issue = input.message.trim();
  const mentioned = findUniquePropertyMention(issue, input.properties);
  const contextProperty = input.contextPropertyId
    ? input.properties.find((property) => property.id === input.contextPropertyId)
    : undefined;
  const property = mentioned || contextProperty;
  const hasIssue = detectOperatorMaintenanceIssue(issue);
  let intake: OperatorMaintenanceIntake = {
    status: "intake",
    issue,
    draft: hasIssue
      ? seedOperatorIntakeFromIssue(issue, input.categories)
      : emptyIntakeDraft(),
    pendingField: "property",
  };

  if (!property) return askForProperty(intake);

  intake = withProperty(intake, property);
  const continued = continueDetails(intake, "", input.categories);
  return {
    intake: continued.intake,
    reply: `I'll log this against ${property.name}. ${continued.reply}`,
  };
}

export function continueOperatorMaintenanceIntake(input: {
  intake: OperatorMaintenanceIntake;
  message: string;
  imageUrl?: string | null;
  categories: string[];
  properties: OperatorPropertyOption[];
}): { intake: OperatorMaintenanceIntake; reply: string; readyToConfirm: boolean } {
  const text = input.message.trim();
  const changeProperty = text.match(/^(?:change property(?: to)?|property:)\s*(.+)$/i);

  if (!input.intake.propertyId || input.intake.pendingField === "property" || changeProperty) {
    const query = changeProperty ? changeProperty[1] : text;
    if (!query && !input.imageUrl) {
      return { ...askForProperty(input.intake), readyToConfirm: false };
    }
    const matched = matchOperatorProperty(query, input.properties);
    if (matched.status === "not_found") {
      return {
        intake: { ...input.intake, status: "intake", pendingField: "property" },
        reply: `“${query}” does not match a property in this organisation. Type the exact property name, or pick one from the searchable list.`,
        readyToConfirm: false,
      };
    }
    if (matched.status === "ambiguous") {
      return {
        intake: { ...input.intake, status: "intake", pendingField: "property" },
        reply: `That name matches more than one property: ${formatPropertyChoices(matched.matches)}. Pick the exact property from the searchable list.`,
        readyToConfirm: false,
      };
    }
    const next = withProperty(input.intake, matched.property);
    const continued = continueDetails(next, "", input.categories, input.imageUrl);
    return {
      ...continued,
      reply: `Property matched: ${matched.property.name}. ${continued.reply}`,
    };
  }

  return continueDetails(input.intake, text, input.categories, input.imageUrl);
}
