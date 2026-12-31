/**
 * Create-form field catalogs for IVY Act clarification.
 * Mirrors the main UI create forms (scalar fields only — no uploads/editors).
 */

export type ActFormField = {
  field: string;
  label: string;
  hint?: string;
  /** Must be present before preview persists. */
  required?: boolean;
  /** Accept aliases when parsing "key: value" replies. */
  aliases?: string[];
};

export type ActFormCatalog = {
  actionType: string;
  entityLabel: string;
  fields: ActFormField[];
};

export const CREATE_PROPERTY_FORM: ActFormCatalog = {
  actionType: "create_property",
  entityLabel: "property/unit",
  fields: [
    { field: "name", label: "Name", required: true, hint: "e.g. Flat 3 or IVY testing unit", aliases: ["unit name", "property name"] },
    { field: "address", label: "Address", required: true, hint: "Full street address" },
    {
      field: "propertyType",
      label: "Property type",
      hint: "apartment, house, studio, flat, townhouse, …",
      aliases: ["type", "property type"],
    },
    {
      field: "blockId",
      label: "Block",
      hint: "Block/building name (or say none)",
      aliases: ["block", "building"],
    },
    { field: "bedrooms", label: "Bedrooms", hint: "Number 1–30", aliases: ["beds"] },
    { field: "kitchens", label: "Kitchens", hint: "Number 1–30" },
    { field: "bathrooms", label: "Bathrooms", hint: "Number 1–30", aliases: ["baths"] },
    { field: "livingRooms", label: "Living rooms", hint: "Number 1–30", aliases: ["living", "reception"] },
    {
      field: "hmoClassification",
      label: "HMO classification",
      hint: "HMO, NOT_HMO, UNSURE, or none",
      aliases: ["hmo"],
    },
  ],
};

export const CREATE_BLOCK_FORM: ActFormCatalog = {
  actionType: "create_block",
  entityLabel: "block",
  fields: [
    { field: "name", label: "Name", required: true, hint: "e.g. Block C" },
    { field: "address", label: "Address", required: true },
    { field: "useType", label: "Use type", hint: "residential, mixed_use, commercial, …", aliases: ["use"] },
    { field: "status", label: "Status", hint: "active, mobilising, archived, …" },
    { field: "storeys", label: "Storeys", hint: "Number of floors" },
    { field: "heightMetres", label: "Height (metres)", hint: "Optional", aliases: ["height"] },
    { field: "uprn", label: "UPRN", hint: "Optional property reference" },
    { field: "reference", label: "Reference", hint: "Internal reference code", aliases: ["ref"] },
    { field: "notes", label: "Notes" },
  ],
};

export const CREATE_MAINTENANCE_FORM: ActFormCatalog = {
  actionType: "create_maintenance",
  entityLabel: "maintenance request",
  fields: [
    { field: "title", label: "Title", required: true, hint: "e.g. Boiler not heating" },
    {
      field: "propertyId",
      label: "Property/unit or block",
      required: true,
      hint: "Name of the unit/property OR block",
      aliases: ["property", "unit", "block", "location"],
    },
    { field: "description", label: "Description", hint: "Details of the issue", aliases: ["details"] },
    {
      field: "priority",
      label: "Priority",
      hint: "low, medium, high, or urgent",
    },
    { field: "dueDate", label: "Due date", hint: "YYYY-MM-DD", aliases: ["due"] },
  ],
};

export const CREATE_INSPECTION_FORM: ActFormCatalog = {
  actionType: "create_inspection",
  entityLabel: "inspection",
  fields: [
    {
      field: "type",
      label: "Inspection type",
      required: true,
      hint: "check_in, check_out, routine, inventory, hmo, …",
      aliases: ["inspection type"],
    },
    {
      field: "propertyId",
      label: "Property/unit or block",
      required: true,
      hint: "Name of the unit/property OR block (not both)",
      aliases: ["property", "unit", "block", "location"],
    },
    {
      field: "templateId",
      label: "Inspection template",
      required: true,
      hint: "Select an inspection template",
      aliases: ["template", "inspection template"],
    },
    {
      field: "scheduledDate",
      label: "Scheduled date",
      required: true,
      hint: "YYYY-MM-DD",
      aliases: ["date", "schedule", "on"],
    },
    { field: "notes", label: "Notes" },
  ],
};

export const ACT_CREATE_FORMS: ActFormCatalog[] = [
  CREATE_PROPERTY_FORM,
  CREATE_BLOCK_FORM,
  CREATE_MAINTENANCE_FORM,
  CREATE_INSPECTION_FORM,
];

export function getCreateFormCatalog(actionType: string): ActFormCatalog | undefined {
  return ACT_CREATE_FORMS.find((c) => c.actionType === actionType);
}

/** Fields still missing from a draft (required-only when `requiredOnly`). */
export function missingFormFields(
  catalog: ActFormCatalog,
  draft: Record<string, unknown>,
  opts?: { requiredOnly?: boolean; treatBlockOrPropertySatisfied?: boolean },
): ActFormField[] {
  return catalog.fields.filter((f) => {
    if (opts?.requiredOnly && !f.required) return false;

    // Special: propertyId catalog field is satisfied by propertyId OR blockId
    if (f.field === "propertyId" && opts?.treatBlockOrPropertySatisfied !== false) {
      const hasProp = draft.propertyId != null && String(draft.propertyId).trim() !== "";
      const hasBlock = draft.blockId != null && String(draft.blockId).trim() !== "";
      // Explicit "none" for block-only forms handled elsewhere
      if (hasProp || hasBlock) return false;
      return true;
    }

    // blockId on property create is optional — only missing if we want all fields
    if (f.field === "blockId" && draft.blockId === null) return false;

    const v = draft[f.field];
    if (v === undefined || v === null) return true;
    if (typeof v === "string" && !v.trim()) return true;
    return false;
  });
}

export function formatMissingFieldsPrompt(
  catalog: ActFormCatalog,
  missing: ActFormField[],
): string {
  if (missing.length === 0) return "";
  const lines = missing.map((f) => {
    const req = f.required ? "required" : "optional";
    return `- **${f.label}** (${req})${f.hint ? `: ${f.hint}` : ""}`;
  });
  return [
    `To create this ${catalog.entityLabel}, I still need:`,
    ...lines,
    "",
    "Reply with one or more lines like `name: …` / `address: …`.",
    "When you're done with optionals, say `defaults` or `that's all` and I'll preview with what we have.",
  ].join("\n");
}

/** Parse `key: value` pairs from a user reply (multi-line or same-line). */
export function parseLabeledActFields(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const raw = String(text || "").trim();
  if (!raw) return out;

  // Multi-line first
  const lines = raw.split(/\n|;/).map((l) => l.trim()).filter(Boolean);
  const pairRe =
    /^(name|address|type|property\s*type|block|building|bedrooms?|beds|kitchens?|bathrooms?|baths|living(?:\s*rooms?)?|reception|hmo(?:\s*classification)?|notes?|title|description|details|priority|due(?:\s*date)?|date|schedule|scheduled(?:\s*date)?|uprn|reference|ref|status|use(?:\s*type)?|storeys?|height(?:\s*\(?metres?\)?)?|unit|property|location|inspection\s*type|template|inspection\s*template|template\s*id)\s*[:=]\s*(.+)$/i;

  for (const line of lines) {
    const m = line.match(pairRe);
    if (m) {
      out[normalizeActFieldKey(m[1])] = m[2].trim();
      continue;
    }
  }

  // Same-line multiple pairs: "name: X address: Y type: flat"
  if (Object.keys(out).length === 0 || lines.length === 1) {
    const globalRe =
      /\b(name|address|type|property\s*type|block|building|bedrooms?|beds|kitchens?|bathrooms?|baths|living(?:\s*rooms?)?|reception|hmo(?:\s*classification)?|notes?|title|description|details|priority|due(?:\s*date)?|date|schedule|scheduled(?:\s*date)?|uprn|reference|ref|status|use(?:\s*type)?|storeys?|height(?:\s*\(?metres?\)?)?|unit|property|location|inspection\s*type|template|inspection\s*template|template\s*id)\s*[:=]\s*/gi;
    const matches = [...raw.matchAll(globalRe)];
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const key = normalizeActFieldKey(m[1]);
      const start = (m.index || 0) + m[0].length;
      const end = i + 1 < matches.length ? matches[i + 1].index! : raw.length;
      const val = raw.slice(start, end).trim().replace(/[;,]+$/, "").trim();
      if (val) out[key] = val;
    }
  }

  return out;
}

export function normalizeActFieldKey(rawKey: string): string {
  const k = rawKey.toLowerCase().replace(/\s+/g, " ").trim();
  const map: Record<string, string> = {
    name: "name",
    address: "address",
    type: "propertyType",
    "property type": "propertyType",
    block: "blockName",
    building: "blockName",
    bedroom: "bedrooms",
    bedrooms: "bedrooms",
    beds: "bedrooms",
    kitchen: "kitchens",
    kitchens: "kitchens",
    bathroom: "bathrooms",
    bathrooms: "bathrooms",
    baths: "bathrooms",
    living: "livingRooms",
    "living room": "livingRooms",
    "living rooms": "livingRooms",
    reception: "livingRooms",
    hmo: "hmoClassification",
    "hmo classification": "hmoClassification",
    note: "notes",
    notes: "notes",
    title: "title",
    description: "description",
    details: "description",
    priority: "priority",
    due: "dueDate",
    "due date": "dueDate",
    date: "scheduledDate",
    schedule: "scheduledDate",
    "scheduled date": "scheduledDate",
    uprn: "uprn",
    reference: "reference",
    ref: "reference",
    status: "status",
    use: "useType",
    "use type": "useType",
    storey: "storeys",
    storeys: "storeys",
    height: "heightMetres",
    "height metres": "heightMetres",
    "height (metres)": "heightMetres",
    unit: "propertyName",
    property: "propertyName",
    location: "propertyName",
    "inspection type": "type",
    template: "templateId",
    "inspection template": "templateId",
    "template id": "templateId",
  };
  return map[k] || k;
}

export function wantsDefaultsOrDone(text: string): boolean {
  const t = String(text || "").toLowerCase().trim();
  return /^(defaults?|skip(?:\s+optional)?|that'?s\s+all|done|use\s+defaults?|no\s+more|proceed|confirm)\.?$/i.test(
    t,
  );
}
