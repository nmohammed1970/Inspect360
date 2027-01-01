/**
 * Works out which property or block a question is about (named in the message,
 * or open on screen) and gathers that record's own data, so IVY answers from the
 * full picture instead of a short organisation-wide sample.
 */
import type { IvyEvidenceSource } from "./contextLoader";

type Row = Record<string, any>;

export type AskFocusInput = {
  message?: string | null;
  location?: string | null;
};

export type AskFocusData = {
  properties: Row[];
  blocks: Row[];
  tenants: Row[];
  inspections: Row[];
  compliance: Row[];
  maintenance: Row[];
  workOrders: Row[];
  /** Overdue rent periods; empty when the viewer may not see finance. */
  arrears: Row[];
  now: Date;
};

export type AskFocusTarget = { kind: "property" | "block"; id: string };

export type AskFocus = {
  /** Where the focus came from: the question itself, or the open page. */
  from: "message" | "page";
  records: Row[];
  /** Several records share the name used – IVY should ask or compare them. */
  candidates: Row[];
  sources: IvyEvidenceSource[];
};

const MAX_TARGETS = 3;
const MAX_CANDIDATES = 12;
const CLOSED_MAINTENANCE = new Set(["completed", "closed", "resolved", "cancelled"]);
const OPEN_WORK_ORDERS = new Set(["pending_acceptance", "assigned", "in_progress", "waiting_parts"]);

function words(text: unknown): string {
  return ` ${String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;
}

function mentions(message: string, name: unknown): boolean {
  const needle = words(name);
  return needle.trim().length >= 3 && message.includes(needle);
}

/** "Westfield House, Flat 1" → ["Westfield House", "Flat 1"]; single plain words are too vague. */
function nameParts(name: unknown): string[] {
  return String(name || "")
    .split(/[,/|–—]|\s-\s/)
    .map((part) => part.trim())
    .filter((part) => part && (/\d/.test(part) || /\s/.test(part)) && !/^\d+$/.test(part));
}

function personName(row: Row): string {
  return [row.tenantFirstName, row.tenantLastName].filter(Boolean).join(" ").trim();
}

/** Records named in the message. More than MAX_TARGETS equal matches means the name is ambiguous. */
export function findNamedTargets(
  message: string | null | undefined,
  data: Pick<AskFocusData, "properties" | "blocks" | "tenants">,
): AskFocusTarget[] {
  const text = words(message);
  if (!text.trim()) return [];

  const blocks = data.blocks.filter((b) => mentions(text, b.name));
  const blockIds = new Set(blocks.map((b) => b.id));

  const full = data.properties.filter((p) => mentions(text, p.name));
  if (full.length) {
    // "Oak House Flat 1" also contains "Oak House": keep the most specific names.
    const specific = full.filter(
      (p) => !full.some((o) => o.id !== p.id && words(o.name) !== words(p.name) && words(o.name).includes(words(p.name))),
    );
    const inBlock = specific.filter((p) => blockIds.has(p.blockId));
    return (inBlock.length ? inBlock : specific).map((p) => ({ kind: "property", id: p.id }));
  }

  // The building's name on its own means the block, so it does not count towards a flat.
  const blockName = new Map(data.blocks.map((b) => [b.id, words(b.name)]));
  const scored = data.properties
    .map((p) => ({
      p,
      score:
        nameParts(p.name).filter(
          (part) => mentions(text, part) && words(part) !== blockName.get(p.blockId),
        ).length * 2 + (blockIds.has(p.blockId) ? 1 : 0),
    }))
    .filter((row) => row.score >= 2);
  const best = Math.max(0, ...scored.map((row) => row.score));
  const partial = scored.filter((row) => row.score === best).map((row) => row.p);
  if (partial.length) return partial.map((p) => ({ kind: "property", id: p.id }));
  if (blocks.length) return blocks.map((b) => ({ kind: "block", id: b.id }));

  const homes = new Set(
    data.tenants
      .filter((t) => t.isActive && personName(t).includes(" ") && mentions(text, personName(t)))
      .map((t) => t.propertyId),
  );
  return [...homes].map((id) => ({ kind: "property", id }));
}

/** The record open on screen, from the page address. */
export function findPageTarget(
  location: string | null | undefined,
  data: Pick<AskFocusData, "properties" | "blocks" | "tenants" | "inspections" | "maintenance" | "workOrders">,
): AskFocusTarget | null {
  const [, section, second, third] = String(location || "").split("?")[0].split("/");
  if (!section || !second) return null;
  const place = (row: Row | undefined): AskFocusTarget | null =>
    row?.propertyId
      ? { kind: "property", id: row.propertyId }
      : row?.blockId
        ? { kind: "block", id: row.blockId }
        : null;

  if (section === "properties" && data.properties.some((p) => p.id === second)) {
    return { kind: "property", id: second };
  }
  if (section === "blocks" && data.blocks.some((b) => b.id === second)) {
    return { kind: "block", id: second };
  }
  if (section === "inspections") return place(data.inspections.find((i) => i.id === second));
  if (section === "tenants") {
    const rows = data.tenants.filter((t) => t.tenantId === second || t.id === second);
    return place(rows.find((t) => t.isActive) || rows[0]);
  }
  const orderId = section === "work-orders" ? second : second === "work-orders" ? third : null;
  if (orderId) return place(data.workOrders.find((w) => w.id === orderId)?.maintenanceRequest);
  if (section === "maintenance") return place(data.maintenance.find((m) => m.id === second));
  return null;
}

function day(value: unknown): string | null {
  if (!value) return null;
  const date = new Date(value as string);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function shortDay(value: unknown): string | null {
  const iso = day(value);
  return iso && new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

const newest = (key: string) => (a: Row, b: Row) =>
  new Date(b[key] || 0).getTime() - new Date(a[key] || 0).getTime();

function occupancy(data: AskFocusData, propertyId: string): boolean {
  return data.tenants.some((t) => t.isActive && t.propertyId === propertyId);
}

function describe(target: AskFocusTarget, data: AskFocusData) {
  const isBlock = target.kind === "block";
  const row = (isBlock ? data.blocks : data.properties).find((r) => r.id === target.id);
  if (!row) return null;

  const units = isBlock ? data.properties.filter((p) => p.blockId === row.id) : [];
  const unitIds = new Set(units.map((u) => u.id));
  const unitName = (id: string) => data.properties.find((p) => p.id === id)?.name;
  const here = (r: Row) =>
    isBlock ? r.blockId === row.id || unitIds.has(r.propertyId) : r.propertyId === row.id;
  const where = (r: Row) => (isBlock && r.propertyId ? { property: unitName(r.propertyId) } : {});
  const status = (expiry: unknown) =>
    !expiry ? "no expiry date" : new Date(expiry as string) < data.now ? "expired" : "current";

  const documents = data.compliance
    .filter(here)
    .sort((a, b) => new Date(a.expiryDate || "9999-12-31").getTime() - new Date(b.expiryDate || "9999-12-31").getTime());
  const open = data.maintenance
    .filter((m) => here(m) && !CLOSED_MAINTENANCE.has(m.status))
    .sort(newest("createdAt"));
  const closed = data.maintenance
    .filter((m) => here(m) && CLOSED_MAINTENANCE.has(m.status))
    .sort(newest("updatedAt"));
  const inspections = data.inspections.filter(here).sort(newest("scheduledDate"));
  const tenants = data.tenants.filter((t) => t.isActive && here(t));
  const orders = data.workOrders.filter(
    (w) => OPEN_WORK_ORDERS.has(w.status) && here(w.maintenanceRequest || {}),
  );
  const arrears = data.arrears.filter(here);

  const sources: IvyEvidenceSource[] = [
    {
      type: "property",
      id: row.id,
      label: `${isBlock ? "Block" : "Property"} · ${row.name}`,
      href: `/${isBlock ? "blocks" : "properties"}/${row.id}`,
    },
    ...documents.slice(0, 12).map((d) => ({
      type: "compliance",
      id: d.id,
      label: `${status(d.expiryDate) === "expired" ? "Expired" : "Document"} · ${d.documentType || "Compliance"} · ${row.name}`,
      href: `/compliance?documentId=${d.id}`,
    })),
    ...open.slice(0, 12).map((m) => ({
      type: "maintenance",
      id: m.id,
      label: `Repair · ${m.title || "Maintenance"} · ${row.name}`,
      href: `/maintenance?tab=requests&requestId=${m.id}`,
    })),
    ...inspections.slice(0, 8).map((i) => ({
      type: "inspection",
      id: i.id,
      label: ["Inspection", String(i.type || "").replace(/_/g, " "), shortDay(i.scheduledDate), row.name]
        .filter(Boolean)
        .join(" · "),
      href: `/inspections/${i.id}/capture`,
    })),
    ...tenants.slice(0, 8).map((t) => ({
      type: "tenant",
      id: t.id,
      label: `Tenant · ${personName(t) || t.tenantEmail || "Tenant"} · ${row.name}`,
      href: `/tenants/${t.tenantId}`,
    })),
    ...arrears.slice(0, 1).map((r) => ({
      type: "finance",
      id: String(r.id),
      label: `Rent arrears · ${r.tenantName} · ${row.name}`,
      href: `/properties/${r.propertyId}`,
    })),
  ];

  const record: Row = {
    kind: target.kind,
    name: row.name,
    address: row.address || null,
    ...(isBlock
      ? {
          unitCount: units.length,
          occupiedUnits: units.filter((u) => occupancy(data, u.id)).length,
          units: units.slice(0, 40).map((u) => ({ name: u.name, occupied: occupancy(data, u.id) })),
        }
      : {
          block: data.blocks.find((b) => b.id === row.blockId)?.name || null,
          occupied: tenants.length > 0,
        }),
    counts: {
      complianceDocuments: documents.length,
      expiredDocuments: documents.filter((d) => status(d.expiryDate) === "expired").length,
      openMaintenance: open.length,
      closedMaintenance: closed.length,
      inspections: inspections.length,
      activeTenants: tenants.length,
      openWorkOrders: orders.length,
    },
    complianceDocuments: documents.slice(0, 25).map((d) => ({
      type: d.documentType,
      expires: day(d.expiryDate),
      status: status(d.expiryDate),
      ...where(d),
    })),
    openMaintenance: open.slice(0, 15).map((m) => ({
      title: m.title,
      priority: m.priority,
      status: m.status,
      reported: day(m.createdAt),
      assignedTo:
        [m.assignedToUser?.firstName, m.assignedToUser?.lastName].filter(Boolean).join(" ") || "nobody",
      ...where(m),
    })),
    recentlyClosedMaintenance: closed
      .slice(0, 5)
      .map((m) => ({ title: m.title, closed: day(m.updatedAt), ...where(m) })),
    inspections: inspections
      .slice(0, 10)
      .map((i) => ({ type: i.type, status: i.status, date: day(i.scheduledDate), ...where(i) })),
    tenants: tenants.slice(0, 25).map((t) => ({
      name: personName(t) || t.tenantEmail || "Tenant",
      leaseStart: day(t.leaseStartDate),
      leaseEnd: day(t.leaseEndDate),
      ...where(t),
    })),
    openWorkOrders: orders.slice(0, 10).map((w) => ({
      title: w.maintenanceRequest?.title,
      status: w.status,
      scheduled: day(w.scheduledAt),
    })),
  };
  if (arrears.length) {
    record.rentArrears = {
      overduePeriods: arrears.length,
      outstanding: sumByCurrency(arrears),
      oldestDue: day(arrears[0].dueDate),
    };
  }
  return { record, sources };
}

export function sumByCurrency(rows: Row[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const row of rows) {
    const currency = String(row.currency || "GBP");
    totals[currency] = Math.round(((totals[currency] || 0) + Number(row.amountOutstanding || 0)) * 100) / 100;
  }
  return totals;
}

export function buildAskFocus(input: AskFocusInput, data: AskFocusData): AskFocus | null {
  const named = findNamedTargets(input.message, data);
  if (named.length > MAX_TARGETS) {
    return {
      from: "message",
      records: [],
      candidates: named.slice(0, MAX_CANDIDATES).map(({ kind, id }) => {
        const row = (kind === "block" ? data.blocks : data.properties).find((r) => r.id === id);
        return {
          name: row?.name,
          block: data.blocks.find((b) => b.id === row?.blockId)?.name || null,
          ...(kind === "property" ? { occupied: occupancy(data, id) } : {}),
        };
      }),
      sources: named.slice(0, MAX_CANDIDATES).map(({ kind, id }) => ({
        type: "property",
        id,
        label: `Property · ${(kind === "block" ? data.blocks : data.properties).find((r) => r.id === id)?.name}`,
        href: `/${kind === "block" ? "blocks" : "properties"}/${id}`,
      })),
    };
  }
  const page = named.length ? null : findPageTarget(input.location, data);
  const targets = named.length ? named : page ? [page] : [];
  const described = targets.map((target) => describe(target, data)).filter((d) => d !== null);
  if (!described.length) return null;
  return {
    from: named.length ? "message" : "page",
    records: described.map((d) => d.record),
    candidates: [],
    sources: described.flatMap((d) => d.sources),
  };
}
