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

/** Assigned-block scope for managers (clerks); owners/compliance are org-wide. */
async function scopedBlockFilter(user: { id: string; role?: string | null; organizationId?: string | null }, requestedBlockId?: string) {
  return bm.resolveScopedBlockFilter(user.organizationId!, user, requestedBlockId);
}

async function assertBlockAccess(
  user: { id: string; role?: string | null; organizationId?: string | null },
  blockId: string,
) {
  await bm.assertBlockAccessible(user.organizationId!, blockId, user);
}

async function filterRowsForUser<T>(
  user: { id: string; role?: string | null; organizationId?: string | null },
  rows: T[],
  getBlockId: (row: T) => string | null | undefined,
) {
  const scope = await bm.resolveAccessibleBlockIds(user.organizationId!, user);
  return bm.filterByAccessibleBlocks(rows, getBlockId, scope);
}

export function registerBlockManagementRoutes(app: Express) {
  const gate = [isAuthenticated, requireCompanyModule("block_management")] as const;
  const writeGate = [...gate, requireRole("owner", "compliance")] as const;

  // ---- Locations ----
  app.get("/api/block-management/blocks/:blockId/locations", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await assertBlockAccess(user, req.params.blockId);
      res.json(await bm.listLocations(user.organizationId!, req.params.blockId));
    } catch (e) {
      handle(res, e, "Failed to list locations");
    }
  });

  app.get("/api/block-management/blocks/:blockId/cost-schedule-codes", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await assertBlockAccess(user, req.params.blockId);
      res.json(await bm.listCostScheduleCodes(user.organizationId!, req.params.blockId));
    } catch (e) {
      handle(res, e, "Failed to list cost schedule codes");
    }
  });

  app.get("/api/block-management/blocks/:blockId/activity", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await assertBlockAccess(user, req.params.blockId);
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      res.json(await bm.listBlockActivity(user.organizationId!, req.params.blockId, limit));
    } catch (e) {
      handle(res, e, "Failed to list block activity");
    }
  });

  app.post("/api/block-management/locations", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createLocation(user.organizationId!, req.body, user.id));
    } catch (e) {
      handle(res, e, "Failed to create location");
    }
  });

  /** Alias used by asset register flow when creating a missing location under a block. */
  app.post("/api/block-management/blocks/:blockId/locations", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(
        await bm.createLocation(
          user.organizationId!,
          { ...req.body, blockId: req.params.blockId },
          user.id,
        ),
      );
    } catch (e) {
      handle(res, e, "Failed to create location");
    }
  });

  app.patch("/api/block-management/locations/:locationId", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.updateLocation(user.organizationId!, req.params.locationId, req.body, user.id));
    } catch (e) {
      handle(res, e, "Failed to update location");
    }
  });

  app.get(
    "/api/block-management/locations/:locationId/move-preview",
    ...gate,
    async (req: any, res) => {
      try {
        const user = await orgUser(req, res);
        if (!user) return;
        const newParentId =
          req.query.newParentId === undefined || req.query.newParentId === "" || req.query.newParentId === "null"
            ? null
            : String(req.query.newParentId);
        res.json(await bm.previewLocationMove(user.organizationId!, req.params.locationId, newParentId));
      } catch (e) {
        handle(res, e, "Failed to preview location move");
      }
    },
  );

  app.post("/api/block-management/locations/:locationId/move", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.moveLocation(user.organizationId!, req.params.locationId, req.body, user.id));
    } catch (e) {
      handle(res, e, "Failed to move location");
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

  app.post("/api/block-management/assets/:assetId/qr/rotate", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.rotateAssetQr(user.organizationId!, req.params.assetId, user.id));
    } catch (e) {
      handle(res, e, "Failed to rotate QR");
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

  app.get("/api/block-management/assets/:assetId/related", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.getAssetRelated(user.organizationId!, req.params.assetId));
    } catch (e) {
      handle(res, e, "Failed to load asset related data");
    }
  });

  app.post(
    "/api/block-management/assets/:assetId/lifecycle/convert-to-capex",
    ...writeGate,
    async (req: any, res) => {
      try {
        const user = await orgUser(req, res);
        if (!user) return;
        res.status(201).json(
          await bm.convertAssetFundingToCapex(user.organizationId!, req.params.assetId, user.id, req.body),
        );
      } catch (e) {
        handle(res, e, "Failed to convert funding proposal to CAPEX");
      }
    },
  );

  // ---- Stakeholders ----
  app.get("/api/block-management/stakeholders", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await bm.listStakeholders(user.organizationId!, {
        blockId: filter.blockId,
        propertyId: req.query.propertyId as string | undefined,
        role: req.query.role as string | undefined,
        verificationStatus: req.query.verificationStatus as string | undefined,
        portalScope: req.query.portalScope as string | undefined,
      });
      if (filter.blockId) return res.json(rows);
      res.json(await filterRowsForUser(user, rows, (r: any) => r.blockId));
    } catch (e) {
      handle(res, e, "Failed to list stakeholders");
    }
  });

  app.get("/api/block-management/blocks/:blockId/stakeholders", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await assertBlockAccess(user, req.params.blockId);
      res.json(await bm.listStakeholders(user.organizationId!, { blockId: req.params.blockId }));
    } catch (e) {
      handle(res, e, "Failed to list stakeholders");
    }
  });

  app.post("/api/block-management/stakeholders", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      if (Array.isArray(req.body?.roles) && req.body.roles.length) {
        res
          .status(201)
          .json(await bm.createStakeholdersMultiRole(user.organizationId!, req.body, user.id));
        return;
      }
      res.status(201).json(await bm.createStakeholder(user.organizationId!, req.body, user.id));
    } catch (e) {
      handle(res, e, "Failed to create stakeholder");
    }
  });

  app.post("/api/block-management/stakeholders/transfer", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.transferStakeholderOwnership(user.organizationId!, req.body, user.id));
    } catch (e) {
      handle(res, e, "Failed to transfer ownership");
    }
  });

  app.get("/api/block-management/stakeholders/:stakeholderId", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.getStakeholder(user.organizationId!, req.params.stakeholderId));
    } catch (e) {
      handle(res, e, "Failed to get stakeholder");
    }
  });

  app.patch("/api/block-management/stakeholders/:stakeholderId", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(
        await bm.patchStakeholder(user.organizationId!, req.params.stakeholderId, req.body || {}, user.id),
      );
    } catch (e) {
      handle(res, e, "Failed to update stakeholder");
    }
  });

  app.post(
    "/api/block-management/stakeholders/:stakeholderId/invite-portal",
    ...writeGate,
    async (req: any, res) => {
      try {
        const user = await orgUser(req, res);
        if (!user) return;
        res.json(
          await bm.inviteStakeholderPortal(
            user.organizationId!,
            req.params.stakeholderId,
            req.body?.portalScope || "unit",
            user.id,
          ),
        );
      } catch (e) {
        handle(res, e, "Failed to invite portal user");
      }
    },
  );

  app.post(
    "/api/block-management/stakeholders/:stakeholderId/revoke-portal",
    ...writeGate,
    async (req: any, res) => {
      try {
        const user = await orgUser(req, res);
        if (!user) return;
        res.json(
          await bm.revokeStakeholderPortal(user.organizationId!, req.params.stakeholderId, user.id),
        );
      } catch (e) {
        handle(res, e, "Failed to revoke portal access");
      }
    },
  );

  app.post("/api/block-management/people/notice/preview", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.previewHubNoticeRecipients(user.organizationId!, req.body || {}));
    } catch (e) {
      handle(res, e, "Failed to preview notice recipients");
    }
  });

  app.post("/api/block-management/people/notice", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.sendHubBuildingNotice(user.organizationId!, user.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to send building notice");
    }
  });

  // ---- Mobilisation ----
  app.get("/api/block-management/mobilisation/templates", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.listMobilisationTemplates(user.organizationId!));
    } catch (e) {
      handle(res, e, "Failed to list templates");
    }
  });

  app.get("/api/block-management/mobilisation", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await bm.listMobilisationPlans(user.organizationId!, filter.blockId);
      if (filter.blockId) return res.json(rows);
      res.json(await filterRowsForUser(user, rows, (r: any) => r.blockId));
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

  app.get("/api/block-management/mobilisation/:planId/export", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const format = req.query.format === "csv" ? "csv" : "json";
      const result = await bm.exportMobilisationHandover(
        user.organizationId!,
        req.params.planId,
        format,
      );
      res.setHeader("Content-Type", result.contentType);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="mobilisation-${req.params.planId}.${format === "csv" ? "csv" : "json"}"`,
      );
      res.send(result.body);
    } catch (e) {
      handle(res, e, "Failed to export handover");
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

  app.post(
    "/api/block-management/mobilisation/items/:itemId/request-evidence",
    ...writeGate,
    async (req: any, res) => {
      try {
        const user = await orgUser(req, res);
        if (!user) return;
        res
          .status(201)
          .json(
            await bm.requestMobilisationEvidence(
              user.organizationId!,
              req.params.itemId,
              user.id,
              req.body || {},
            ),
          );
      } catch (e) {
        handle(res, e, "Failed to request evidence");
      }
    },
  );

  app.post(
    "/api/block-management/mobilisation/items/:itemId/review",
    ...writeGate,
    async (req: any, res) => {
      try {
        const user = await orgUser(req, res);
        if (!user) return;
        res.json(
          await bm.reviewMobilisationEvidence(user.organizationId!, req.params.itemId, req.body || {}),
        );
      } catch (e) {
        handle(res, e, "Failed to review evidence");
      }
    },
  );

  app.post(
    "/api/block-management/mobilisation/items/:itemId/to-work-order",
    ...writeGate,
    async (req: any, res) => {
      try {
        const user = await orgUser(req, res);
        if (!user) return;
        res
          .status(201)
          .json(
            await bm.mobilisationItemToWorkOrder(
              user.organizationId!,
              req.params.itemId,
              user.id,
            ),
          );
      } catch (e) {
        handle(res, e, "Failed to create work order");
      }
    },
  );

  app.post("/api/block-management/mobilisation/:planId/approve", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(
        await bm.approveMobilisationPlan(
          user.organizationId!,
          req.params.planId,
          user.id,
          req.body?.exception || null,
        ),
      );
    } catch (e) {
      handle(res, e, "Failed to approve plan");
    }
  });

  // ---- Compliance → job + inspection helper ----
  app.get("/api/block-management/compliance", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) {
        return res.json({
          obligations: [],
          findings: [],
          evidenceQueue: [],
          notApplicable: [],
          kpis: {},
          selectedObligation: null,
        });
      }
      const surface = await bm.getBmComplianceSurface(user.organizationId!, {
        blockId: filter.blockId,
        obligationId: req.query.obligationId as string | undefined,
      });
      if (filter.blockId) return res.json(surface);
      const scope = await bm.resolveAccessibleBlockIds(user.organizationId!, user);
      res.json({
        ...surface,
        obligations: bm.filterByAccessibleBlocks(surface.obligations || [], (r: any) => r.blockId, scope),
        findings: bm.filterByAccessibleBlocks(surface.findings || [], (r: any) => r.blockId, scope),
        evidenceQueue: bm.filterByAccessibleBlocks(
          surface.evidenceQueue || [],
          (r: any) => r.blockId,
          scope,
        ),
        notApplicable: bm.filterByAccessibleBlocks(
          surface.notApplicable || [],
          (r: any) => r.blockId,
          scope,
        ),
      });
    } catch (e) {
      handle(res, e, "Failed to load compliance surface");
    }
  });

  app.get("/api/block-management/compliance/safety-pack", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) {
        res.setHeader("Content-Type", "application/json");
        return res.json({ blockId: null, evidence: [] });
      }
      // Safety pack requires a concrete block for managers without org-wide access.
      if (!filter.blockId && filter.blockIds) {
        return res.status(400).json({
          error: "blockId required for assigned-manager safety pack export",
          code: "BM_BLOCK_SCOPE",
        });
      }
      const pack = await bm.exportBmSafetyPack(user.organizationId!, {
        blockId: filter.blockId,
      });
      res.setHeader("Content-Type", "application/json");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="safety-pack${pack.blockId ? `-${pack.blockId}` : ""}.json"`,
      );
      res.json(pack);
    } catch (e) {
      handle(res, e, "Failed to export safety pack");
    }
  });

  app.post("/api/block-management/compliance-to-job", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.complianceToJob(user.organizationId!, user.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to create compliance job");
    }
  });

  app.post(
    "/api/block-management/compliance-jobs/:requestId/verify",
    ...writeGate,
    async (req: any, res) => {
      try {
        const user = await orgUser(req, res);
        if (!user) return;
        const mr = await storage.getMaintenanceRequest(req.params.requestId);
        if (!mr || mr.organizationId !== user.organizationId) {
          return res.status(404).json({ error: "Maintenance request not found" });
        }
        const { isComplianceSourcedMaintenance } = await import("./complianceVerification");
        if (!isComplianceSourcedMaintenance(mr as any)) {
          return res.status(400).json({
            error: "Not a compliance remedial job",
            code: "NOT_COMPLIANCE_JOB",
          });
        }
        const action = String(req.body?.action || "verify").toLowerCase();
        const notes = req.body?.notes != null ? String(req.body.notes) : null;
        if (action === "reject" && !notes?.trim()) {
          return res.status(400).json({
            error: "Rejection requires notes",
            code: "REJECT_REASON_REQUIRED",
          });
        }
        const updated = await storage.updateMaintenanceRequest(mr.id, {
          verificationStatus: action === "reject" ? "rejected" : "verified",
          verifiedAt: new Date(),
          verifiedBy: user.id,
          verificationNotes: notes,
          status: action === "reject" ? "open" : mr.status,
        } as any);
        res.json(updated);
      } catch (e) {
        handle(res, e, "Failed to verify compliance job");
      }
    },
  );

  app.get("/api/block-management/blocks/:blockId/inspection-entry", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await assertBlockAccess(user, req.params.blockId);
      res.json({
        createInspectionHref: `/inspections/new?blockId=${encodeURIComponent(req.params.blockId)}`,
        templateHint: "Block Inspection",
      });
    } catch (e) {
      handle(res, e, "Failed to resolve inspection entry");
    }
  });

  // ---- Documents (Screen 12) ----
  app.get("/api/block-management/documents", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await bm.listBuildingDocuments(user.organizationId!, {
        blockId: filter.blockId,
        tab: req.query.tab as "all" | "required" | "review" | "superseded" | undefined,
        status: req.query.status as string | undefined,
        category: req.query.category as string | undefined,
        ownerUserId: req.query.ownerUserId as string | undefined,
        classification: req.query.classification as string | undefined,
      });
      if (filter.blockId) return res.json(rows);
      res.json(await filterRowsForUser(user, rows, (r: any) => r.blockId));
    } catch (e) {
      handle(res, e, "Failed to list documents");
    }
  });

  app.get("/api/block-management/blocks/:blockId/documents", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await assertBlockAccess(user, req.params.blockId);
      res.json(await bm.listBuildingDocuments(user.organizationId!, { blockId: req.params.blockId }));
    } catch (e) {
      handle(res, e, "Failed to list documents");
    }
  });

  app.get("/api/block-management/documents/:id", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const doc = await bm.getBuildingDocument(user.organizationId!, req.params.id);
      const docBlockId = doc?.document?.blockId ?? (doc as { blockId?: string } | null)?.blockId;
      if (docBlockId) await assertBlockAccess(user, docBlockId);
      res.json(doc);
    } catch (e) {
      handle(res, e, "Failed to get document");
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
        await bm.supersedeBuildingDocument(user.organizationId!, req.params.id, user.id, {
          fileUrl: req.body.fileUrl,
          changeReason: req.body.changeReason,
          effectiveAt: req.body.effectiveAt,
          permissionsJson: req.body.permissionsJson,
          reviewerUserId: req.body.reviewerUserId,
        }),
      );
    } catch (e) {
      handle(res, e, "Failed to add version");
    }
  });

  app.post("/api/block-management/documents/:id/submit-review", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.submitBuildingDocumentForReview(user.organizationId!, req.params.id, user.id));
    } catch (e) {
      handle(res, e, "Failed to submit document for review");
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

  app.post("/api/block-management/documents/:id/reject", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(
        await bm.rejectBuildingDocument(
          user.organizationId!,
          req.params.id,
          user.id,
          String(req.body.reason || ""),
        ),
      );
    } catch (e) {
      handle(res, e, "Failed to reject document");
    }
  });

  app.post("/api/block-management/documents/request-evidence", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.requestDocumentEvidence(user.organizationId!, user.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to request evidence");
    }
  });

  app.get("/api/block-management/evidence-packs", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await bm.listEvidencePacks(user.organizationId!, filter.blockId);
      if (filter.blockId) return res.json(rows);
      res.json(await filterRowsForUser(user, rows, (r: any) => r.blockId));
    } catch (e) {
      handle(res, e, "Failed to list evidence packs");
    }
  });

  app.post("/api/block-management/evidence-packs/export", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.exportEvidencePack(user.organizationId!, user.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to export evidence pack");
    }
  });

  // ---- Maintenance jobs board (Screen 07) ----
  app.get("/api/block-management/maintenance", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) {
        return res.json({
          items: [],
          counts: { open: 0, urgent: 0, ppmDue: 0, awaitingQuote: 0 },
          view: req.query.view || "list",
        });
      }
      const payload = await bm.listBmMaintenanceJobs(user.organizationId!, {
        blockId: filter.blockId,
        locationId: req.query.locationId as string | undefined,
        assetId: req.query.assetId as string | undefined,
        priority: req.query.priority as string | undefined,
        assignee: req.query.assignee as string | undefined,
        status: req.query.status as string | undefined,
        source: req.query.source as string | undefined,
        sla: req.query.sla as "overdue" | "due_soon" | "ok" | "none" | undefined,
        view: req.query.view as "list" | "calendar" | undefined,
        from: req.query.from as string | undefined,
        to: req.query.to as string | undefined,
      });
      if (filter.blockId) return res.json(payload);
      const items = await filterRowsForUser(user, payload.items || [], (r: any) => r.blockId);
      res.json({
        ...payload,
        items,
        counts: {
          open: items.filter((r: any) => r.status === "open").length,
          urgent: items.filter((r: any) => r.priority === "urgent" || r.priority === "high").length,
          ppmDue: items.filter(
            (r: any) => r.source === "routine" && (r.status === "open" || r.status === "in_progress"),
          ).length,
          awaitingQuote: items.filter(
            (r: any) => (r.workOrderStatus || "").includes("quote") || r.status === "open",
          ).length,
        },
      });
    } catch (e) {
      handle(res, e, "Failed to list BM maintenance jobs");
    }
  });

  app.get("/api/block-management/contractors/:contactId/performance", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.getContractorPerformance(user.organizationId!, req.params.contactId));
    } catch (e) {
      handle(res, e, "Failed to load contractor performance");
    }
  });

  app.get("/api/block-management/contractors/:contactId/qualification", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const required = String(req.query.required || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      res.json(
        await bm.evaluateContractorQualification(user.organizationId!, req.params.contactId, required),
      );
    } catch (e) {
      handle(res, e, "Failed to evaluate contractor qualification");
    }
  });

  // ---- PPM ----
  app.get("/api/block-management/ppm", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await bm.requireBmSubFlag(user.organizationId!, "bmPpmEnabled");
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await db
        .select()
        .from(bm.ppmPlans)
        .where(
          andAll(
            eq(bm.ppmPlans.organizationId, user.organizationId!),
            bm.scopedBlockSql(bm.ppmPlans.blockId, filter),
          ),
        );
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list PPM plans");
    }
  });

  app.post("/api/block-management/ppm/preview", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await bm.requireBmSubFlag(user.organizationId!, "bmPpmEnabled");
      const startAt = req.body?.startAt ? new Date(req.body.startAt) : null;
      const recurrence = String(req.body?.recurrence || "monthly");
      const count = Math.min(Number(req.body?.count) || 6, 24);
      if (!startAt || Number.isNaN(startAt.getTime())) {
        return res.status(400).json({ error: "startAt is required" });
      }
      res.json({ occurrences: bm.previewPpmOccurrences(startAt, recurrence, count) });
    } catch (e) {
      handle(res, e, "Failed to preview PPM occurrences");
    }
  });

  app.get("/api/block-management/ppm/:id/occurrences", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.listPpmOccurrences(user.organizationId!, req.params.id));
    } catch (e) {
      handle(res, e, "Failed to list PPM occurrences");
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

  app.patch("/api/block-management/ppm/:id", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.updatePpmPlan(user.organizationId!, req.params.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to update PPM plan");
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
  app.get("/api/block-management/s20-policy", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await bm.requireBmSubFlag(user.organizationId!, "bmS20Enabled");
      res.json(await bm.getS20Policy(user.organizationId!));
    } catch (e) {
      handle(res, e, "Failed to load S20 policy");
    }
  });

  app.put("/api/block-management/s20-policy", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await bm.requireBmSubFlag(user.organizationId!, "bmS20Enabled");
      res.json(await bm.updateS20Policy(user.organizationId!, req.body || {}));
    } catch (e) {
      handle(res, e, "Failed to update S20 policy");
    }
  });

  app.get("/api/block-management/projects", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await bm.requireBmSubFlag(user.organizationId!, "bmS20Enabled");
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await db
        .select()
        .from(bm.bmProjects)
        .where(
          andAll(
            eq(bm.bmProjects.organizationId, user.organizationId!),
            bm.scopedBlockSql(bm.bmProjects.blockId, filter),
          ),
        )
        .orderBy(desc(bm.bmProjects.createdAt));
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list projects");
    }
  });

  app.get("/api/block-management/projects/:id", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const detail = await bm.getProjectDetail(user.organizationId!, req.params.id);
      if (detail?.project?.blockId) await assertBlockAccess(user, detail.project.blockId);
      res.json(detail);
    } catch (e) {
      handle(res, e, "Failed to load project");
    }
  });

  app.patch("/api/block-management/projects/:id", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.updateProjectScope(user.organizationId!, req.params.id, req.body || {}));
    } catch (e) {
      handle(res, e, "Failed to update project");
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

  app.patch("/api/block-management/projects/:id/consultation", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.updateConsultation(user.organizationId!, req.params.id, user.id, req.body || {}));
    } catch (e) {
      handle(res, e, "Failed to update consultation");
    }
  });

  app.post("/api/block-management/projects/:id/consultation/deliver", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.deliverConsultationNotice(user.organizationId!, req.params.id, user.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to deliver consultation notice");
    }
  });

  app.post("/api/block-management/projects/:id/milestones", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.addProjectMilestone(user.organizationId!, req.params.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to add milestone");
    }
  });

  app.post("/api/block-management/projects/:id/variations", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createProjectVariation(user.organizationId!, req.params.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to create variation");
    }
  });

  app.post("/api/block-management/variations/:id/approve", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const kind = (req.body?.kind || "final") as "legal" | "finance" | "final";
      res.json(await bm.approveProjectVariation(user.organizationId!, req.params.id, user.id, kind));
    } catch (e) {
      handle(res, e, "Failed to approve variation");
    }
  });

  app.post("/api/block-management/projects/:id/complete", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.completeProject(user.organizationId!, req.params.id, user.id, req.body || {}));
    } catch (e) {
      handle(res, e, "Failed to complete project");
    }
  });

  app.post("/api/block-management/projects/:id/legal-approve", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      await bm.requireBmSubFlag(user.organizationId!, "bmS20Enabled");
      const [row] = await db
        .update(bm.bmProjects)
        .set({
          legalApprovedAt: new Date(),
          legalApprovalUserId: user.id,
          stage: "approval",
          updatedAt: new Date(),
        })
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
        .set({
          financeApprovedAt: new Date(),
          financeApprovalUserId: user.id,
          stage: "approval",
          updatedAt: new Date(),
        })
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
      res.json(await bm.awardProject(user.organizationId!, req.params.id, user.id, req.body));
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
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await db
        .select()
        .from(bm.legalCases)
        .where(
          andAll(
            eq(bm.legalCases.organizationId, user.organizationId!),
            bm.scopedBlockSql(bm.legalCases.blockId, filter),
          ),
        )
        .orderBy(desc(bm.legalCases.createdAt));
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list legal cases");
    }
  });

  app.get("/api/block-management/legal-cases/:id", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const detail = await bm.getLegalCaseDetail(user.organizationId!, req.params.id);
      if ((detail as any)?.blockId) await assertBlockAccess(user, (detail as any).blockId);
      else if ((detail as any)?.case?.blockId) await assertBlockAccess(user, (detail as any).case.blockId);
      res.json(detail);
    } catch (e) {
      handle(res, e, "Failed to load legal case");
    }
  });

  app.patch("/api/block-management/legal-cases/:id", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.updateLegalCase(user.organizationId!, req.params.id, user.id, req.body || {}));
    } catch (e) {
      handle(res, e, "Failed to update legal case");
    }
  });

  app.post("/api/block-management/legal-cases/:id/communicate", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.communicateLegalCaseDecision(user.organizationId!, req.params.id, user.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to communicate legal decision");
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
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await db
        .select()
        .from(bm.leaseRegisters)
        .where(
          andAll(
            eq(bm.leaseRegisters.organizationId, user.organizationId!),
            bm.scopedBlockSql(bm.leaseRegisters.blockId, filter),
          ),
        );
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list leases");
    }
  });

  app.get("/api/block-management/leases/:id", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.getLeaseDetail(user.organizationId!, req.params.id));
    } catch (e) {
      handle(res, e, "Failed to load lease");
    }
  });

  app.patch("/api/block-management/leases/:id", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.updateLeaseRegister(user.organizationId!, req.params.id, req.body || {}));
    } catch (e) {
      handle(res, e, "Failed to update lease");
    }
  });

  app.post("/api/block-management/leases", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createLeaseRegister(user.organizationId!, req.body));
    } catch (e) {
      handle(res, e, "Failed to create lease register");
    }
  });

  app.post("/api/block-management/sales-packs/export", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.exportSalesPack(user.organizationId!, user.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to export sales pack");
    }
  });

  app.get("/api/block-management/sales-packs", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await db
        .select()
        .from(bm.bmSalesPacks)
        .where(
          andAll(
            eq(bm.bmSalesPacks.organizationId, user.organizationId!),
            bm.scopedBlockSql(bm.bmSalesPacks.blockId, filter),
          ),
        )
        .orderBy(desc(bm.bmSalesPacks.createdAt));
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list sales packs");
    }
  });

  app.get("/api/block-management/company-secretarial", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await db
        .select()
        .from(bm.bmCompanySecretarialItems)
        .where(
          andAll(
            eq(bm.bmCompanySecretarialItems.organizationId, user.organizationId!),
            bm.scopedBlockSql(bm.bmCompanySecretarialItems.blockId, filter),
          ),
        )
        .orderBy(desc(bm.bmCompanySecretarialItems.createdAt));
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list company secretarial items");
    }
  });

  app.post("/api/block-management/company-secretarial", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createCompanySecretarialItem(user.organizationId!, req.body));
    } catch (e) {
      handle(res, e, "Failed to create company secretarial item");
    }
  });

  app.get("/api/block-management/ownership-kyc", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await db
        .select()
        .from(bm.bmOwnershipKycReviews)
        .where(
          andAll(
            eq(bm.bmOwnershipKycReviews.organizationId, user.organizationId!),
            bm.scopedBlockSql(bm.bmOwnershipKycReviews.blockId, filter),
          ),
        )
        .orderBy(desc(bm.bmOwnershipKycReviews.createdAt));
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list KYC reviews");
    }
  });

  app.post("/api/block-management/ownership-kyc", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createOwnershipKycReview(user.organizationId!, req.body));
    } catch (e) {
      handle(res, e, "Failed to create KYC review");
    }
  });

  app.get("/api/block-management/insurance/policies", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await db
        .select()
        .from(bm.insurancePolicies)
        .where(
          andAll(
            eq(bm.insurancePolicies.organizationId, user.organizationId!),
            bm.scopedBlockSql(bm.insurancePolicies.blockId, filter),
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

  app.post("/api/block-management/insurance/policies/:id/remind-renewal", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.remindPolicyRenewal(user.organizationId!, req.params.id, user.id));
    } catch (e) {
      handle(res, e, "Failed to send renewal reminder");
    }
  });

  app.get("/api/block-management/insurance/incidents", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await db
        .select()
        .from(bm.insuranceIncidents)
        .where(
          andAll(
            eq(bm.insuranceIncidents.organizationId, user.organizationId!),
            bm.scopedBlockSql(bm.insuranceIncidents.blockId, filter),
          ),
        )
        .orderBy(desc(bm.insuranceIncidents.createdAt));
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list incidents");
    }
  });

  app.post("/api/block-management/insurance/incidents", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createInsuranceIncident(user.organizationId!, user.id, req.body || {}));
    } catch (e) {
      handle(res, e, "Failed to log incident");
    }
  });

  app.post("/api/block-management/insurance/incidents/:id/emergency-job", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.createEmergencyJobFromIncident(user.organizationId!, user.id, req.params.id));
    } catch (e) {
      handle(res, e, "Failed to create emergency job");
    }
  });

  app.get("/api/block-management/insurance/claims", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await db
        .select()
        .from(bm.insuranceClaims)
        .where(
          andAll(
            eq(bm.insuranceClaims.organizationId, user.organizationId!),
            bm.scopedBlockSql(bm.insuranceClaims.blockId, filter),
          ),
        )
        .orderBy(desc(bm.insuranceClaims.createdAt));
      res.json(rows);
    } catch (e) {
      handle(res, e, "Failed to list claims");
    }
  });

  app.post("/api/block-management/insurance/claims", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createInsuranceClaim(user.organizationId!, req.body || {}));
    } catch (e) {
      handle(res, e, "Failed to open claim");
    }
  });

  app.patch("/api/block-management/insurance/claims/:id", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.updateClaimSettlement(user.organizationId!, req.params.id, req.body || {}));
    } catch (e) {
      handle(res, e, "Failed to update claim");
    }
  });

  app.post("/api/block-management/insurance/claims/:id/notify-broker", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.notifyBrokerForClaim(user.organizationId!, req.params.id, user.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to notify broker");
    }
  });

  app.get("/api/block-management/risk/records/:kind/:id", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const kind = req.params.kind as "policy" | "incident" | "claim" | "risk";
      res.json(await bm.getInsuranceRecord(user.organizationId!, kind, req.params.id));
    } catch (e) {
      handle(res, e, "Failed to load risk record");
    }
  });

  app.post("/api/block-management/restricted-attachments", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.registerRestrictedAttachment(user.organizationId!, user.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to register restricted attachment");
    }
  });

  app.get("/api/block-management/restricted-attachments/:id/download", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const meta = await bm.getRestrictedAttachmentForDownload(user.organizationId!, req.params.id, user);
      const { ObjectStorageService } = await import("../objectStorage");
      const objectStorageService = new ObjectStorageService();
      const objectFile = await objectStorageService.getObjectEntityFile(meta.fileUrl);
      const canAccess = await objectStorageService.canAccessObjectEntity({
        userId: user.id,
        objectFile,
      });
      if (!canAccess) {
        return res.status(403).json({ error: "Access denied", code: "RESTRICTED_ATTACHMENT" });
      }
      objectStorageService.downloadObject(objectFile, res);
    } catch (e) {
      handle(res, e, "Failed to download restricted attachment");
    }
  });

  app.get("/api/block-management/risk", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await db
        .select()
        .from(bm.riskRegisterItems)
        .where(
          andAll(
            eq(bm.riskRegisterItems.organizationId, user.organizationId!),
            bm.scopedBlockSql(bm.riskRegisterItems.blockId, filter),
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

  // ---- Client packs / reports (Screen 13) ----
  app.get("/api/block-management/packs", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await bm.listClientPacks(user.organizationId!, {
          blockId: filter.blockId,
          status: req.query.status as string | undefined,
          audience: req.query.audience as string | undefined,
          clientLabel: req.query.clientLabel as string | undefined,
        });
      if (filter.blockId) return res.json(rows);
      res.json(await filterRowsForUser(user, rows, (r) => r.blockId));
    } catch (e) {
      handle(res, e, "Failed to list packs");
    }
  });

  // Alias: packs = reports
  app.get("/api/block-management/reports", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await bm.listClientPacks(user.organizationId!, {
          blockId: filter.blockId,
          status: req.query.status as string | undefined,
          audience: req.query.audience as string | undefined,
          clientLabel: req.query.clientLabel as string | undefined,
        });
      if (filter.blockId) return res.json(rows);
      res.json(await filterRowsForUser(user, rows, (r) => r.blockId));
    } catch (e) {
      handle(res, e, "Failed to list reports");
    }
  });

  app.get("/api/block-management/packs/:id", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const pack = await bm.getClientPack(user.organizationId!, req.params.id);
      const packBlockId = pack?.pack?.blockId ?? (pack as { blockId?: string } | null)?.blockId;
      if (packBlockId) await assertBlockAccess(user, packBlockId);
      res.json(pack);
    } catch (e) {
      handle(res, e, "Failed to get pack");
    }
  });

  app.get("/api/block-management/reports/:id", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const pack = await bm.getClientPack(user.organizationId!, req.params.id);
      const reportBlockId = pack?.pack?.blockId ?? (pack as { blockId?: string } | null)?.blockId;
      if (reportBlockId) await assertBlockAccess(user, reportBlockId);
      res.json(pack);
    } catch (e) {
      handle(res, e, "Failed to get report");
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

  app.post("/api/block-management/packs/schedule-draft", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      // Scheduled generation creates draft only — never auto-publishes
      res.status(201).json(
        await bm.createClientPackDraft(user.organizationId!, user.id, {
          ...req.body,
          scheduledDraft: true,
        }),
      );
    } catch (e) {
      handle(res, e, "Failed to schedule draft pack");
    }
  });

  app.patch("/api/block-management/packs/:id", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.updateClientPackDraft(user.organizationId!, req.params.id, user.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to update pack");
    }
  });

  app.post("/api/block-management/packs/:id/submit-review", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.submitClientPackForReview(user.organizationId!, req.params.id, user.id));
    } catch (e) {
      handle(res, e, "Failed to submit pack for review");
    }
  });

  app.post("/api/block-management/packs/:id/reject", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(
        await bm.rejectClientPack(
          user.organizationId!,
          req.params.id,
          user.id,
          String(req.body.reason || ""),
        ),
      );
    } catch (e) {
      handle(res, e, "Failed to reject pack");
    }
  });

  app.post("/api/block-management/packs/:id/approve", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.approveClientPack(user.organizationId!, req.params.id, user.id));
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

  app.post("/api/block-management/packs/:id/correct", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(
        await bm.correctClientPack(user.organizationId!, req.params.id, user.id, req.body),
      );
    } catch (e) {
      handle(res, e, "Failed to create correction pack");
    }
  });

  app.get("/api/block-management/packs/:id/pdf", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const { pack } = await bm.getClientPack(user.organizationId!, req.params.id);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="pack-${pack.id}-v${pack.versionNumber}.html"`,
      );
      res.send(bm.buildClientPackPdfHtml(pack));
    } catch (e) {
      handle(res, e, "Failed to download pack PDF");
    }
  });

  app.get("/api/block-management/packs/:id/evidence-index", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const { pack } = await bm.getClientPack(user.organizationId!, req.params.id);
      res.json({
        packId: pack.id,
        title: pack.title,
        versionNumber: pack.versionNumber,
        status: pack.status,
        evidenceIndex: pack.evidenceIndexJson || [],
        redactions: pack.redactionsJson || [],
        deliveryLog: pack.deliveryLogJson || [],
      });
    } catch (e) {
      handle(res, e, "Failed to download evidence index");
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

  // ---- SC finance Stage 3 (oversight only — never writes rent ledgers / Stage 4) ----
  app.get("/api/block-management/finance/summary", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) {
        return res.json({ masked: true, blockId: null, kpis: {}, categories: [] });
      }
      if (!filter.blockId && filter.blockIds) {
        return res.status(400).json({
          error: "blockId required for assigned-manager finance summary",
          code: "BM_BLOCK_SCOPE",
        });
      }
      res.json(
        await bm.getScFinanceSummary(
          user.organizationId!,
          {
            blockId: filter.blockId,
            periodLabel: req.query.periodLabel as string | undefined,
          },
          user.role,
        ),
      );
    } catch (e) {
      handle(res, e, "Failed to get finance summary");
    }
  });

  app.get("/api/block-management/finance/variance", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json({ status: "Unavailable", rows: [] });
      if (!filter.blockId && filter.blockIds) {
        return res.status(400).json({
          error: "blockId required for assigned-manager finance variance",
          code: "BM_BLOCK_SCOPE",
        });
      }
      res.json(
        await bm.getScVariance(
          user.organizationId!,
          filter.blockId,
          user.role,
        ),
      );
    } catch (e) {
      handle(res, e, "Failed to get variance");
    }
  });

  app.post("/api/block-management/finance/import-budgets", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
      res.status(201).json(
        await bm.importScBudgetLines(user.organizationId!, lines, {
          expectedTotal: req.body?.expectedTotal,
          periodLabel: req.body?.periodLabel,
        }),
      );
    } catch (e) {
      handle(res, e, "Failed to import budgets");
    }
  });

  app.post("/api/block-management/finance/import-balances", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
      res.status(201).json(
        await bm.importScBalances(user.organizationId!, lines, {
          expectedTotal: req.body?.expectedTotal,
          periodLabel: req.body?.periodLabel,
        }),
      );
    } catch (e) {
      handle(res, e, "Failed to import balances");
    }
  });

  app.get("/api/block-management/finance/batches", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await bm.listScBatches(
          user.organizationId!,
          { blockId: filter.blockId },
          user.role,
        );
      if (filter.blockId) return res.json(rows);
      res.json(await filterRowsForUser(user, rows, (r: any) => r.blockId));
    } catch (e) {
      handle(res, e, "Failed to list batches");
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

  app.post("/api/block-management/finance/batches/:id/lock", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.lockScBatchPeriod(user.organizationId!, req.params.id));
    } catch (e) {
      handle(res, e, "Failed to lock period");
    }
  });

  app.post(
    "/api/block-management/finance/batches/:id/authorise-correction",
    ...writeGate,
    async (req: any, res) => {
      try {
        const user = await orgUser(req, res);
        if (!user) return;
        res.json(
          await bm.authoriseScBatchCorrection(user.organizationId!, req.params.id, user.id, req.body),
        );
      } catch (e) {
        handle(res, e, "Failed to authorise correction");
      }
    },
  );

  app.get("/api/block-management/finance/budgets", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await bm.listScBudgets(
          user.organizationId!,
          {
            blockId: filter.blockId,
            periodLabel: req.query.periodLabel as string | undefined,
          },
          user.role,
        );
      if (filter.blockId) return res.json(rows);
      res.json(await filterRowsForUser(user, rows, (r: any) => r.blockId));
    } catch (e) {
      handle(res, e, "Failed to list budgets");
    }
  });

  app.get("/api/block-management/finance/balances", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await bm.listScBalances(
          user.organizationId!,
          {
            blockId: filter.blockId,
            reconciledOnly: req.query.reconciledOnly === "1" || req.query.reconciledOnly === "true",
          },
          user.role,
        );
      if (filter.blockId) return res.json(rows);
      res.json(await filterRowsForUser(user, rows, (r: any) => r.blockId));
    } catch (e) {
      handle(res, e, "Failed to list balances");
    }
  });

  app.patch("/api/block-management/finance/balances/:id/hub-case", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const hubCaseId = String(req.body?.hubCaseId || "").trim();
      if (!hubCaseId) return res.status(400).json({ error: "hubCaseId required" });
      res.json(await bm.linkScBalanceHubCase(user.organizationId!, req.params.id, hubCaseId));
    } catch (e) {
      handle(res, e, "Failed to link Hub case");
    }
  });

  app.get("/api/block-management/finance/commitments", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await bm.listScCommitments(
          user.organizationId!,
          filter.blockId,
          user.role,
        );
      if (filter.blockId) return res.json(rows);
      res.json(await filterRowsForUser(user, rows, (r: any) => r.blockId));
    } catch (e) {
      handle(res, e, "Failed to list commitments");
    }
  });

  app.post("/api/block-management/finance/commitments", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createScCommitment(user.organizationId!, req.body));
    } catch (e) {
      handle(res, e, "Failed to create commitment");
    }
  });

  app.get("/api/block-management/finance/apportionment", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await bm.listScApportionmentPreviews(
          user.organizationId!,
          filter.blockId,
          user.role,
        );
      if (filter.blockId) return res.json(rows);
      res.json(await filterRowsForUser(user, rows, (r: any) => r.blockId));
    } catch (e) {
      handle(res, e, "Failed to list apportionment");
    }
  });

  app.post("/api/block-management/finance/apportionment", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createScApportionmentPreview(user.organizationId!, req.body));
    } catch (e) {
      handle(res, e, "Failed to create apportionment preview");
    }
  });

  app.post(
    "/api/block-management/finance/apportionment/:id/validate",
    ...writeGate,
    async (req: any, res) => {
      try {
        const user = await orgUser(req, res);
        if (!user) return;
        res.json(
          await bm.validateScApportionmentPreview(
            user.organizationId!,
            req.params.id,
            user.id,
            req.body?.validatedPercent,
          ),
        );
      } catch (e) {
        handle(res, e, "Failed to validate apportionment");
      }
    },
  );

  app.get("/api/block-management/finance/demand-previews", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await bm.listScDemandPreviews(
          user.organizationId!,
          filter.blockId,
          user.role,
        );
      if (filter.blockId) return res.json(rows);
      res.json(await filterRowsForUser(user, rows, (r: any) => r.blockId));
    } catch (e) {
      handle(res, e, "Failed to list demand previews");
    }
  });

  app.post("/api/block-management/finance/demand-previews", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res
        .status(201)
        .json(await bm.createScDemandPreview(user.organizationId!, user.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to create demand preview");
    }
  });

  app.get("/api/block-management/finance/reserves", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await bm.listScReserves(
          user.organizationId!,
          filter.blockId,
          user.role,
        );
      if (filter.blockId) return res.json(rows);
      res.json(await filterRowsForUser(user, rows, (r: any) => r.blockId));
    } catch (e) {
      handle(res, e, "Failed to list reserves");
    }
  });

  app.post("/api/block-management/finance/reserves", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createScReserve(user.organizationId!, req.body));
    } catch (e) {
      handle(res, e, "Failed to create reserve");
    }
  });

  app.get("/api/block-management/finance/reserve-drawdowns", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await bm.listScReserveDrawdowns(
        user.organizationId!,
        {
          blockId: filter.blockId,
          reserveId: req.query.reserveId as string | undefined,
        },
        user.role,
      );
      if (filter.blockId) return res.json(rows);
      res.json(await filterRowsForUser(user, rows, (r: any) => r.blockId));
    } catch (e) {
      handle(res, e, "Failed to list drawdowns");
    }
  });

  app.post("/api/block-management/finance/reserve-drawdowns", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res
        .status(201)
        .json(await bm.createScReserveDrawdown(user.organizationId!, user.id, req.body));
    } catch (e) {
      handle(res, e, "Failed to create drawdown approval");
    }
  });

  app.post(
    "/api/block-management/finance/reserve-drawdowns/:id/decide",
    ...writeGate,
    async (req: any, res) => {
      try {
        const user = await orgUser(req, res);
        if (!user) return;
        const decision = req.body?.decision === "rejected" ? "rejected" : "approved";
        res.json(
          await bm.decideScReserveDrawdown(
            user.organizationId!,
            req.params.id,
            user.id,
            decision,
            req.body?.decisionNotes,
          ),
        );
      } catch (e) {
        handle(res, e, "Failed to decide drawdown");
      }
    },
  );

  app.get("/api/block-management/finance/year-end", ...gate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      const filter = await scopedBlockFilter(user, req.query.blockId as string | undefined);
      if (filter.empty) return res.json([]);
      const rows = await bm.listScYearEndStatements(
        user.organizationId!,
        filter.blockId,
        user.role,
      );
      if (filter.blockId) return res.json(rows);
      res.json(await filterRowsForUser(user, rows, (r: any) => r.blockId));
    } catch (e) {
      handle(res, e, "Failed to list year-end statements");
    }
  });

  app.post("/api/block-management/finance/year-end", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.status(201).json(await bm.createScYearEndStatement(user.organizationId!, req.body));
    } catch (e) {
      handle(res, e, "Failed to create year-end statement");
    }
  });

  app.post("/api/block-management/finance/year-end/:id/approve", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.approveScYearEndStatement(user.organizationId!, req.params.id, user.id));
    } catch (e) {
      handle(res, e, "Failed to approve year-end statement");
    }
  });

  app.post("/api/block-management/finance/year-end/:id/publish", ...writeGate, async (req: any, res) => {
    try {
      const user = await orgUser(req, res);
      if (!user) return;
      res.json(await bm.publishScYearEndStatement(user.organizationId!, req.params.id, user.id));
    } catch (e) {
      handle(res, e, "Failed to publish year-end statement");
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
      for (const key of ["bmPpmEnabled", "bmS20Enabled", "bmFinanceImportEnabled", "bmPortalsEnabled", "bmInventoryEnabled"] as const) {
        if (typeof req.body?.[key] === "boolean") patch[key] = req.body[key];
      }
      const updated = await storage.updateOrganization(user.organizationId!, patch as any);
      res.json(updated);
    } catch (e) {
      handle(res, e, "Failed to update sub-flags");
    }
  });
}
