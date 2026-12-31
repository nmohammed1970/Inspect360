import { z } from "zod";
import {
  buildActionPreview,
  getActionDefinition,
  parseActionParams,
} from "./actions/registry";
import { loadIvyOrgContext } from "./contextLoader";
import { storage } from "../storage";
import {
  detectForbiddenCrudDomain,
  formatForbiddenCrudReply,
} from "./crudPolicy";
import {
  CREATE_BLOCK_FORM,
  CREATE_INSPECTION_FORM,
  CREATE_MAINTENANCE_FORM,
  CREATE_PROPERTY_FORM,
  formatMissingFieldsPrompt,
  missingFormFields,
  parseLabeledActFields,
  wantsDefaultsOrDone,
} from "@shared/ivyActFormCatalog";
import {
  inspectorPickRationale,
  inspectionDateKey,
  IVY_INSPECTION_TYPES,
  pickInspectorForInspection,
} from "./inspectionActHelpers";
import { requireInspectionInOrg } from "./actions/orgGuard";
import {
  IVY_CARRY_OUT_INSPECTION_REPLY,
  isCarryOutInspectionIntent,
} from "@shared/ivyInspectionCarryOut";

const FORBIDDEN_ACTION_TYPES = new Set([
  "create_contact",
  "update_contact",
  "delete_contact",
  "create_team_member",
  "update_team_member",
  "delete_team_member",
  "invite_user",
  "change_user_role",
  "create_team",
  "delete_team",
  "update_team",
]);

export type NeedsInputField = {
  field: string;
  label: string;
  hint?: string;
};

export type RoutedIntent = {
  actionType: string;
  params: Record<string, unknown>;
  title: string;
  rationale: string;
  affected: Array<{ type: string; id: string; label: string; href?: string }>;
  confidence: number;
  /** When set, preview must not persist — ask the user for these fields first. */
  needsInput?: NeedsInputField[];
  clarificationMessage?: string;
};

const cuePayloadSchema = z.object({
  actionType: z.string().min(1),
  params: z.record(z.unknown()).optional(),
  title: z.string().optional(),
});

/** Structured cue → validated action intent. */
export function routeCuePayload(payload: unknown): RoutedIntent {
  const parsed = cuePayloadSchema.parse(payload);
  if (FORBIDDEN_ACTION_TYPES.has(parsed.actionType)) {
    const err: any = new Error(
      parsed.actionType.includes("contact")
        ? formatForbiddenCrudReply("contacts")
        : formatForbiddenCrudReply("team"),
    );
    err.status = 403;
    throw err;
  }
  const def = getActionDefinition(parsed.actionType);
  if (!def) {
    const err: any = new Error(`Unknown cue action: ${parsed.actionType}`);
    err.status = 400;
    throw err;
  }
  const params = parseActionParams(parsed.actionType, parsed.params || {});
  const preview = buildActionPreview(parsed.actionType, params) || {
    title: def.label,
    affected: [],
    rationale: def.description,
  };
  return {
    actionType: parsed.actionType,
    params,
    title: parsed.title || preview.title,
    rationale: preview.rationale,
    affected: preview.affected,
    confidence: 1,
  };
}

/**
 * Map natural-language Instruct text + optional page context → actionType + params.
 * LLM is optional; heuristics are primary and always validated via zod.
 */
export async function routeInstruction(input: {
  organizationId: string;
  instruction: string;
  contextType?: string | null;
  contextId?: string | null;
  hintParams?: Record<string, unknown>;
}): Promise<RoutedIntent> {
  const text = input.instruction.toLowerCase().trim();
  const forbidden = detectForbiddenCrudDomain(input.instruction);
  if (forbidden) {
    const err: any = new Error(formatForbiddenCrudReply(forbidden));
    err.status = 403;
    throw err;
  }
  if (isCarryOutInspectionIntent(input.instruction, input.contextType)) {
    const err: any = new Error(IVY_CARRY_OUT_INSPECTION_REPLY);
    err.status = 403;
    throw err;
  }
  const context = await loadIvyOrgContext(input.organizationId);
  const hint = input.hintParams || {};

  // Page-context shortcuts
  if (input.contextType === "maintenance" && input.contextId) {
    if (/\bassign\b/.test(text) && (hint.assigneeUserId || extractUuid(text))) {
      const assigneeUserId = String(hint.assigneeUserId || extractUuid(text));
      return finalize("assign_maintenance", {
        maintenanceId: input.contextId,
        assigneeUserId,
        status: "in_progress",
      });
    }
    if (/\b(in progress|start|begin)\b/.test(text)) {
      return finalize("update_maintenance_status", {
        maintenanceId: input.contextId,
        status: "in_progress",
      });
    }
    if (/\b(resolve|resolved|complete|done|closed)\b/.test(text)) {
      return finalize("update_maintenance_status", {
        maintenanceId: input.contextId,
        status: "completed",
      });
    }
    if (/\b(work order|wo)\b/.test(text) && /\b(create|open|raise)\b/.test(text)) {
      return finalize("create_work_order_from_maintenance", {
        maintenanceId: input.contextId,
        assignedToId: hint.assignedToId,
      });
    }
    if (/\b(case|escalate|liveflow)\b/.test(text)) {
      return finalize("create_operational_case_from_entity", {
        caseType: "maintenance",
        title: `Maintenance case ${input.contextId}`,
        linkedMaintenanceId: input.contextId,
        propertyId: hint.propertyId,
      });
    }
  }

  if (input.contextType === "inspection" && input.contextId) {
    if (/\bassign\b/.test(text)) {
      return routeAssignInspection({
        organizationId: input.organizationId,
        instruction: input.instruction,
        contextId: input.contextId,
        hint,
      });
    }
  }

  if (input.contextType === "work_order" && input.contextId) {
    if (/\barriv/.test(text)) {
      return finalize("update_work_order_schedule", {
        workOrderId: input.contextId,
        arrivedAt: new Date().toISOString(),
      });
    }
    if (/\bschedule\b/.test(text) && hint.scheduledAt) {
      return finalize("update_work_order_schedule", {
        workOrderId: input.contextId,
        scheduledAt: hint.scheduledAt,
      });
    }
  }

  if (input.contextType === "communications" && input.contextId) {
    if (/\bassign\b/.test(text) && hint.ownerUserId && hint.version != null) {
      return finalize("assign_communication_case", {
        caseId: input.contextId,
        ownerUserId: hint.ownerUserId,
        version: Number(hint.version),
      });
    }
    if (/\btriage\b/.test(text) && hint.version != null) {
      return finalize("apply_communication_triage", {
        caseId: input.contextId,
        version: Number(hint.version),
        priority: hint.priority,
      });
    }
    if (/\bescalat/.test(text) && hint.version != null) {
      return finalize("escalate_communication_case", {
        caseId: input.contextId,
        version: Number(hint.version),
        reason: input.instruction,
      });
    }
  }

  if (input.contextType === "property" && input.contextId) {
    if (/\bpulse\b/.test(text) || /\brefresh\b/.test(text)) {
      return finalize("fetch_property_pulse", { propertyId: input.contextId });
    }
    if (/\bhandover\b/.test(text)) {
      return finalize("export_property_handover", { propertyId: input.contextId });
    }
  }

  // CRUD: portfolio ops (never contacts/team — blocked above)
  const blocks = await storage.getBlocksByOrganization(input.organizationId);
  const properties = await storage.getPropertiesByOrganization(input.organizationId);
  const propRows = properties.map((p) => ({
    id: p.id,
    name: p.name,
    address: p.address,
    blockId: p.blockId,
  }));

  const crudCreateProperty = tryRouteCreateProperty(input.instruction, hint, blocks);
  if (crudCreateProperty) return crudCreateProperty;
  const crudUpdateProperty = tryRouteUpdateProperty(input.instruction, hint, propRows, blocks);
  if (crudUpdateProperty) return crudUpdateProperty;
  const crudDeleteProperty = tryRouteDeleteProperty(input.instruction, hint, propRows);
  if (crudDeleteProperty) return crudDeleteProperty;
  const crudBlock = tryRouteCreateBlock(input.instruction, hint);
  if (crudBlock) return crudBlock;
  const crudUpdateBlock = tryRouteUpdateBlock(input.instruction, hint, blocks);
  if (crudUpdateBlock) return crudUpdateBlock;
  const crudDeleteBlock = tryRouteDeleteBlock(input.instruction, hint, blocks);
  if (crudDeleteBlock) return crudDeleteBlock;
  const crudMaintenance = tryRouteCreateMaintenance(input.instruction, hint, propRows, blocks);
  if (crudMaintenance) return crudMaintenance;
  const crudInspection = tryRouteCreateInspection(input.instruction, hint, propRows, blocks);
  if (crudInspection) {
    if (crudInspection.needsInput?.length) return crudInspection;
    return attachCreateInspectionAssignee(input.organizationId, crudInspection);
  }
  const assignInspection = await tryRouteAssignInspection({
    organizationId: input.organizationId,
    instruction: input.instruction,
    contextType: input.contextType,
    contextId: input.contextId,
    hint,
  });
  if (assignInspection) return assignInspection;
  const scheduleInspection = await tryRouteScheduleInspection({
    organizationId: input.organizationId,
    instruction: input.instruction,
    contextType: input.contextType,
    contextId: input.contextId,
    hint,
  });
  if (scheduleInspection) return scheduleInspection;

  // Global NL heuristics
  if (
    /\b(maintenance\s+pilot|pilot\s+maintenance|run\s+pilot)\b/.test(text) ||
    (/\bpilot\b/.test(text) && /\bmaintenance\b/.test(text))
  ) {
    return finalize("run_maintenance_pilot", {
      maintenanceId: String(hint.maintenanceId || input.contextId || ""),
      spendEstimateMinor: hint.spendEstimateMinor != null ? Number(hint.spendEstimateMinor) : undefined,
      assigneeUserId: hint.assigneeUserId ? String(hint.assigneeUserId) : undefined,
    });
  }
  if (/\bbriefing\b/.test(text) && /\b(generate|refresh|run|create)\b/.test(text)) {
    return finalize("generate_briefing", {});
  }
  if (/\bmonitor\b/.test(text) && /\b(scan|run|check)\b/.test(text)) {
    return finalize("run_monitor_scan", {});
  }
  if (/\barrears?\b/.test(text) || /\brent\b/.test(text) && /\bfetch|show|list\b/.test(text)) {
    return finalize("fetch_rent_arrears", { propertyId: hint.propertyId || input.contextId });
  }
  if (/\brent\b/.test(text) && /\b(change|increase|decrease)\b/.test(text)) {
    return finalize("rent_change", {
      propertyId: String(hint.propertyId || input.contextId || ""),
      newRentMinor: Number(hint.newRentMinor || 0) || 1,
    });
  }
  if (/\b(quotation|quote)\b/.test(text)) {
    return finalize("chase_overdue_quotations", {});
  }
  if (/\bcompliance\b/.test(text) || /\bexpir/.test(text)) {
    return finalize("list_expiring_compliance", {});
  }
  if (/\binspection\b/.test(text)) {
    return finalize("summarise_overdue_inspections", {});
  }
  if (/\bmaintenance\b/.test(text) || /\brepair\b/.test(text)) {
    if (/\bassign\b/.test(text) && (hint.maintenanceId || extractUuid(text)) && (hint.assigneeUserId || extractSecondUuid(text))) {
      return finalize("assign_maintenance", {
        maintenanceId: String(hint.maintenanceId || extractUuid(text)),
        assigneeUserId: String(hint.assigneeUserId || extractSecondUuid(text)),
      });
    }
    return finalize("summarise_open_maintenance", {});
  }
  if (/\breport\b/.test(text)) {
    return finalize("generate_ivy_report", { days: 30 });
  }

  // Default: portfolio preview using live exceptions
  const affected = [
    ...context.overdueInspectionsList.slice(0, 10).map((i) => ({
      type: "inspection",
      id: String(i.id),
      label: `Inspection · ${i.property}`,
      href: String(i.href),
    })),
    ...context.urgentMaintenanceList.slice(0, 10).map((m) => ({
      type: "maintenance",
      id: String(m.id),
      label: String(m.title),
      href: String(m.href),
    })),
  ];
  return {
    actionType: "prepare_reminder_preview",
    params: { instruction: input.instruction },
    title: "Portfolio exception preview",
    rationale: "General instruction — previewing overdue inspections and urgent maintenance.",
    affected,
    confidence: 0.4,
  };
}

function finalize(actionType: string, paramsRaw: Record<string, unknown>): RoutedIntent {
  const def = getActionDefinition(actionType);
  if (!def) {
    const err: any = new Error(`Unknown action ${actionType}`);
    err.status = 400;
    throw err;
  }
  const params = parseActionParams(actionType, paramsRaw);
  const preview = buildActionPreview(actionType, params) || {
    title: def.label,
    affected: [],
    rationale: def.description,
  };
  return {
    actionType,
    params,
    title: preview.title,
    rationale: preview.rationale,
    affected: preview.affected,
    confidence: 0.85,
  };
}

function extractUuid(text: string): string | null {
  const m = text.match(/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i);
  return m?.[0] || null;
}

function extractSecondUuid(text: string): string | null {
  const all = text.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/gi,
  );
  return all && all.length > 1 ? all[1] : null;
}

type BlockRow = { id: string; name: string; address?: string | null };

function normalizeName(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

function findBlockByName(blocks: BlockRow[], rawName: string): BlockRow | undefined {
  const target = normalizeName(rawName);
  if (!target) return undefined;
  const exact = blocks.find((b) => normalizeName(b.name) === target);
  if (exact) return exact;
  return blocks.find(
    (b) =>
      normalizeName(b.name) === `block ${target}` ||
      normalizeName(b.name).endsWith(` ${target}`) ||
      target.endsWith(normalizeName(b.name)),
  );
}

function stripTrailingPunct(s: string): string {
  return s.replace(/[\s,.;:!?]+$/g, "").trim();
}

function extractQuotedOrLabeled(
  raw: string,
  labels: RegExp,
): string | null {
  const labeled = raw.match(labels);
  if (labeled?.[1]) return stripTrailingPunct(labeled[1]);
  return null;
}

function applyLabeledHints(
  draft: Record<string, unknown>,
  labeled: Record<string, string>,
) {
  for (const [k, v] of Object.entries(labeled)) {
    if (!v?.trim()) continue;
    if (k === "bedrooms" || k === "kitchens" || k === "bathrooms" || k === "livingRooms" || k === "storeys") {
      const n = Number(v);
      if (Number.isFinite(n)) draft[k] = n;
      continue;
    }
    if (k === "hmoClassification") {
      const u = v.toUpperCase().replace(/\s+/g, "_");
      if (u === "NONE" || u === "N/A" || u === "NA") draft[k] = null;
      else if (u === "HMO" || u === "NOT_HMO" || u === "UNSURE") draft[k] = u;
      continue;
    }
    if (k === "blockName" && /^(none|n\/a|na|skip)$/i.test(v.trim())) {
      draft.blockId = null;
      continue;
    }
    draft[k] = v.trim();
  }
}

/** @internal exported for unit tests */
export function tryRouteCreateProperty(
  instruction: string,
  hint: Record<string, unknown>,
  blocks: BlockRow[],
): RoutedIntent | null {
  const raw = instruction.trim();
  const text = raw.toLowerCase();
  if (!/\b(add|create)\b/.test(text)) return null;
  if (!/\b(unit|property|flat)\b/.test(text)) return null;
  if (/\b(case|work\s*order|inspection|briefing|report|maintenance|repair)\b/.test(text) && !/\b(unit|property|flat)\b/.test(text)) {
    return null;
  }

  const draft: Record<string, unknown> = { ...hint };
  delete draft.acceptDefaults;
  applyLabeledHints(draft, parseLabeledActFields(raw));

  if (!draft.name) {
    draft.name =
      extractQuotedOrLabeled(
        raw,
        /\b(?:with\s+name|named|called)\s+["']?([^"'.\n]+?)["']?(?=\s*(?:,|\.|$|\n|with\s+address|address|in\s+|to\s+|for\s+|at\s+|defaults?\b)|$)/i,
      ) ||
      (() => {
        // Prefer "with name X" / labeled parse; avoid "add unit for me …"
        const m = raw.match(
          /\b(?:add|create)\s+(?:a\s+|an\s+|the\s+)?(?:unit|property|flat)\s+["']([^"']+)["']/i,
        );
        return m?.[1] ? stripTrailingPunct(m[1]) : null;
      })() ||
      undefined;
  }

  if (!draft.address) {
    draft.address =
      extractQuotedOrLabeled(
        raw,
        /\b(?:with\s+address|address\s*[:=]|at\s+address)\s*["']?([^"'\n]+?)["']?\s*$/i,
      ) || undefined;
  }

  let blockLabel = "";
  const blockNameHint =
    (draft.blockName != null ? String(draft.blockName).trim() : "") ||
    (hint.blockName != null ? String(hint.blockName).trim() : "") ||
    (() => {
      const blockMatch =
        raw.match(
          /\b(?:in|to|for|on)\s+(?:the\s+)?block\s+["']?([^"'.,\n]+?)["']?(?=\s*(?:,|\.|$|with\s+|named|called|address)|$)/i,
        ) ||
        raw.match(/\bblock\s+["']?([^"'.,\n]+?)["']?(?=\s*(?:,|\.|$|with\s+|named|called|address)|$)/i);
      return blockMatch?.[1] ? stripTrailingPunct(blockMatch[1]) : "";
    })();

  if (draft.blockId == null && blockNameHint && !/^(none|n\/a|na|skip)$/i.test(blockNameHint)) {
    const found = findBlockByName(blocks, blockNameHint);
    if (found) {
      draft.blockId = found.id;
      blockLabel = found.name;
    } else {
      return {
        actionType: "create_property",
        params: draft,
        title: "Create property (unit)",
        rationale: "Need a valid block",
        affected: [],
        confidence: 0.7,
        needsInput: [
          {
            field: "blockId",
            label: "Block",
            hint: `I couldn't find a block named “${blockNameHint}”. Reply with the exact block name, or \`block: none\`.`,
          },
        ],
        clarificationMessage: `I couldn't find a block named “${blockNameHint}”. Reply with the exact block name, or \`block: none\`.`,
      };
    }
  } else if (typeof draft.blockId === "string" && draft.blockId) {
    blockLabel = blocks.find((b) => b.id === draft.blockId)?.name || "selected block";
  }

  // Drop non-param helper keys before finalize
  const { blockName: _bn, propertyName: _pn, ...paramDraft } = draft as any;

  const acceptDefaults = Boolean(hint.acceptDefaults) || wantsDefaultsOrDone(raw);
  const missingRequired = missingFormFields(CREATE_PROPERTY_FORM, paramDraft, { requiredOnly: true });
  const missingAll = missingFormFields(CREATE_PROPERTY_FORM, paramDraft);

  if (missingRequired.length > 0 || (!acceptDefaults && missingAll.length > 0)) {
    const missing = missingRequired.length ? missingRequired : missingAll;
    const known = [
      paramDraft.name ? `name “${paramDraft.name}”` : null,
      blockLabel ? `block “${blockLabel}”` : null,
    ]
      .filter(Boolean)
      .join(", ");
    return {
      actionType: "create_property",
      params: paramDraft,
      title: "Create property (unit)",
      rationale: "Collecting create-form fields",
      affected:
        typeof paramDraft.blockId === "string"
          ? [
              {
                type: "block",
                id: String(paramDraft.blockId),
                label: blockLabel || "Block",
                href: `/blocks/${paramDraft.blockId}`,
              },
            ]
          : [],
      confidence: 0.9,
      needsInput: missing.map((f) => ({ field: f.field, label: f.label, hint: f.hint })),
      clarificationMessage: [
        known ? `Got it (${known}).` : "I can add a property/unit for you.",
        "(In Inspect360, unit and property mean the same thing.)",
        formatMissingFieldsPrompt(CREATE_PROPERTY_FORM, missing),
      ].join("\n\n"),
    };
  }

  return finalize("create_property", paramDraft);
}

/** @internal exported for unit tests */
export function tryRouteCreateBlock(
  instruction: string,
  hint: Record<string, unknown>,
): RoutedIntent | null {
  const raw = instruction.trim();
  const text = raw.toLowerCase();
  if (!/\b(add|create)\b/.test(text)) return null;
  if (!/\b(block|building)\b/.test(text)) return null;
  if (/\b(unit|property|flat)\b/.test(text)) return null;

  const draft: Record<string, unknown> = { ...hint };
  delete draft.acceptDefaults;
  applyLabeledHints(draft, parseLabeledActFields(raw));

  if (!draft.name) {
    draft.name =
      extractQuotedOrLabeled(
        raw,
        /\b(?:with\s+name|named|called|name\s*[:=])\s*["']?([^"'.\n]+?)["']?(?=\s*(?:,|\.|$|with\s+address|address|at\s+)|$)/i,
      ) ||
      (() => {
        const m = raw.match(
          /\b(?:add|create)\s+(?:a\s+|an\s+|the\s+)?(?:block|building)\s+["']?([^"'.,\n]+?)["']?(?:\s*$|,|\.|with\b|at\b|address)/i,
        );
        return m?.[1] ? stripTrailingPunct(m[1]) : null;
      })() ||
      undefined;
  }
  if (!draft.address) {
    draft.address =
      extractQuotedOrLabeled(
        raw,
        /\b(?:with\s+address|address\s*[:=]|at\s+address)\s*["']?([^"'\n]+?)["']?\s*$/i,
      ) || undefined;
  }

  const { blockName: _b, propertyName: _p, acceptDefaults: _a, ...paramDraft } = draft as any;
  const acceptDefaults = Boolean(hint.acceptDefaults) || wantsDefaultsOrDone(raw);
  const missingRequired = missingFormFields(CREATE_BLOCK_FORM, paramDraft, { requiredOnly: true });
  const missingAll = missingFormFields(CREATE_BLOCK_FORM, paramDraft);

  if (missingRequired.length > 0 || (!acceptDefaults && missingAll.length > 0)) {
    const missing = missingRequired.length ? missingRequired : missingAll;
    return {
      actionType: "create_block",
      params: paramDraft,
      title: "Create block",
      rationale: "Collecting create-form fields",
      affected: [],
      confidence: 0.9,
      needsInput: missing.map((f) => ({ field: f.field, label: f.label, hint: f.hint })),
      clarificationMessage: [
        paramDraft.name ? `Got it for block “${paramDraft.name}”.` : "I can create a block for you.",
        formatMissingFieldsPrompt(CREATE_BLOCK_FORM, missing),
      ].join("\n\n"),
    };
  }

  return finalize("create_block", paramDraft);
}

/** @internal exported for unit tests */
export function tryRouteDeleteBlock(
  instruction: string,
  hint: Record<string, unknown>,
  blocks: BlockRow[],
): RoutedIntent | null {
  const raw = instruction.trim();
  const text = raw.toLowerCase();
  if (!/\b(delete|remove)\b/.test(text)) return null;
  if (!/\b(block|building)\b/.test(text)) return null;

  let blockId = hint.blockId != null ? String(hint.blockId) : "";
  if (!blockId) {
    const blockMatch =
      raw.match(/\b(?:delete|remove)\s+(?:the\s+)?block\s+["']?([^"'.,\n]+?)["']?\s*$/i) ||
      raw.match(/\bblock\s+["']?([^"'.,\n]+?)["']?\s*$/i);
    const blockNameHint =
      (hint.blockName != null ? String(hint.blockName).trim() : "") ||
      (blockMatch?.[1] ? stripTrailingPunct(blockMatch[1]) : "");
    if (blockNameHint) {
      const found = findBlockByName(blocks, blockNameHint);
      if (found) {
        blockId = found.id;
      } else {
        return {
          actionType: "delete_block",
          params: {},
          title: "Delete block",
          rationale: "Block not found",
          affected: [],
          confidence: 0.7,
          needsInput: [
            {
              field: "blockId",
              label: "Block",
              hint: `No block named “${blockNameHint}”. Reply with the exact block name.`,
            },
          ],
          clarificationMessage: `I couldn't find a block named “${blockNameHint}”. Which block should I delete?`,
        };
      }
    }
  }

  if (!blockId) {
    return {
      actionType: "delete_block",
      params: {},
      title: "Delete block",
      rationale: "Need block identity",
      affected: [],
      confidence: 0.7,
      needsInput: [{ field: "blockId", label: "Block", hint: "Name of the block to delete" }],
      clarificationMessage: "Which block should I delete? Reply with the exact block name.",
    };
  }

  const found = blocks.find((b) => b.id === blockId);
  const intent = finalize("delete_block", { blockId });
  if (found) {
    intent.title = `Delete block “${found.name}”`;
    intent.affected = [
      { type: "block", id: found.id, label: found.name, href: `/blocks/${found.id}` },
    ];
    intent.rationale = `Delete block “${found.name}” if it has no properties, pending inspections, or active tenants`;
  }
  return intent;
}

type PropertyRow = {
  id: string;
  name: string;
  address?: string | null;
  blockId?: string | null;
};

function findPropertyByName(properties: PropertyRow[], rawName: string): PropertyRow | undefined {
  const target = normalizeName(rawName);
  if (!target) return undefined;
  const exact = properties.find((p) => normalizeName(p.name) === target);
  if (exact) return exact;
  return properties.find(
    (p) =>
      normalizeName(p.name).includes(target) ||
      target.includes(normalizeName(p.name)),
  );
}

function resolveNamedProperty(
  raw: string,
  hint: Record<string, unknown>,
  properties: PropertyRow[],
): { propertyId: string; label: string } | { needsName: true } | { notFound: string } {
  if (hint.propertyId) {
    const found = properties.find((p) => p.id === String(hint.propertyId));
    return { propertyId: String(hint.propertyId), label: found?.name || "property" };
  }
  const named =
    (hint.propertyName != null ? String(hint.propertyName).trim() : "") ||
    extractQuotedOrLabeled(
      raw,
      /\b(?:unit|property|flat)\s+["']?([^"'.,\n]+?)["']?(?=\s*(?:,|\.|$|to\b|address|named|with)|$)/i,
    ) ||
    (() => {
      const m = raw.match(
        /\b(?:delete|remove|update|edit|rename|change)\s+(?:the\s+)?(?:unit|property|flat)\s+["']?([^"'.,\n]+?)["']?/i,
      );
      return m?.[1] ? stripTrailingPunct(m[1]) : null;
    })();
  if (!named) return { needsName: true };
  const found = findPropertyByName(properties, named);
  if (!found) return { notFound: named };
  return { propertyId: found.id, label: found.name };
}

/** @internal exported for unit tests */
export function tryRouteUpdateProperty(
  instruction: string,
  hint: Record<string, unknown>,
  properties: PropertyRow[],
  blocks: BlockRow[],
): RoutedIntent | null {
  const raw = instruction.trim();
  const text = raw.toLowerCase();
  if (!/\b(update|edit|rename|change|set)\b/.test(text)) return null;
  if (!/\b(unit|property|flat)\b/.test(text)) return null;
  if (/\b(add|create|delete|remove)\b/.test(text) && !/\b(rename|update|edit|change|set)\b/.test(text)) {
    return null;
  }

  const resolved = resolveNamedProperty(raw, hint, properties);
  const draftParams: Record<string, unknown> = { ...(hint.propertyId ? { propertyId: hint.propertyId } : {}) };
  const needsInput: NeedsInputField[] = [];

  if ("needsName" in resolved) {
    needsInput.push({ field: "propertyId", label: "Unit / property name", hint: "Which unit/property?" });
  } else if ("notFound" in resolved) {
    return {
      actionType: "update_property",
      params: draftParams,
      title: "Update property (unit)",
      rationale: "Property not found",
      affected: [],
      confidence: 0.7,
      needsInput: [
        {
          field: "propertyId",
          label: "Unit / property",
          hint: `Couldn't find “${resolved.notFound}”. Reply with the exact name.`,
        },
      ],
      clarificationMessage: `I couldn't find a unit/property named “${resolved.notFound}”. Which one should I update?`,
    };
  } else {
    draftParams.propertyId = resolved.propertyId;
  }

  const newName =
    (hint.name != null ? String(hint.name).trim() : "") ||
    extractQuotedOrLabeled(raw, /\b(?:rename\s+to|new\s+name|name\s+to|to\s+name)\s*["']?([^"'\n]+?)["']?\s*$/i) ||
    (() => {
      const m = raw.match(/\brename\b.+\bto\s+["']?([^"'\n]+?)["']?\s*$/i);
      return m?.[1] ? stripTrailingPunct(m[1]) : null;
    })();
  const newAddress =
    (hint.address != null ? String(hint.address).trim() : "") ||
    extractQuotedOrLabeled(
      raw,
      /\b(?:address\s*(?:to|=|:)|new\s+address)\s*["']?([^"'\n]+?)["']?\s*$/i,
    );
  const notes =
    (hint.notes != null ? String(hint.notes).trim() : "") ||
    extractQuotedOrLabeled(raw, /\bnotes?\s*[:=]\s*["']?([^"'\n]+?)["']?\s*$/i);

  let blockId = hint.blockId != null ? String(hint.blockId) : "";
  if (!blockId) {
    const blockMatch = raw.match(/\b(?:move\s+to|to)\s+(?:the\s+)?block\s+["']?([^"'.,\n]+?)["']?/i);
    if (blockMatch?.[1]) {
      const found = findBlockByName(blocks, stripTrailingPunct(blockMatch[1]));
      if (found) blockId = found.id;
    }
  }

  if (newName) draftParams.name = newName;
  if (newAddress) draftParams.address = newAddress;
  if (notes) draftParams.notes = notes;
  if (blockId) draftParams.blockId = blockId;

  const hasFieldUpdate = !!(newName || newAddress || notes || blockId);
  if (!hasFieldUpdate) {
    needsInput.push({
      field: "name",
      label: "What to change",
      hint: "e.g. new name, address, or notes",
    });
  }

  if (needsInput.length > 0) {
    return {
      actionType: "update_property",
      params: draftParams,
      title: "Update property (unit)",
      rationale: "Collecting update fields",
      affected:
        typeof draftParams.propertyId === "string"
          ? [
              {
                type: "property",
                id: String(draftParams.propertyId),
                label: "label" in resolved ? resolved.label : "Property",
                href: `/properties/${draftParams.propertyId}`,
              },
            ]
          : [],
      confidence: 0.85,
      needsInput,
      clarificationMessage:
        "label" in resolved
          ? `I can update “${resolved.label}”. What should I change (name, address, notes, or block)?`
          : "Which unit/property should I update, and what should change?",
    };
  }

  return finalize("update_property", draftParams);
}

/** @internal exported for unit tests */
export function tryRouteDeleteProperty(
  instruction: string,
  hint: Record<string, unknown>,
  properties: PropertyRow[],
): RoutedIntent | null {
  const raw = instruction.trim();
  const text = raw.toLowerCase();
  if (!/\b(delete|remove)\b/.test(text)) return null;
  if (!/\b(unit|property|flat)\b/.test(text)) return null;
  if (/\bblock\b/.test(text) && !/\b(unit|property|flat)\b/.test(text)) return null;

  const resolved = resolveNamedProperty(raw, hint, properties);
  if ("needsName" in resolved) {
    return {
      actionType: "delete_property",
      params: {},
      title: "Delete property (unit)",
      rationale: "Need property identity",
      affected: [],
      confidence: 0.7,
      needsInput: [{ field: "propertyId", label: "Unit / property name" }],
      clarificationMessage: "Which unit/property should I delete?",
    };
  }
  if ("notFound" in resolved) {
    return {
      actionType: "delete_property",
      params: {},
      title: "Delete property (unit)",
      rationale: "Property not found",
      affected: [],
      confidence: 0.7,
      needsInput: [
        {
          field: "propertyId",
          label: "Unit / property",
          hint: `Couldn't find “${resolved.notFound}”.`,
        },
      ],
      clarificationMessage: `I couldn't find a unit/property named “${resolved.notFound}”. Which one should I delete?`,
    };
  }

  const intent = finalize("delete_property", { propertyId: resolved.propertyId });
  intent.title = `Delete property/unit “${resolved.label}”`;
  intent.affected = [
    {
      type: "property",
      id: resolved.propertyId,
      label: resolved.label,
      href: `/properties/${resolved.propertyId}`,
    },
  ];
  return intent;
}

/** @internal exported for unit tests */
export function tryRouteUpdateBlock(
  instruction: string,
  hint: Record<string, unknown>,
  blocks: BlockRow[],
): RoutedIntent | null {
  const raw = instruction.trim();
  const text = raw.toLowerCase();
  if (!/\b(update|edit|rename|change|set)\b/.test(text)) return null;
  if (!/\b(block|building)\b/.test(text)) return null;
  if (/\b(unit|property|flat)\b/.test(text)) return null;

  let blockId = hint.blockId != null ? String(hint.blockId) : "";
  let blockLabel = "";
  if (!blockId) {
    const blockMatch =
      raw.match(/\b(?:update|edit|rename|change)\s+(?:the\s+)?block\s+["']?([^"'.,\n]+?)["']?/i) ||
      raw.match(/\bblock\s+["']?([^"'.,\n]+?)["']?/i);
    const nameHint =
      (hint.blockName != null ? String(hint.blockName).trim() : "") ||
      (blockMatch?.[1] ? stripTrailingPunct(blockMatch[1]) : "");
    if (nameHint) {
      const found = findBlockByName(blocks, nameHint);
      if (found) {
        blockId = found.id;
        blockLabel = found.name;
      } else {
        return {
          actionType: "update_block",
          params: {},
          title: "Update block",
          rationale: "Block not found",
          affected: [],
          confidence: 0.7,
          needsInput: [{ field: "blockId", label: "Block", hint: `No block named “${nameHint}”` }],
          clarificationMessage: `I couldn't find a block named “${nameHint}”. Which block should I update?`,
        };
      }
    }
  } else {
    blockLabel = blocks.find((b) => b.id === blockId)?.name || "block";
  }

  const newName =
    (hint.name != null ? String(hint.name).trim() : "") ||
    extractQuotedOrLabeled(raw, /\b(?:rename\s+to|new\s+name|name\s+to)\s*["']?([^"'\n]+?)["']?\s*$/i);
  const newAddress =
    (hint.address != null ? String(hint.address).trim() : "") ||
    extractQuotedOrLabeled(raw, /\b(?:address\s*(?:to|=|:)|new\s+address)\s*["']?([^"'\n]+?)["']?\s*$/i);
  const notes =
    (hint.notes != null ? String(hint.notes).trim() : "") ||
    extractQuotedOrLabeled(raw, /\bnotes?\s*[:=]\s*["']?([^"'\n]+?)["']?\s*$/i);

  const draftParams: Record<string, unknown> = {};
  if (blockId) draftParams.blockId = blockId;
  if (newName) draftParams.name = newName;
  if (newAddress) draftParams.address = newAddress;
  if (notes) draftParams.notes = notes;

  const needsInput: NeedsInputField[] = [];
  if (!blockId) needsInput.push({ field: "blockId", label: "Block name" });
  if (!newName && !newAddress && !notes) {
    needsInput.push({ field: "name", label: "What to change", hint: "new name, address, or notes" });
  }

  if (needsInput.length > 0) {
    return {
      actionType: "update_block",
      params: draftParams,
      title: "Update block",
      rationale: "Collecting update fields",
      affected: blockId
        ? [{ type: "block", id: blockId, label: blockLabel || "Block", href: `/blocks/${blockId}` }]
        : [],
      confidence: 0.85,
      needsInput,
      clarificationMessage: blockLabel
        ? `I can update block “${blockLabel}”. What should I change?`
        : "Which block should I update, and what should change?",
    };
  }

  return finalize("update_block", draftParams);
}

/** @internal exported for unit tests */
export function tryRouteCreateMaintenance(
  instruction: string,
  hint: Record<string, unknown>,
  properties: PropertyRow[],
  blocks: BlockRow[],
): RoutedIntent | null {
  const raw = instruction.trim();
  const text = raw.toLowerCase();
  if (!/\b(add|create|raise|open|log)\b/.test(text)) return null;
  if (!/\b(maintenance|repair|defect|fault)\b/.test(text)) return null;

  const draft: Record<string, unknown> = { ...hint };
  delete draft.acceptDefaults;
  applyLabeledHints(draft, parseLabeledActFields(raw));

  if (!draft.title) {
    draft.title =
      extractQuotedOrLabeled(
        raw,
        /\b(?:titled|title\s*[:=]|called|named|about)\s*["']?([^"'\n]+?)["']?\s*$/i,
      ) || undefined;
  }

  let targetLabel = "";
  if (!draft.propertyId && !draft.blockId) {
    const nameHint =
      (draft.propertyName != null ? String(draft.propertyName) : "") ||
      (draft.blockName != null ? String(draft.blockName) : "");
    const propMatch = raw.match(
      /\b(?:on|for|at)\s+(?:the\s+)?(?:unit|property|flat)\s+["']?([^"'.,\n]+?)["']?/i,
    );
    const blockMatch = raw.match(/\b(?:on|for|at)\s+(?:the\s+)?block\s+["']?([^"'.,\n]+?)["']?/i);
    if (propMatch?.[1] || (nameHint && !blockMatch)) {
      const found = findPropertyByName(
        properties,
        stripTrailingPunct(propMatch?.[1] || nameHint),
      );
      if (found) {
        draft.propertyId = found.id;
        targetLabel = found.name;
      } else if (nameHint || propMatch?.[1]) {
        const foundBlock = findBlockByName(blocks, stripTrailingPunct(propMatch?.[1] || nameHint));
        if (foundBlock) {
          draft.blockId = foundBlock.id;
          targetLabel = foundBlock.name;
        }
      }
    } else if (blockMatch?.[1] || draft.blockName) {
      const name = String(draft.blockName || stripTrailingPunct(blockMatch![1]));
      const found = findBlockByName(blocks, name);
      if (found) {
        draft.blockId = found.id;
        targetLabel = found.name;
      }
    }
  }

  if (!draft.priority) {
    if (/\burgent\b/.test(text)) draft.priority = "urgent";
    else if (/\bhigh\b/.test(text)) draft.priority = "high";
  }

  const { blockName: _bn, propertyName: _pn, ...paramDraft } = draft as any;
  const acceptDefaults = Boolean(hint.acceptDefaults) || wantsDefaultsOrDone(raw);
  const missingRequired = missingFormFields(CREATE_MAINTENANCE_FORM, paramDraft, { requiredOnly: true });
  const missingAll = missingFormFields(CREATE_MAINTENANCE_FORM, paramDraft);

  if (missingRequired.length > 0 || (!acceptDefaults && missingAll.length > 0)) {
    const missing = missingRequired.length ? missingRequired : missingAll;
    return {
      actionType: "create_maintenance",
      params: paramDraft,
      title: "Create maintenance request",
      rationale: "Collecting create-form fields",
      affected: [],
      confidence: 0.9,
      needsInput: missing.map((f) => ({ field: f.field, label: f.label, hint: f.hint })),
      clarificationMessage: [
        paramDraft.title
          ? `Got it for “${paramDraft.title}”${targetLabel ? ` on ${targetLabel}` : ""}.`
          : "I can raise a maintenance request.",
        formatMissingFieldsPrompt(CREATE_MAINTENANCE_FORM, missing),
      ].join("\n\n"),
    };
  }

  return finalize("create_maintenance", paramDraft);
}

/** @internal exported for unit tests */
export function tryRouteCreateInspection(
  instruction: string,
  hint: Record<string, unknown>,
  properties: PropertyRow[],
  blocks: BlockRow[],
): RoutedIntent | null {
  const raw = instruction.trim();
  const text = raw.toLowerCase();
  if (!/\b(add|create|schedule|book)\b/.test(text)) return null;
  if (!/\binspection\b/.test(text)) return null;

  const draft: Record<string, unknown> = { ...hint };
  delete draft.acceptDefaults;
  applyLabeledHints(draft, parseLabeledActFields(raw));

  // Labeled "type:" maps to propertyType in shared parser — remap for inspections
  if (!draft.type && draft.propertyType) {
    draft.type = draft.propertyType;
    delete draft.propertyType;
  }
  if (!draft.type) {
    draft.type = /\bcheck[\s_-]?in\b/.test(text)
      ? "check_in"
      : /\bcheck[\s_-]?out\b/.test(text)
        ? "check_out"
        : /\binventory\b/.test(text)
          ? "inventory"
          : /\bmid[\s_-]?term\b/.test(text)
            ? "mid_term"
            : /\broutine\b/.test(text)
              ? "routine"
              : undefined;
  }

  if (!draft.propertyId && !draft.blockId) {
    const nameHint =
      (draft.propertyName != null ? String(draft.propertyName) : "") ||
      (draft.blockName != null ? String(draft.blockName) : "");
    const propMatch = raw.match(
      /\b(?:on|for|at)\s+(?:the\s+)?(?:unit|property|flat)\s+["']?([^"'.,\n]+?)["']?/i,
    );
    const blockMatch = raw.match(/\b(?:on|for|at)\s+(?:the\s+)?block\s+["']?([^"'.,\n]+?)["']?/i);
    if (propMatch?.[1] || (nameHint && !blockMatch)) {
      const found = findPropertyByName(
        properties,
        stripTrailingPunct(propMatch?.[1] || nameHint),
      );
      if (found) {
        draft.propertyId = found.id;
      } else if (nameHint || propMatch?.[1]) {
        const foundBlock = findBlockByName(blocks, stripTrailingPunct(propMatch?.[1] || nameHint));
        if (foundBlock) {
          draft.blockId = foundBlock.id;
        }
      }
    } else if (blockMatch?.[1] || draft.blockName) {
      const name = String(draft.blockName || stripTrailingPunct(blockMatch![1]));
      const found = findBlockByName(blocks, name);
      if (found) {
        draft.blockId = found.id;
      }
    }
  }

  if (!draft.scheduledDate) {
    draft.scheduledDate =
      extractQuotedOrLabeled(raw, /\b(?:on|for)\s+(\d{4}-\d{2}-\d{2})\b/i) || undefined;
  }
  if (draft.scheduledDate) {
    draft.scheduledDate = inspectionDateKey(draft.scheduledDate) || undefined;
  }
  if (draft.type && !IVY_INSPECTION_TYPES.includes(String(draft.type) as (typeof IVY_INSPECTION_TYPES)[number])) {
    draft.type = undefined;
  }

  const { blockName: _bn, propertyName: _pn, propertyType: _pt, ...paramDraft } = draft as any;
  const missingRequired = missingFormFields(CREATE_INSPECTION_FORM, paramDraft, { requiredOnly: true });
  const requiredFields = CREATE_INSPECTION_FORM.fields.filter((f) => f.required);

  if (missingRequired.length > 0) {
    return {
      actionType: "create_inspection",
      params: paramDraft,
      title: "Create inspection",
      rationale: "Collecting create-form fields",
      affected: [],
      confidence: 0.9,
      needsInput: requiredFields.map((f) => ({ field: f.field, label: f.label, hint: f.hint })),
      clarificationMessage:
        "Select the property, inspection type, inspection template, and scheduled date. Send stays off until every required field is selected.",
    };
  }

  return finalize("create_inspection", paramDraft);
}

async function attachCreateInspectionAssignee(
  organizationId: string,
  routed: RoutedIntent,
): Promise<RoutedIntent> {
  const scheduledDate = inspectionDateKey(routed.params.scheduledDate);
  if (!scheduledDate) {
    return {
      ...routed,
      needsInput: CREATE_INSPECTION_FORM.fields
        .filter((f) => f.required)
        .map((f) => ({ field: f.field, label: f.label, hint: f.hint })),
      clarificationMessage:
        "Select the property, inspection type, inspection template, and scheduled date. Send stays off until every required field is selected.",
    };
  }

  const templateId = routed.params.templateId ? String(routed.params.templateId) : "";
  const template = templateId ? await storage.getInspectionTemplate(templateId) : undefined;
  if (!template || template.organizationId !== organizationId || template.isActive === false) {
    return {
      ...routed,
      params: { ...routed.params, templateId: undefined },
      needsInput: CREATE_INSPECTION_FORM.fields
        .filter((f) => f.required)
        .map((f) => ({ field: f.field, label: f.label, hint: f.hint })),
      clarificationMessage: "Select an active inspection template before sending.",
    };
  }

  const propertyId = routed.params.propertyId ? String(routed.params.propertyId) : "";
  const blockId = routed.params.blockId ? String(routed.params.blockId) : "";
  if (propertyId && template.scope === "block") {
    return {
      ...routed,
      params: { ...routed.params, templateId: undefined },
      needsInput: CREATE_INSPECTION_FORM.fields
        .filter((f) => f.required)
        .map((f) => ({ field: f.field, label: f.label, hint: f.hint })),
      clarificationMessage: "That template is for blocks. Select a property template.",
    };
  }
  if (blockId && template.scope === "property") {
    return {
      ...routed,
      params: { ...routed.params, templateId: undefined },
      needsInput: CREATE_INSPECTION_FORM.fields
        .filter((f) => f.required)
        .map((f) => ({ field: f.field, label: f.label, hint: f.hint })),
      clarificationMessage: "That template is for properties. Select a block template.",
    };
  }

  const pick = await pickInspectorForInspection({
    organizationId,
    scheduledDate,
  });
  if (!pick) {
    const err: any = new Error("No inspector is available to assign this inspection.");
    err.status = 400;
    throw err;
  }

  const next = finalize("create_inspection", {
    ...routed.params,
    scheduledDate,
    templateId,
    inspectorId: pick.userId,
    type: (template as { isHmoTemplate?: boolean }).isHmoTemplate ? "hmo" : routed.params.type,
  });
  return {
    ...next,
    rationale: `${next.rationale}. ${inspectorPickRationale(pick)}`,
  };
}

async function routeAssignInspection(input: {
  organizationId: string;
  instruction: string;
  contextId?: string | null;
  hint: Record<string, unknown>;
}): Promise<RoutedIntent> {
  const inspectionId = String(
    input.hint.inspectionId || input.contextId || extractUuid(input.instruction) || "",
  ).trim();
  if (!inspectionId) {
    return {
      actionType: "assign_inspection",
      params: {},
      title: "Assign inspection",
      rationale: "Choose the inspection to assign",
      affected: [],
      confidence: 0.9,
      needsInput: [{ field: "inspectionId", label: "Inspection", hint: "Select the inspection to assign" }],
      clarificationMessage: "Select the inspection to assign. I will pick a free inspector automatically.",
    };
  }

  const inspection = await requireInspectionInOrg(inspectionId, input.organizationId);
  if (inspection.blockId) {
    const block = await storage.getBlock(inspection.blockId);
    if (!block || block.organizationId !== input.organizationId) {
      const err: any = new Error("Inspection not found");
      err.status = 404;
      throw err;
    }
  }

  const explicitAssignee = input.hint.assigneeUserId
    ? String(input.hint.assigneeUserId)
    : extractSecondUuid(input.instruction);
  let assigneeUserId = explicitAssignee || "";
  let rationale = "Assign inspection";
  if (!assigneeUserId) {
    const pick = await pickInspectorForInspection({
      organizationId: input.organizationId,
      scheduledDate: inspection.scheduledDate,
      excludeInspectionId: inspection.id,
    });
    if (!pick) {
      const err: any = new Error("No inspector is available to assign this inspection.");
      err.status = 400;
      throw err;
    }
    assigneeUserId = pick.userId;
    rationale = inspectorPickRationale(pick);
  }

  const next = finalize("assign_inspection", {
    inspectionId,
    assigneeUserId,
  });
  return { ...next, rationale };
}

async function tryRouteAssignInspection(input: {
  organizationId: string;
  instruction: string;
  contextType?: string | null;
  contextId?: string | null;
  hint: Record<string, unknown>;
}): Promise<RoutedIntent | null> {
  const text = input.instruction.toLowerCase();
  if (!/\bassign\b/.test(text) || !/\binspection\b/.test(text)) return null;
  return routeAssignInspection({
    organizationId: input.organizationId,
    instruction: input.instruction,
    contextId: input.contextType === "inspection" ? input.contextId : String(input.hint.inspectionId || ""),
    hint: input.hint,
  });
}

async function tryRouteScheduleInspection(input: {
  organizationId: string;
  instruction: string;
  contextType?: string | null;
  contextId?: string | null;
  hint: Record<string, unknown>;
}): Promise<RoutedIntent | null> {
  const text = input.instruction.toLowerCase();
  const wantsReschedule =
    /\b(reschedule|re-schedule|change(?:\s+the)?\s+date|move(?:\s+the)?\s+date)\b/.test(text) ||
    (input.contextType === "inspection" && /\b(schedule|scheduled date|date)\b/.test(text));
  if (!wantsReschedule) return null;
  if (/\b(add|create|book)\b/.test(text) && !/\breschedule|re-schedule\b/.test(text)) return null;

  const inspectionId = String(
    input.hint.inspectionId ||
      (input.contextType === "inspection" ? input.contextId : "") ||
      extractUuid(input.instruction) ||
      "",
  ).trim();
  const scheduledDate =
    inspectionDateKey(input.hint.scheduledDate) ||
    inspectionDateKey(
      extractQuotedOrLabeled(input.instruction, /\b(?:on|for|to)\s+(\d{4}-\d{2}-\d{2})\b/i),
    );

  if (!inspectionId || !scheduledDate) {
    const fields = [];
    if (!inspectionId) fields.push({ field: "inspectionId", label: "Inspection", hint: "Select the inspection to reschedule" });
    if (!scheduledDate) fields.push({ field: "scheduledDate", label: "Scheduled date", hint: "Select the new date" });
    return {
      actionType: "schedule_inspection",
      params: {
        ...(inspectionId ? { inspectionId } : {}),
        ...(scheduledDate ? { scheduledDate } : {}),
      },
      title: "Reschedule inspection",
      rationale: "Collecting inspection and date",
      affected: [],
      confidence: 0.9,
      needsInput: fields,
      clarificationMessage: "Select the inspection and the new scheduled date. Send stays off until both are selected.",
    };
  }

  await requireInspectionInOrg(inspectionId, input.organizationId);
  return finalize("schedule_inspection", { inspectionId, scheduledDate });
}
