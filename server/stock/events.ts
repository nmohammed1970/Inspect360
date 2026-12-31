/**
 * External Inventory: what happens after a change has been saved. Runs from the shared outbox, so a
 * failure is retried with a delay and ends up in its dead-letter list. Every message is sent once.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import { users } from "@shared/schema";
import type { ivyEvents } from "@shared/ivySchema";
import { stockExceptions, stockNotifications, stockOrders } from "@shared/stockSchema";
import { EXCEPTION_KINDS, actionsForRole, type ExceptionKind, type StockAction } from "@shared/stock";
import { inventoryEnabled, loadSettings, onUrgentCommit } from "./core";

const HOME = "/block-management/inventory";

/** Lets a test make sending fail, to prove the retry. */
export const delivery: { fail?: (userId: string) => void } = {};

export async function tellPeople(organizationId: string, userIds: Array<string | null | undefined>, eventKey: string, message: { title: string; message: string; href: string; type?: string }) {
  const wanted = [...new Set(userIds.filter((id): id is string => !!id))];
  if (!wanted.length) return;
  const people = await db.select({ id: users.id }).from(users)
    .where(and(eq(users.organizationId, organizationId), inArray(users.id, wanted), sql`${users.role} <> 'tenant'`));
  for (const person of people) {
    const [first] = await db.insert(stockNotifications).values({ organizationId, eventKey, userId: person.id }).onConflictDoNothing().returning();
    if (!first) continue;
    try {
      delivery.fail?.(person.id);
      const saved = await storage.createNotification({ userId: person.id, organizationId, type: message.type ?? "stock_alert", title: message.title, message: message.message, data: { actionUrl: message.href } } as any);
      const { sendNotificationToUser } = await import("../websocket");
      sendNotificationToUser(person.id, { id: saved.id, userId: person.id, organizationId, type: message.type ?? "stock_alert", title: message.title, message: message.message, createdAt: saved.createdAt ?? new Date(), isRead: false } as any);
    } catch (error) {
      // Give the message back, so the retry can send it.
      await db.delete(stockNotifications).where(and(eq(stockNotifications.eventKey, eventKey), eq(stockNotifications.userId, person.id)));
      throw error;
    }
  }
}

/** Owners and maintenance admins who are allowed to do something. */
async function peopleWho(organizationId: string, action: StockAction): Promise<string[]> {
  const settings = await loadSettings(organizationId);
  const team = await db.select({ id: users.id, role: users.role }).from(users).where(and(eq(users.organizationId, organizationId), inArray(users.role, ["owner", "maintenance_admin"])));
  return team.filter((person) => actionsForRole(person.role, settings).has(action)).map((person) => person.id);
}

export function exceptionHref(row: { kind: string; workOrderId: string | null; recordId: string | null; itemId: string | null; locationId: string | null }) {
  if (row.workOrderId && row.kind !== "expired_reserved") return `/maintenance/work-orders/${row.workOrderId}`;
  if (row.kind === "inbound_overdue") return `${HOME}/replenishment?order=${row.recordId}`;
  if (row.kind === "transfer_overdue") return `${HOME}/movements?tab=transfers`;
  if (row.kind === "count_due" || row.kind === "count_stale") return `${HOME}/stocktakes`;
  if (row.itemId) return `${HOME}/items/${row.itemId}`;
  return row.locationId ? `${HOME}/locations/${row.locationId}` : HOME;
}

async function exceptionChanged(event: typeof ivyEvents.$inferSelect) {
  const [row] = await db.select().from(stockExceptions).where(eq(stockExceptions.id, event.sourceRecordId!));
  if (!row || row.status !== "open") return;
  if (row.kind === "job_shortage" && row.facts.enoughHere) return;
  const href = exceptionHref(row);
  const label = EXCEPTION_KINDS[row.kind as ExceptionKind];
  if (row.severity === "urgent") {
    const settings = await loadSettings(row.organizationId);
    const cover = settings.escalationUserIds.length ? settings.escalationUserIds : await peopleWho(row.organizationId, "inventory.view");
    // Told directly first, so an urgent job never waits on anything else.
    await tellPeople(row.organizationId, [row.assigneeUserId, ...cover], `urgent:${row.id}`, { type: "stock_urgent", title: "Urgent job has no stock", message: `${row.title}. ${row.detail ?? ""}`.trim(), href });
    if (cover.length) {
      const { createEmergencyEscalation } = await import("../ivy/emergencyEscalationService");
      await createEmergencyEscalation({
        organizationId: row.organizationId, sourceType: "stock_exception", sourceRecordId: row.id, playbookKey: "stock_shortage_urgent_job", coverUserIds: cover,
        metadata: { title: row.title, href, workOrderId: row.workOrderId, maintenanceRequestId: row.maintenanceRequestId },
      });
    }
    return;
  }
  const people = row.assigneeUserId ? [row.assigneeUserId] : row.severity === "high" ? await peopleWho(row.organizationId, "inventory.replenish.request") : [];
  await tellPeople(row.organizationId, people, `exception:${row.id}:${row.kind}`, { title: label, message: `${row.title}. ${row.detail ?? ""}`.trim(), href });
}

async function stockArrived(event: typeof ivyEvents.$inferSelect) {
  const { itemId, usable } = event.payloadJson as { itemId?: string; usable?: boolean };
  if (!itemId || !usable) return;
  const waiting = await db.select().from(stockExceptions).where(and(eq(stockExceptions.organizationId, event.organizationId), eq(stockExceptions.itemId, itemId), eq(stockExceptions.kind, "job_shortage"), eq(stockExceptions.status, "open")));
  for (const row of waiting) {
    if (Number(row.facts.free) <= 0) continue;
    await tellPeople(event.organizationId, [row.assigneeUserId], `arrived:${event.id}:${row.id}`, { type: "stock_arrived", title: "Stock has arrived for a job", message: `${row.title}. Reserve it for the job.`, href: exceptionHref(row) });
  }
}

export async function handleStockEvent(event: typeof ivyEvents.$inferSelect) {
  if (!(await inventoryEnabled(event.organizationId))) return;
  const { organizationId, sourceRecordId: id } = event;
  const name = event.eventType.slice("inventory.".length);
  if (name === "exception.opened" || name === "exception.updated") return exceptionChanged(event);
  if (name === "stock.received" || name === "transfer.received") return stockArrived(name === "transfer.received" ? { ...event, payloadJson: { ...event.payloadJson, usable: true } } : event);
  if (name.startsWith("replenishment.")) {
    const [order] = await db.select().from(stockOrders).where(eq(stockOrders.id, id!));
    if (!order) return;
    const href = `${HOME}/replenishment?order=${order.id}`;
    if (name === "replenishment.submitted" && order.status === "submitted") {
      const approvers = (await peopleWho(organizationId, "inventory.replenish.approve")).filter((person) => person !== order.submittedBy);
      await tellPeople(organizationId, approvers, `order:${order.id}:${order.version}:submitted`, { title: `Stock order ${order.number} needs approval`, message: "Check the quantities, supplier and price.", href });
    } else if (name === "replenishment.approved" || name === "replenishment.rejected") {
      const approved = name.endsWith("approved");
      await tellPeople(organizationId, [order.submittedBy, order.createdBy].filter((person) => person !== order.decidedBy), `order:${order.id}:${order.version}:${approved ? "approved" : "rejected"}`, {
        title: `Stock order ${order.number} was ${approved ? "approved" : "rejected"}`, message: approved ? "Place it with the supplier, then record the order reference." : (order.decisionReason ?? ""), href,
      });
    }
    return;
  }
  if (name === "adjustment.requested" || name === "stocktake.discrepancy") {
    const count = name === "stocktake.discrepancy";
    const people = (await peopleWho(organizationId, count ? "inventory.stocktake.approve" : "inventory.adjust.approve")).filter((person) => person !== event.actorId);
    await tellPeople(organizationId, people, `${name}:${id}:${event.id}`, { title: count ? "A stocktake needs approval" : "A stock adjustment needs approval", message: "Review it in External Inventory.", href: count ? `${HOME}/stocktakes?count=${id}` : `${HOME}/movements?tab=adjustments` });
  }
}

/** Urgent alerts go now. If this fails, the normal tick retries them. */
onUrgentCommit(() => {
  void import("../ivy/outboxService").then(({ tickIvyOutbox }) => tickIvyOutbox(100)).catch((error) => console.error("[inventory] urgent alert will be retried", error));
});
