import type { Express } from "express";
import { and, desc, eq, type SQL } from "drizzle-orm";
import { isAuthenticated, requireCompanyModule, requireRole } from "../auth";
import { db } from "../db";
import { storage } from "../storage";
import * as bm from "./service";

function andAll(...parts: Array<SQL | undefined>) {
  const filtered = parts.filter(Boolean) as SQL[];
  return and(...filtered);
}

function handle(res: any, error: any, fallback: string) {
  const status = error?.status || 500;
  // Expected business rules (4xx) are guidance, not server failures — avoid scary logs.
  if (status >= 500) {
    console.error(fallback, error);
  }
  res.status(status).json({
    error: error?.message || fallback,
    code: error?.code,
    details: error?.details,
  });
}

async function orgUser(req: any, res: any) {
  const user = await storage.getUser(req.user.id);
  if (!user?.organizationId) {
    res.status(403).json({ error: "No organization found" });
    return null;
  }
  return user;
}

export function registerBlockManagementRoutes(app: Express) {
  const gate = [isAuthenticated, requireCompanyModule("block_management")] as const;
  const writeGate = [...gate, requireRole("owner", "compliance")] as const;

  // ---- Locations ----
  app.get("/api/block-management/blocks/:blockId/locations", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.listLocations(user.organizationId!, req.params.blockId));
    } catch (e) {
      handle(res, e, "Failed to list locations");
    }
  });

  app.post("/api/block-management/locations", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createLocation(user.organizationId!, req.body));
    } catch (e) {
      handle(res, e, "Failed to create location");
    }
  });

  app.post("/api/block-management/assets/:assetId/qr", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.ensureAssetQr(user.organizationId!, req.params.assetId));
    } catch (e) {
      handle(res, e, "Failed to issue QR");
    }
  });

  app.get("/api/block-management/assets/by-qr/:token", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.resolveAssetByQr(user.organizationId!, req.params.token));
    } catch (e) {
      handle(res, e, "Failed to resolve QR");
    }
  });

  // ---- Stakeholders ----
  app.get("/api/block-management/blocks/:blockId/stakeholders", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.listStakeholders(user.organizationId!, req.params.blockId));
    } catch (e) {
      handle(res, e, "Failed to list stakeholders");
    }
  });

  app.post("/api/block-management/stakeholders", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createStakeholder(user.organizationId!, req.body));
    } catch (e) {
      handle(res, e, "Failed to create stakeholder");
    }
  });

  // ---- Mobilisation ----
  app.get("/api/block-management/mobilisation/templates", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const tpl = await bm.ensureDefaultTemplate(user.organizationId!);
      res.json([tpl]);
    } catch (e) {
      handle(res, e, "Failed to list templates");
    }
  });

  app.get("/api/block-management/mobilisation", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const blockId = req.query.blockId as string | undefined;
      const rows = await db
        .select()
        .from(bm.mobilisationPlans)
        .where(
          andAll(
            eq(bm.mobilisationPlans.organizationId, user.organizationId!),
            blockId ? eq(bm.mobilisationPlans.blockId, blockId) : undefined,
          ),
        )
        .orderBy(desc(bm.mobilisationPlans.createdAt));
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list mobilisation plans");
    }
  });

  app.post("/api/block-management/mobilisation", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createMobilisationPlan(user.organizationId!, req.body));
    } catch (e) {
      handle(res, e, "Failed to create mobilisation plan");
    }
  });

  app.get("/api/block-management/mobilisation/:planId", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.getMobilisationPlan(user.organizationId!, req.params.planId));
    } catch (e) {
      handle(res, e, "Failed to get plan");
    }
  });

  app.patch("/api/block-management/mobilisation/items/:itemId", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.patchMobilisationItem(user.organizationId!, req.params.itemId, req.body));
    } catch (e) {
      handle(res, e, "Failed to update item");
    }
  });

  app.post("/api/block-management/mobilisation/:planId/approve", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(
        await bm.approveMobilisationPlan(user.organizationId!, req.params.planId, user.id, req.body?.exception || null),
      );
    } catch (e) {
      handle(res, e, "Failed to approve plan");
    }
  });

  // ---- Compliance → job + inspection helper ----
  app.post("/api/block-management/compliance-to-job", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.complianceToJob(user.organizationId!, user.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to create compliance job");
    }
  });

  app.get("/api/block-management/blocks/:blockId/inspection-entry", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await bm.assertBlockInOrg(user.organizationId!, req.params.blockId);
      res.json({
        createInspectionHref: `/inspections/new?blockId=${encodeURIComponent(req.params.blockId)}`,
        templateHint: "Block Inspection",
      });
    } catch (e) {
      handle(res, e, "Failed to resolve inspection entry");
    }
  });

  // ---- Documents ----
  app.get("/api/block-management/blocks/:blockId/documents", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await bm.assertBlockInOrg(user.organizationId!, req.params.blockId);
      const docs = await db
        .select()
        .from(bm.buildingDocuments)
        .where(
          and(
            eq(bm.buildingDocuments.organizationId, user.organizationId!),
            eq(bm.buildingDocuments.blockId, req.params.blockId),
          ),
        )
        .orderBy(desc(bm.buildingDocuments.updatedAt));
      res.json(docs);
    } catch (e) {
      handle(res, e, "Failed to list documents");
    }
  });

  app.post("/api/block-management/documents", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createBuildingDocument(user.organizationId!, user.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to create document");
    }
  });

  app.post("/api/block-management/documents/:id/versions", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(
        await bm.supersedeBuildingDocument(
          user.organizationId!,
          req.params.id,
          user.id,
          req.body.fileUrl,
          req.body.changeReason,
        ),
      );
    } catch (e) {
      handle(res, e, "Failed to add version");
    }
  });

  app.post("/api/block-management/documents/:id/approve", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.approveBuildingDocument(user.organizationId!, req.params.id, user.id));
    } catch (e) {
      handle(res, e, "Failed to approve document");
    }
  });

  // ---- PPM ----
  app.get("/api/block-management/ppm", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await bm.requireBmSubFlag(user.organizationId!, "bmPpmEnabled");
      const blockId = req.query.blockId as string | undefined;
      const rows = await db
        .select()
        .from(bm.ppmPlans)
        .where(
          andAll(
            eq(bm.ppmPlans.organizationId, user.organizationId!),
            blockId ? eq(bm.ppmPlans.blockId, blockId) : undefined,
          ),
        );
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list PPM plans");
    }
  });

  app.post("/api/block-management/ppm", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createPpmPlan(user.organizationId!, req.body));
    } catch (e) {
      handle(res, e, "Failed to create PPM plan");
    }
  });

  app.post("/api/block-management/ppm/run", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.runPpmEmitter(user.organizationId!, req.body?.planId));
    } catch (e) {
      handle(res, e, "Failed to run PPM emitter");
    }
  });

  // ---- Projects / S20 ----
  app.get("/api/block-management/projects", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await bm.requireBmSubFlag(user.organizationId!, "bmS20Enabled");
      const blockId = req.query.blockId as string | undefined;
      const rows = await db
        .select()
        .from(bm.bmProjects)
        .where(
          andAll(
            eq(bm.bmProjects.organizationId, user.organizationId!),
            blockId ? eq(bm.bmProjects.blockId, blockId) : undefined,
          ),
        )
        .orderBy(desc(bm.bmProjects.createdAt));
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list projects");
    }
  });

  app.post("/api/block-management/projects", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createProject(user.organizationId!, req.body));
    } catch (e) {
      handle(res, e, "Failed to create project");
    }
  });

  app.post("/api/block-management/projects/:id/legal-approve", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await bm.requireBmSubFlag(user.organizationId!, "bmS20Enabled");
      const [row] = await db
        .update(bm.bmProjects)
        .set({ legalApprovedAt: new Date(), legalApprovalUserId: user.id, updatedAt: new Date() })
        .where(and(eq(bm.bmProjects.id, req.params.id), eq(bm.bmProjects.organizationId, user.organizationId!)))
        .returning();
      res.json(row);
    } catch (e) {
      handle(res, e, "Failed to legal-approve");
    }
  });

  app.post("/api/block-management/projects/:id/finance-approve", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await bm.requireBmSubFlag(user.organizationId!, "bmS20Enabled");
      const [row] = await db
        .update(bm.bmProjects)
        .set({ financeApprovedAt: new Date(), financeApprovalUserId: user.id, updatedAt: new Date() })
        .where(and(eq(bm.bmProjects.id, req.params.id), eq(bm.bmProjects.organizationId, user.organizationId!)))
        .returning();
      res.json(row);
    } catch (e) {
      handle(res, e, "Failed to finance-approve");
    }
  });

  app.post("/api/block-management/projects/:id/award", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.awardProject(user.organizationId!, req.params.id, user.id));
    } catch (e) {
      handle(res, e, "Failed to award project");
    }
  });

  app.post("/api/block-management/projects/:id/tenders", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await bm.requireBmSubFlag(user.organizationId!, "bmS20Enabled");
      const [row] = await db
        .insert(bm.bmTenders)
        .values({
          organizationId: user.organizationId!,
          projectId: req.params.id,
          supplierContactId: req.body.supplierContactId,
          supplierName: req.body.supplierName,
          bidAmount: req.body.bidAmount,
          exclusions: req.body.exclusions,
          recommendation: !!req.body.recommendation,
          notes: req.body.notes,
        })
        .returning();
      res.status(201).json(row);
    } catch (e) {
      handle(res, e, "Failed to add tender");
    }
  });

  // ---- Legal / Insurance / Risk ----
  app.get("/api/block-management/legal-cases", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const blockId = req.query.blockId as string | undefined;
      const rows = await db
        .select()
        .from(bm.legalCases)
        .where(
          andAll(
            eq(bm.legalCases.organizationId, user.organizationId!),
            blockId ? eq(bm.legalCases.blockId, blockId) : undefined,
          ),
        )
        .orderBy(desc(bm.legalCases.createdAt));
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list legal cases");
    }
  });

  app.post("/api/block-management/legal-cases", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createLegalCase(user.organizationId!, req.body));
    } catch (e) {
      handle(res, e, "Failed to create legal case");
    }
  });

  app.get("/api/block-management/leases", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const blockId = req.query.blockId as string | undefined;
      const rows = await db
        .select()
        .from(bm.leaseRegisters)
        .where(
          andAll(
            eq(bm.leaseRegisters.organizationId, user.organizationId!),
            blockId ? eq(bm.leaseRegisters.blockId, blockId) : undefined,
          ),
        );
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list leases");
    }
  });

  app.post("/api/block-management/leases", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await bm.assertBlockInOrg(user.organizationId!, req.body.blockId);
      const [row] = await db
        .insert(bm.leaseRegisters)
        .values({
          organizationId: user.organizationId!,
          blockId: req.body.blockId,
          propertyId: req.body.propertyId,
          buildingDocumentId: req.body.buildingDocumentId,
          partiesJson: req.body.partiesJson || [],
          startAt: req.body.startAt ? new Date(req.body.startAt) : null,
          termMonths: req.body.termMonths,
          demiseSummary: req.body.demiseSummary,
          verifiedClausesJson: req.body.verifiedClausesJson || [],
        })
        .returning();
      res.status(201).json(row);
    } catch (e) {
      handle(res, e, "Failed to create lease register");
    }
  });

  app.get("/api/block-management/insurance/policies", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const blockId = req.query.blockId as string | undefined;
      const rows = await db
        .select()
        .from(bm.insurancePolicies)
        .where(
          andAll(
            eq(bm.insurancePolicies.organizationId, user.organizationId!),
            blockId ? eq(bm.insurancePolicies.blockId, blockId) : undefined,
          ),
        );
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list policies");
    }
  });

  app.post("/api/block-management/insurance/policies", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createInsurancePolicy(user.organizationId!, req.body));
    } catch (e) {
      handle(res, e, "Failed to create policy");
    }
  });

  app.post("/api/block-management/insurance/incidents", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await bm.assertBlockInOrg(user.organizationId!, req.body.blockId);
      const [row] = await db
        .insert(bm.insuranceIncidents)
        .values({
          organizationId: user.organizationId!,
          blockId: req.body.blockId,
          propertyId: req.body.propertyId,
          policyId: req.body.policyId,
          occurredAt: new Date(req.body.occurredAt || Date.now()),
          incidentType: req.body.incidentType || "general",
          severity: req.body.severity || "medium",
          reporterUserId: user.id,
          restricted: req.body.restricted !== false,
          summary: req.body.summary,
          maintenanceRequestId: req.body.maintenanceRequestId,
        })
        .returning();
      res.status(201).json(row);
    } catch (e) {
      handle(res, e, "Failed to log incident");
    }
  });

  app.post("/api/block-management/insurance/claims", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await bm.assertBlockInOrg(user.organizationId!, req.body.blockId);
      const [row] = await db
        .insert(bm.insuranceClaims)
        .values({
          organizationId: user.organizationId!,
          blockId: req.body.blockId,
          incidentId: req.body.incidentId,
          policyId: req.body.policyId,
          claimReference: req.body.claimReference,
          notes: req.body.notes,
        })
        .returning();
      res.status(201).json(row);
    } catch (e) {
      handle(res, e, "Failed to open claim");
    }
  });

  app.get("/api/block-management/risk", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const blockId = req.query.blockId as string | undefined;
      const rows = await db
        .select()
        .from(bm.riskRegisterItems)
        .where(
          andAll(
            eq(bm.riskRegisterItems.organizationId, user.organizationId!),
            blockId ? eq(bm.riskRegisterItems.blockId, blockId) : undefined,
          ),
        );
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list risks");
    }
  });

  app.post("/api/block-management/risk", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createRiskItem(user.organizationId!, req.body));
    } catch (e) {
      handle(res, e, "Failed to create risk item");
    }
  });

  // ---- Client packs ----
  app.get("/api/block-management/packs", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const rows = await db
        .select()
        .from(bm.clientPacks)
        .where(eq(bm.clientPacks.organizationId, user.organizationId!))
        .orderBy(desc(bm.clientPacks.createdAt));
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list packs");
    }
  });

  app.post("/api/block-management/packs", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createClientPackDraft(user.organizationId!, user.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to create pack");
    }
  });

  app.post("/api/block-management/packs/:id/approve", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const [row] = await db
        .update(bm.clientPacks)
        .set({
          status: "approved",
          approvedAt: new Date(),
          approvedByUserId: user.id,
          updatedAt: new Date(),
        })
        .where(and(eq(bm.clientPacks.id, req.params.id), eq(bm.clientPacks.organizationId, user.organizationId!)))
        .returning();
      res.json(row);
    } catch (e) {
      handle(res, e, "Failed to approve pack");
    }
  });

  app.post("/api/block-management/packs/:id/publish", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.publishClientPack(user.organizationId!, req.params.id, user.id));
    } catch (e) {
      handle(res, e, "Failed to publish pack");
    }
  });

  app.get("/api/block-management/portal/packs", isAuthenticated, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.listPortalPacksForUser(user.organizationId!, user.id));
    } catch (e) {
      handle(res, e, "Failed to list portal packs");
    }
  });

  // ---- SC finance ----
  app.get("/api/block-management/finance/variance", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.getScVariance(user.organizationId!, req.query.blockId as string | undefined));
    } catch (e) {
      handle(res, e, "Failed to get variance");
    }
  });

  app.post("/api/block-management/finance/import-budgets", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
      res.status(201).json(await bm.importScBudgetLines(user.organizationId!, lines));
    } catch (e) {
      handle(res, e, "Failed to import budgets");
    }
  });

  app.post("/api/block-management/finance/batches/:id/commit", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.commitScBatch(user.organizationId!, req.params.id, user.id));
    } catch (e) {
      handle(res, e, "Failed to commit batch");
    }
  });

  app.get("/api/block-management/finance/budgets", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await bm.requireBmSubFlag(user.organizationId!, "bmFinanceImportEnabled");
      const blockId = req.query.blockId as string | undefined;
      const rows = await db
        .select()
        .from(bm.scBudgetLines)
        .where(
          andAll(
            eq(bm.scBudgetLines.organizationId, user.organizationId!),
            blockId ? eq(bm.scBudgetLines.blockId, blockId) : undefined,
          ),
        );
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list budgets");
    }
  });

  // Sub-flag toggles (owner) — nested under company modules update path alternative
  app.patch("/api/block-management/sub-flags", isAuthenticated, requireRole("owner"), async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const org = await storage.getOrganization(user.organizationId!);
      if (!org?.blockManagementEnabled) {
        return res.status(403).json({ error: "Enable Block Management first" });
      }
      const patch: Record<string, boolean> = {};
      for (const key of ["bmPpmEnabled", "bmS20Enabled", "bmFinanceImportEnabled", "bmPortalsEnabled"] as const) {
        if (typeof req.body?.[key] === "boolean") patch[key] = req.body[key];
      }
      const updated = await storage.updateOrganization(user.organizationId!, patch as any);
      res.json(updated);
    } catch (e) {
      handle(res, e, "Failed to update sub-flags");
    }
  });
}
