import type { MonitorCandidate } from "../monitorService";
import type { FindingInput, ScanContext } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;

export function asDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function daysBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / DAY_MS);
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function isOpenStatus(status: string | null | undefined, closed: string[]): boolean {
  return !closed.includes(String(status || "").toLowerCase());
}

export function propertyLabel(ctx: ScanContext, propertyId: string | null | undefined): string {
  if (!propertyId) return "Portfolio";
  return ctx.propertyName.get(propertyId) || "Property";
}

export function finding(input: FindingInput): MonitorCandidate {
  const due = input.dueAt ?? null;
  return {
    recordType: input.recordType,
    recordId: input.recordId,
    alertKind: input.alertKind,
    windowKey: input.windowKey || "immediate",
    category: input.category || input.module,
    severity: input.severity,
    title: input.title,
    detail: input.reason,
    href: input.href,
    dueAt: due,
    propertyId: input.propertyId ?? null,
    blockId: input.blockId ?? null,
    assigneeUserId: input.assigneeUserId ?? null,
    metadata: {
      module: input.module,
      reason: input.reason,
      recommendedAction: input.recommendedAction,
      recordStatus: input.status ?? null,
      relatedLabel: input.relatedLabel ?? null,
      tenantId: input.tenantId ?? null,
      updatedAt: input.updatedAt ? String(input.updatedAt) : null,
      entityKey: `${input.recordType}:${input.recordId}:${input.alertKind}`,
    },
  };
}

export async function safeScan(
  label: string,
  run: () => Promise<MonitorCandidate[]>,
): Promise<MonitorCandidate[]> {
  try {
    return await run();
  } catch (error) {
    console.error(`[ivy] monitor scan failed: ${label}`, error);
    return [];
  }
}

export function expirySeverity(daysUntil: number): string {
  if (daysUntil < 0) return "urgent";
  if (daysUntil <= 7) return "high";
  if (daysUntil <= 15) return "medium";
  return "low";
}
