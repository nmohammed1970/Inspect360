/** External Inventory API. Every request reloads the person's role and stores before doing anything. */
import type { Express, Request, Response } from "express";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { isAuthenticated, requireCompanyModule } from "../auth";
import { db } from "../db";
import { organizations } from "@shared/schema";
import { stockDrafts } from "@shared/stockSchema";
import "./events";
import * as catalogue from "./catalogue";
import { fail, loadActor, need, wire, zOperationId, type StockActor } from "./core";
import * as counting from "./counts";
import { importStock, importTemplate } from "./importer";
import * as jobs from "./jobs";
import * as stock from "./movements";
import * as ordering from "./orders";
import * as read from "./queries";
import { runReport, toCsv, toPdf } from "./reports";

const BASE = "/api/block-management/inventory";

type Handler = (actor: StockActor, req: Request, res: Response) => unknown;

export function sendStockError(res: Response, error: any) {
  if (error instanceof z.ZodError || error?.name === "ZodError") {
    const issue = error.issues[0];
    return res.status(400).json({ error: /^(Required|Invalid)/.test(issue.message) ? `Check ${issue.path.join(" ") || "the form"}: ${issue.message.toLowerCase()}` : issue.message, code: "INVALID_INPUT", details: error.issues });
  }
  const status = error?.status ?? 500;
  if (status >= 500) console.error("[inventory]", error);
  res.status(status).json({ error: status >= 500 ? "Something went wrong. Nothing was changed." : error.message, code: error?.code, details: error?.details });
}

/** Work captured without a connection, sent again through the normal checks. */
const OFFLINE: Record<string, (actor: StockActor, payload: any) => Promise<unknown>> = {
  issue: (actor, { workOrderId, ...body }) => jobs.issue(actor, z.string().parse(workOrderId), body),
  consume: (actor, body) => jobs.consume(actor, body),
  return: (actor, body) => jobs.returnStock(actor, body),
  receive: (actor, body) => stock.receive(actor, body),
  need: (actor, { workOrderId, ...body }) => jobs.addNeed(actor, z.string().parse(workOrderId), body),
  count: (actor, { countId, ...body }) => counting.countAction(actor, z.string().parse(countId), body),
};
const syncInput = z.object({
  operationId: zOperationId,
  command: z.enum(Object.keys(OFFLINE) as [string, ...string[]]),
  payload: z.record(z.string(), z.unknown()),
  label: z.string().max(300).nullish(),
  capturedAt: z.coerce.date().nullish(),
  /** Who recorded it, on a device that several people may use. */
  capturedBy: z.string().nullish(),
});

async function syncOffline(actor: StockActor, body: unknown) {
  const input = syncInput.parse(body);
  if (input.capturedBy && input.capturedBy !== actor.userId) fail(403, "The person who recorded this needs to sign in to post it", "NOT_YOURS");
  const mine = and(eq(stockDrafts.organizationId, actor.organizationId), eq(stockDrafts.operationId, input.operationId));
  const [known] = await db.select().from(stockDrafts).where(mine);
  if (known) {
    if (known.createdBy !== actor.userId) fail(409, "This reference was already used for something else", "OPERATION_REUSED");
    return { status: known.status, problem: known.problem };
  }
  try {
    // A count is never submitted or approved from an offline copy.
    if (input.command === "count" && (input.payload.action !== "save" || input.payload.submit)) fail(400, "Submit the count once you're back online", "ONLINE_ONLY");
    await OFFLINE[input.command](actor, { ...input.payload, operationId: input.operationId });
    return { status: "posted" };
  } catch (error: any) {
    const invalid = error?.name === "ZodError";
    if (!invalid && !(error?.status >= 400 && error?.status < 500)) throw error;
    const problem = invalid ? "Some details were missing or not valid" : error.message;
    await db.insert(stockDrafts).values({ organizationId: actor.organizationId, operationId: input.operationId, command: input.command, payload: input.payload, label: input.label ?? null, problem, capturedAt: input.capturedAt ?? null, createdBy: actor.userId! }).onConflictDoNothing();
    return { status: "review", problem };
  }
}

async function resolveDraft(actor: StockActor, id: string, action: string) {
  const [draft] = await db.select().from(stockDrafts).where(and(eq(stockDrafts.id, id), eq(stockDrafts.organizationId, actor.organizationId)));
  const wide = actor.role === "owner" || actor.role === "maintenance_admin";
  if (!draft || (!wide && draft.createdBy !== actor.userId)) fail(404, "Offline record not found", "DRAFT_NOT_FOUND");
  if (draft.status !== "review") fail(409, "This has already been dealt with", "ALREADY_DECIDED");
  if (action === "retry") {
    try {
      await OFFLINE[draft.command](actor, { ...draft.payload, operationId: draft.operationId });
    } catch (error: any) {
      if (error?.status) await db.update(stockDrafts).set({ problem: error.message }).where(eq(stockDrafts.id, id));
      throw error;
    }
  }
  const status = action === "retry" ? "posted" : "discarded";
  await db.update(stockDrafts).set({ status, resolvedBy: actor.userId, resolvedAt: new Date() }).where(eq(stockDrafts.id, id));
  return { id, status };
}

export function registerStockRoutes(app: Express) {
  const gate = [isAuthenticated, requireCompanyModule("block_management")] as const;
  const route = (method: "get" | "post" | "put", path: string, handler: Handler) =>
    app[method](`${BASE}${path}`, ...gate, async (req: any, res) => {
      try {
        const actor = await loadActor(req.user.id);
        if (!actor.actions.size) fail(403, "You don't have access to External Inventory", "STOCK_FORBIDDEN");
        const result = await handler(actor, req, res);
        if (!res.headersSent) res.json(wire(result, actor));
      } catch (error) {
        sendStockError(res, error);
      }
    });
  const filter = (req: Request) => read.filterInput.parse(Object.fromEntries(Object.entries(req.query).filter(([, v]) => v !== "")));

  route("get", "/context", (actor) => read.context(actor));
  route("get", "/overview", (actor, req) => read.overview(actor, filter(req)));
  route("get", "/stock", (actor, req) => read.stockRegister(actor, filter(req)));
  route("get", "/lookup", (actor, req) => read.lookup(actor, String(req.query.code ?? "")));
  route("post", "/exceptions/:id/snooze", (actor, req) => read.snoozeException(actor, req.params.id, req.body));

  route("put", "/settings", (actor, req) => catalogue.saveSettings(actor, req.body));
  route("post", "/pools", (actor, req) => catalogue.savePool(actor, null, req.body));
  route("put", "/pools/:id", (actor, req) => catalogue.savePool(actor, req.params.id, req.body));
  route("get", "/locations", (actor) => read.locationList(actor));
  route("get", "/locations/:id", (actor, req) => read.locationDetail(actor, req.params.id));
  route("post", "/locations", (actor, req) => catalogue.saveLocation(actor, null, req.body));
  route("put", "/locations/:id", (actor, req) => catalogue.saveLocation(actor, req.params.id, req.body));
  route("post", "/locations/:id/status", (actor, req) => catalogue.setLocationStatus(actor, req.params.id, req.body));
  route("get", "/items/:id", (actor, req) => read.itemDetail(actor, req.params.id));
  route("post", "/items", (actor, req) => catalogue.saveItem(actor, null, req.body));
  route("put", "/items/:id", (actor, req) => catalogue.saveItem(actor, req.params.id, req.body));
  route("post", "/items/:id/status", (actor, req) => catalogue.setItemStatus(actor, req.params.id, req.body));
  route("put", "/policies", (actor, req) => catalogue.savePolicy(actor, req.body));
  route("post", "/lots/:id/recall", (actor, req) => stock.recallLot(actor, req.params.id, req.body));

  route("post", "/receive", (actor, req) => stock.receive(actor, req.body));
  route("post", "/quarantine", (actor, req) => stock.quarantine(actor, req.body));
  route("get", "/adjustments", (actor, req) => read.adjustments(actor, filter(req).status));
  route("post", "/adjustments", (actor, req) => stock.adjust(actor, req.body));
  route("post", "/adjustments/:id/decide", (actor, req) => stock.decideAdjustment(actor, req.params.id, req.body));
  route("post", "/revalue", (actor, req) => stock.revalue(actor, req.body));
  route("get", "/transfers", (actor, req) => read.transfers(actor, filter(req)));
  route("post", "/transfers", (actor, req) => stock.transfer(actor, req.body));
  route("post", "/transfers/:id/action", (actor, req) => stock.transferAction(actor, req.params.id, req.body));
  route("get", "/movements", (actor, req) => read.movements(actor, filter(req)));
  route("get", "/custody", (actor) => read.custody(actor));

  route("get", "/jobs/:workOrderId", (actor, req) => jobs.jobMaterials(actor, req.params.workOrderId));
  route("post", "/jobs/:workOrderId/needs", (actor, req) => jobs.addNeed(actor, req.params.workOrderId, req.body));
  route("put", "/jobs/:workOrderId/needs/:id", (actor, req) => jobs.changeNeed(actor, req.params.workOrderId, req.params.id, req.body));
  route("post", "/jobs/:workOrderId/reserve", (actor, req) => jobs.reserve(actor, req.params.workOrderId, req.body));
  route("post", "/jobs/:workOrderId/release", (actor, req) => jobs.release(actor, req.params.workOrderId, req.body));
  route("post", "/jobs/:workOrderId/issue", (actor, req) => jobs.issue(actor, req.params.workOrderId, req.body));
  route("post", "/jobs/:workOrderId/allow-completion", (actor, req) => jobs.allowCompletion(actor, req.params.workOrderId, req.body));
  route("post", "/checkout", (actor, req) => jobs.checkout(actor, req.body));
  route("post", "/consume", (actor, req) => jobs.consume(actor, req.body));
  route("post", "/consume/reverse", (actor, req) => jobs.reverseUse(actor, req.body));
  route("post", "/return", (actor, req) => jobs.returnStock(actor, req.body));
  route("post", "/write-off", (actor, req) => jobs.writeOffCustody(actor, req.body));
  route("get", "/ppm-plans/:planId/materials", (actor, req) => jobs.planMaterials(actor, req.params.planId));
  route("put", "/ppm-plans/:planId/materials", (actor, req) => jobs.savePlanMaterials(actor, req.params.planId, req.body));

  route("get", "/orders", (actor, req) => read.orders(actor, { status: filter(req).status, itemId: filter(req).itemId }));
  route("get", "/orders/:id", (actor, req) => read.orderDetail(actor, req.params.id));
  route("post", "/orders", (actor, req) => ordering.saveOrder(actor, null, req.body));
  route("put", "/orders/:id", (actor, req) => ordering.saveOrder(actor, req.params.id, req.body));
  route("post", "/orders/:id/action", (actor, req) => ordering.orderAction(actor, req.params.id, req.body));

  route("get", "/counts", (actor) => read.counts(actor));
  route("get", "/counts/:id", (actor, req) => read.countDetail(actor, req.params.id));
  route("post", "/counts", (actor, req) => counting.startCount(actor, req.body));
  route("post", "/counts/:id/action", (actor, req) => counting.countAction(actor, req.params.id, req.body));

  route("get", "/blocks/:blockId/summary", (actor, req) => read.blockSummary(actor, req.params.blockId, Math.min(730, Math.max(1, Number(req.query.days) || 90))));
  route("get", "/assets/:assetId/usage", (actor, req) => read.assetUsage(actor, req.params.assetId));

  route("get", "/health", (actor) => read.health(actor));
  route("post", "/health/:id/retry", (actor, req) => read.retryEvent(actor, req.params.id));
  route("post", "/sync", (actor, req) => syncOffline(actor, req.body));
  route("get", "/drafts", (actor) => read.offlineDrafts(actor));
  route("post", "/drafts/:id/:action", (actor, req) => {
    if (req.params.action !== "retry" && req.params.action !== "discard") fail(404, "Not found");
    return resolveDraft(actor, req.params.id, req.params.action);
  });

  app.get(`${BASE}/reports/:key`, ...gate, async (req: any, res) => {
    try {
      const actor = await loadActor(req.user.id);
      const format = String(req.query.format ?? "json");
      if (format !== "json") need(actor, "inventory.export");
      const { format: _ignored, ...query } = req.query;
      const report = await runReport(actor, req.params.key, read.filterInput.parse(Object.fromEntries(Object.entries(query).filter(([, v]) => v !== ""))));
      const name = `${report.key}-${report.asOf.slice(0, 10)}`;
      res.setHeader("Cache-Control", "no-store");
      if (format === "csv") return res.type("text/csv").setHeader("Content-Disposition", `attachment; filename="${name}.csv"`).send(toCsv(report));
      if (format === "pdf") {
        const [org] = await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, actor.organizationId));
        return res.type("application/pdf").setHeader("Content-Disposition", `attachment; filename="${name}.pdf"`).send(Buffer.from(await toPdf(report, org.name)));
      }
      res.json(report);
    } catch (error) {
      sendStockError(res, error);
    }
  });
  app.get(`${BASE}/import/template`, ...gate, async (req: any, res) => {
    try {
      need(await loadActor(req.user.id), "inventory.manage_catalogue");
      res.type("text/csv").setHeader("Content-Disposition", 'attachment; filename="external-inventory-template.csv"').send(importTemplate());
    } catch (error) {
      sendStockError(res, error);
    }
  });
  route("post", "/import", (actor, req) => importStock(actor, req.body));
}
