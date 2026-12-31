import type { Express } from "express";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { inspectionCategories, maintenanceRequests, teamCategories, teams, workOrders, type MaintenanceRequest } from "@shared/schema";
import { db } from "../db";
import { storage } from "../storage";
import { isAuthenticated, requireCompanyModule, requireRole } from "../auth";
import { appendWorkOrderEvent } from "./quoteLifecycle";
import { scheduleMaintenancePipelineAfterConfirm } from "./autopilotPipeline";

/** Suggestions only. They are added when an owner presses the button. */
const COMMON_REPAIR_TYPES = [
  "Plumbing",
  "Heating and hot water",
  "Electrical",
  "Gas",
  "Damp and mould",
  "Doors and locks",
  "Windows and glass",
  "Roof and gutters",
  "Appliances",
  "Pests",
  "Garden and outside areas",
  "General repairs",
];

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const problem = (status: number, message: string) => Object.assign(new Error(message), { status });

/** The organisation's own spelling of a repair type, or null when none was chosen. */
export async function repairTypeFor(organizationId: string, chosen: unknown): Promise<string | null> {
  const name = typeof chosen === "string" ? chosen.trim() : "";
  if (!name) return null;
  const types = await storage.getInspectionCategories(organizationId);
  if (!types.length) return null;
  const match = types.find((type) => same(type.name, name));
  if (!match) throw problem(400, "Repair type is not valid for this organisation");
  return match.name;
}

/** Gives a waiting job with nobody on it to the team that handles its repair type. */
export async function sendToMatchingTeam(request: MaintenanceRequest, userId: string) {
  if (!request.category) return;
  const team = await storage.getTeamByCategory(request.organizationId, request.category);
  if (!team) return;
  const [job] = await db
    .update(workOrders)
    .set({ teamId: team.id, updatedAt: new Date() })
    .where(
      and(
        eq(workOrders.organizationId, request.organizationId),
        eq(workOrders.maintenanceRequestId, request.id),
        eq(workOrders.status, "pending_acceptance"),
        isNull(workOrders.teamId),
        isNull(workOrders.assignedToId),
        isNull(workOrders.contractorId),
      ),
    )
    .returning({ id: workOrders.id });
  if (!job) return;
  await appendWorkOrderEvent({
    organizationId: request.organizationId,
    workOrderId: job.id,
    eventType: "team_matched_by_repair_type",
    payload: { teamId: team.id, category: request.category },
  });
  // Follows the organisation's own rule: ask the team now, or wait for staff to confirm.
  await scheduleMaintenancePipelineAfterConfirm({
    organizationId: request.organizationId,
    maintenanceRequestId: request.id,
    reportedByUserId: userId,
  });
}

const typeSchema = z.object({
  name: z.string().trim().min(1, "Give the repair type a name").max(80),
  description: z.string().trim().max(300).nullish(),
  sortOrder: z.coerce.number().int().min(0).max(9999).optional(),
});

/** One change at a time per organisation, so the same name cannot be added twice. */
const changeTypes = <T>(organizationId: string, work: (tx: any, types: (typeof inspectionCategories.$inferSelect)[]) => Promise<T>) =>
  db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`repair-types:${organizationId}`}))`);
    return work(tx, await tx.select().from(inspectionCategories).where(eq(inspectionCategories.organizationId, organizationId)));
  });

export function registerRepairTypeRoutes(app: Express) {
  const staff = [isAuthenticated, requireCompanyModule("maintenance"), requireRole("owner", "clerk", "maintenance_admin", "contractor")];
  const owner = [isAuthenticated, requireCompanyModule("maintenance"), requireRole("owner")];

  /** Runs a route for the signed-in person's organisation and turns known problems into clear answers. */
  const handle = (action: (organizationId: string, req: any) => Promise<unknown>) => async (req: any, res: any) => {
    try {
      const user = await storage.getUser(req.user.id);
      if (!user?.organizationId) return res.status(400).json({ message: "User must belong to an organization" });
      res.json(await action(user.organizationId, req));
    } catch (error: any) {
      if (error instanceof z.ZodError) return res.status(400).json({ message: error.errors[0].message });
      if (error?.status) return res.status(error.status).json({ message: error.message });
      console.error("Repair types:", error);
      res.status(500).json({ message: "Something went wrong with repair types" });
    }
  };

  app.get("/api/repair-types", ...staff, handle((organizationId) => storage.getInspectionCategories(organizationId)));

  app.post("/api/repair-types", ...owner, handle((organizationId, req) => {
    const data = typeSchema.parse(req.body);
    return changeTypes(organizationId, async (tx, types) => {
      if (types.some((type) => same(type.name, data.name))) throw problem(409, "You already have a repair type with that name");
      const [created] = await tx.insert(inspectionCategories).values({ ...data, organizationId }).returning();
      return created;
    });
  }));

  app.post("/api/repair-types/common", ...owner, handle((organizationId) =>
    changeTypes(organizationId, async (tx, types) => {
      const missing = COMMON_REPAIR_TYPES.filter((name) => !types.some((type) => same(type.name, name)));
      if (missing.length) {
        await tx.insert(inspectionCategories).values(missing.map((name) => ({ organizationId, name, sortOrder: COMMON_REPAIR_TYPES.indexOf(name) + 1 })));
      }
      return { added: missing.length };
    }),
  ));

  const orgTeams = (tx: any, organizationId: string) => tx.select({ id: teams.id }).from(teams).where(eq(teams.organizationId, organizationId));

  app.patch("/api/repair-types/:id", ...owner, handle((organizationId, req) => {
    const data = typeSchema.partial().parse(req.body);
    return changeTypes(organizationId, async (tx, types) => {
      const current = types.find((type) => type.id === req.params.id);
      if (!current) throw problem(404, "Repair type not found");
      if (data.name && types.some((type) => type.id !== current.id && same(type.name, data.name!))) {
        throw problem(409, "You already have a repair type with that name");
      }
      const [updated] = await tx
        .update(inspectionCategories)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(inspectionCategories.id, current.id))
        .returning();
      if (updated.name !== current.name) {
        // Teams and repairs keep the name, so they follow the rename.
        await tx
          .update(teamCategories)
          .set({ category: updated.name })
          .where(and(eq(teamCategories.category, current.name), inArray(teamCategories.teamId, orgTeams(tx, organizationId))));
        await tx
          .update(maintenanceRequests)
          .set({ category: updated.name })
          .where(and(eq(maintenanceRequests.organizationId, organizationId), eq(maintenanceRequests.category, current.name)));
      }
      return updated;
    });
  }));

  app.delete("/api/repair-types/:id", ...owner, handle((organizationId, req) =>
    changeTypes(organizationId, async (tx, types) => {
      const current = types.find((type) => type.id === req.params.id);
      if (!current) throw problem(404, "Repair type not found");
      await tx.delete(inspectionCategories).where(eq(inspectionCategories.id, current.id));
      await tx
        .delete(teamCategories)
        .where(and(eq(teamCategories.category, current.name), inArray(teamCategories.teamId, orgTeams(tx, organizationId))));
      return { deleted: true };
    }),
  ));
}
