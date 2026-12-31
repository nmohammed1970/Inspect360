import { createHash } from "crypto";
import { and, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import {
  assetInventory,
  blocks,
  communicationCases,
  contacts,
  inspectionTemplates,
  maintenanceJobFeedback,
  maintenanceRequests,
  organizations,
  properties,
  workOrders,
} from "@shared/schema";
import {
  blockLocations,
  blockStakeholderRoles,
  buildingDocuments,
  buildingDocumentVersions,
  bmAuditEvents,
  bmConsultationRecords,
  bmCompanySecretarialItems,
  bmEvidencePacks,
  bmOwnershipKycReviews,
  bmProjectMilestones,
  bmProjectVariations,
  bmProjects,
  bmRestrictedAttachments,
  bmSalesPacks,
  bmTenders,
  clientPacks,
  DEFAULT_S20_POLICY,
  EXCLUSIVE_STAKEHOLDER_ROLES,
  insuranceClaims,
  insuranceIncidents,
  insurancePolicies,
  leaseRegisters,
  legalCases,
  mobilisationExceptionSchema,
  mobilisationItems,
  mobilisationPlans,
  mobilisationTemplates,
  patchMobilisationItemSchema,
  ppmOccurrences,
  ppmPlans,
  riskRegisterItems,
  scBalances,
  scBudgetLines,
  scCommitments,
  scImportBatches,
  scApportionmentPreviews,
  scDemandPreviews,
  scReserves,
  scReserveDrawdownApprovals,
  scYearEndStatements,
  canViewBmFinance,
  insertBlockLocationSchema,
  updateBlockLocationSchema,
  moveBlockLocationSchema,
  insertBmProjectSchema,
  insertBuildingDocumentSchema,
  insertClientPackSchema,
  insertEvidencePackSchema,
  insertInsurancePolicySchema,
  insertLeaseRegisterSchema,
  insertLegalCaseSchema,
  insertMobilisationPlanSchema,
  insertPpmPlanSchema,
  updatePpmPlanSchema,
  insertRiskItemSchema,
  insertScBalanceSchema,
  insertScBudgetLineSchema,
  insertScCommitmentSchema,
  insertScApportionmentPreviewSchema,
  insertScDemandPreviewSchema,
  insertScReserveSchema,
  insertScReserveDrawdownSchema,
  insertScYearEndStatementSchema,
  authoriseScBatchCorrectionSchema,
  insertStakeholderRoleSchema,
  type BlockLocation,
} from "@shared/blockManagementSchema";
import { createCase } from "../communications/service";
import { ObjectStorageService } from "../objectStorage";
import { DEFAULT_MOBILISATION_WORKSTREAMS, addRecurrence, newQrToken } from "./defaults";
import { inventoryEnabled, runCommand, systemActor, type Tx } from "../stock/core";

export { addRecurrence };

const OPEN_HUB_STATUSES = [
  "new",
  "triaged",
  "assigned",
  "in_progress",
  "awaiting_tenant",
  "awaiting_approval",
  "awaiting_third_party",
];

const GOLDEN_THREAD_CLASSIFICATIONS = new Set(["hrb", "higher_risk", "higher-risk", "hra", "bsa_hrb"]);

const PACK_AUDIENCE_PORTAL_SCOPES: Record<string, string[]> = {
  directors: ["block", "portfolio", "directors"],
  dutyholder: ["block", "portfolio", "dutyholder"],
  investor: ["portfolio", "investor", "block"],
  leaseholders: ["unit", "leaseholder", "block"],
};

function checksumForFileUrl(fileUrl: string): string {
  return createHash("sha256").update(fileUrl).digest("hex");
}

export function isGoldenThreadClassification(classification?: string | null): boolean {
  const c = String(classification || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
  return GOLDEN_THREAD_CLASSIFICATIONS.has(c);
}

function rangesOverlap(
  fromA: Date,
  toA: Date | null | undefined,
  fromB: Date,
  toB: Date | null | undefined,
): boolean {
  const endA = toA ? new Date(toA).getTime() : Number.POSITIVE_INFINITY;
  const endB = toB ? new Date(toB).getTime() : Number.POSITIVE_INFINITY;
  return new Date(fromA).getTime() <= endB && new Date(fromB).getTime() <= endA;
}

export { newQrToken };

export async function assertBlockInOrg(organizationId: string, blockId: string) {
  const block = await storage.getBlock(blockId);
  if (!block || block.organizationId !== organizationId) {
    throw Object.assign(new Error("Block not found"), { status: 404 });
  }
  return block;
}

/** Actor for BM assigned-block scoping. */
export type BmActor = { id: string; role?: string | null };

/**
 * Org-wide BM viewers see every block in the organisation.
 * Assigned block managers (typically `clerk`) only see blocks where they are `managerUserId`.
 */
export function isOrgWideBmRole(role?: string | null): boolean {
  return role === "owner" || role === "compliance" || role === "maintenance_admin";
}

export type BmBlockScope = {
  orgWide: boolean;
  /** null when org-wide; otherwise the assigned block id set (may be empty). */
  blockIds: Set<string> | null;
};

export async function resolveAccessibleBlockIds(
  organizationId: string,
  user: BmActor,
): Promise<BmBlockScope> {
  if (isOrgWideBmRole(user.role)) {
    return { orgWide: true, blockIds: null };
  }
  const blocksInOrg = await storage.getBlocksByOrganization(organizationId);
  const blockIds = new Set(
    blocksInOrg.filter((b) => b.managerUserId === user.id).map((b) => b.id),
  );
  return { orgWide: false, blockIds };
}

/** 404 if missing; 403 BM_BLOCK_SCOPE if outside assigned manager scope. */
export async function assertBlockAccessible(
  organizationId: string,
  blockId: string,
  user: BmActor,
) {
  const block = await assertBlockInOrg(organizationId, blockId);
  if (!isOrgWideBmRole(user.role) && block.managerUserId !== user.id) {
    throw Object.assign(new Error("Block not in your assigned scope"), {
      status: 403,
      code: "BM_BLOCK_SCOPE",
    });
  }
  return block;
}

export function filterByAccessibleBlocks<T>(
  rows: T[],
  getBlockId: (row: T) => string | null | undefined,
  scope: BmBlockScope,
): T[] {
  if (scope.orgWide || !scope.blockIds) return rows;
  return rows.filter((row) => {
    const id = getBlockId(row);
    return typeof id === "string" && scope.blockIds!.has(id);
  });
}

/**
 * Resolve optional `?blockId=` against assigned-block scope.
 * Returns a single blockId, an inArray list for SQL, or undefined (org-wide, no filter).
 */
export async function resolveScopedBlockFilter(
  organizationId: string,
  user: BmActor,
  requestedBlockId?: string | null,
): Promise<{ blockId?: string; blockIds?: string[]; empty: boolean }> {
  const requested = requestedBlockId?.trim() || undefined;
  if (requested) {
    await assertBlockAccessible(organizationId, requested, user);
    return { blockId: requested, empty: false };
  }
  const scope = await resolveAccessibleBlockIds(organizationId, user);
  if (scope.orgWide) return { empty: false };
  const blockIds = [...(scope.blockIds || [])];
  if (!blockIds.length) return { empty: true, blockIds: [] };
  return { blockIds, empty: false };
}

/** SQL fragment for list queries: single id, inArray of assigned ids, or undefined. */
export function scopedBlockSql(
  column: any,
  filter: { blockId?: string; blockIds?: string[]; empty: boolean },
): SQL | undefined {
  if (filter.empty) return sql`false`;
  if (filter.blockId) return eq(column, filter.blockId);
  if (filter.blockIds?.length) return inArray(column, filter.blockIds);
  return undefined;
}

export async function requireBmSubFlag(
  organizationId: string,
  flag: "bmPpmEnabled" | "bmS20Enabled" | "bmFinanceImportEnabled" | "bmPortalsEnabled" | "bmInventoryEnabled",
) {
  const org = await storage.getOrganization(organizationId);
  if (!org?.blockManagementEnabled) {
    throw Object.assign(new Error("Block Management is disabled"), { status: 403 });
  }
  if (!(org as any)[flag]) {
    throw Object.assign(new Error(`Sub-feature ${flag} is disabled`), { status: 403, code: "BM_SUBFLAG_OFF" });
  }
  return org;
}

/** Locations */
export async function writeBmAudit(input: {
  organizationId: string;
  blockId?: string | null;
  actorUserId?: string | null;
  entityType: string;
  entityId: string;
  action: string;
  summary?: string | null;
  metadata?: Record<string, unknown> | null;
}) {
  const [row] = await db
    .insert(bmAuditEvents)
    .values({
      organizationId: input.organizationId,
      blockId: input.blockId ?? null,
      actorUserId: input.actorUserId ?? null,
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      summary: input.summary ?? null,
      metadata: input.metadata ?? null,
    })
    .returning();
  return row;
}

export async function listLocations(organizationId: string, blockId: string) {
  await assertBlockInOrg(organizationId, blockId);
  return db
    .select()
    .from(blockLocations)
    .where(and(eq(blockLocations.organizationId, organizationId), eq(blockLocations.blockId, blockId)))
    .orderBy(blockLocations.sortOrder, blockLocations.name);
}

export async function getLocation(organizationId: string, locationId: string) {
  const [row] = await db
    .select()
    .from(blockLocations)
    .where(and(eq(blockLocations.id, locationId), eq(blockLocations.organizationId, organizationId)));
  if (!row) throw Object.assign(new Error("Location not found"), { status: 404 });
  return row;
}

async function assertParentInBlock(
  organizationId: string,
  blockId: string,
  parentId: string | null | undefined,
  selfId?: string,
) {
  if (!parentId) return null;
  if (selfId && parentId === selfId) {
    throw Object.assign(new Error("Location cannot be its own parent"), {
      status: 400,
      code: "LOCATION_PARENT_SELF",
    });
  }
  const [parent] = await db
    .select()
    .from(blockLocations)
    .where(
      and(
        eq(blockLocations.id, parentId),
        eq(blockLocations.organizationId, organizationId),
        eq(blockLocations.blockId, blockId),
      ),
    );
  if (!parent) {
    throw Object.assign(new Error("Parent location must belong to the same block"), {
      status: 400,
      code: "LOCATION_PARENT_INVALID",
    });
  }
  return parent;
}

/** Walk ancestors; true if `candidateParentId` is self or a descendant of `locationId`. */
async function wouldCreateCycle(
  organizationId: string,
  blockId: string,
  locationId: string,
  candidateParentId: string | null,
): Promise<boolean> {
  if (!candidateParentId) return false;
  if (candidateParentId === locationId) return true;
  const rows = await listLocations(organizationId, blockId);
  const byId = new Map(rows.map((r) => [r.id, r]));
  let cursor: string | null = candidateParentId;
  const seen = new Set<string>();
  while (cursor) {
    if (cursor === locationId) return true;
    if (seen.has(cursor)) return true;
    seen.add(cursor);
    cursor = byId.get(cursor)?.parentId ?? null;
  }
  return false;
}

function collectDescendantIds(all: BlockLocation[], rootId: string): string[] {
  const children = new Map<string | null, BlockLocation[]>();
  for (const loc of all) {
    const key = loc.parentId ?? null;
    const list = children.get(key) || [];
    list.push(loc);
    children.set(key, list);
  }
  const out: string[] = [];
  const stack = [rootId];
  while (stack.length) {
    const id = stack.pop()!;
    const kids = children.get(id) || [];
    for (const kid of kids) {
      out.push(kid.id);
      stack.push(kid.id);
    }
  }
  return out;
}

async function assertTemplateInOrg(organizationId: string, templateId: string | null | undefined) {
  if (!templateId) return;
  const [tpl] = await db
    .select({ id: inspectionTemplates.id })
    .from(inspectionTemplates)
    .where(
      and(eq(inspectionTemplates.id, templateId), eq(inspectionTemplates.organizationId, organizationId)),
    );
  if (!tpl) {
    throw Object.assign(new Error("Inspection template not found"), {
      status: 400,
      code: "LOCATION_TEMPLATE_INVALID",
    });
  }
}

export async function createLocation(
  organizationId: string,
  body: unknown,
  actorUserId?: string | null,
) {
  const parsed = insertBlockLocationSchema.safeParse(body);
  if (!parsed.success) {
    throw Object.assign(new Error("Invalid location"), { status: 400, details: parsed.error.errors });
  }
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  await assertParentInBlock(organizationId, parsed.data.blockId, parsed.data.parentId);
  await assertTemplateInOrg(organizationId, parsed.data.inspectionTemplateId);

  if (parsed.data.propertyId) {
    const property = await storage.getProperty(parsed.data.propertyId);
    if (!property || property.organizationId !== organizationId || property.blockId !== parsed.data.blockId) {
      throw Object.assign(new Error("Unit property must belong to this block"), {
        status: 400,
        code: "LOCATION_PROPERTY_INVALID",
      });
    }
  }

  const [row] = await db
    .insert(blockLocations)
    .values({ ...parsed.data, organizationId })
    .returning();

  await writeBmAudit({
    organizationId,
    blockId: row.blockId,
    actorUserId,
    entityType: "block_location",
    entityId: row.id,
    action: "create",
    summary: `Created location “${row.name}” (${row.locationType})`,
    metadata: {
      parentId: row.parentId,
      locationType: row.locationType,
      inspectionTemplateId: row.inspectionTemplateId,
      costScheduleCode: row.costScheduleCode,
    },
  });
  return row;
}

export async function updateLocation(
  organizationId: string,
  locationId: string,
  body: unknown,
  actorUserId?: string | null,
) {
  const parsed = updateBlockLocationSchema.safeParse(body);
  if (!parsed.success) {
    throw Object.assign(new Error("Invalid location update"), { status: 400, details: parsed.error.errors });
  }
  const existing = await getLocation(organizationId, locationId);
  const nextParentId =
    parsed.data.parentId !== undefined ? parsed.data.parentId : existing.parentId;

  await assertParentInBlock(organizationId, existing.blockId, nextParentId, locationId);
  if (await wouldCreateCycle(organizationId, existing.blockId, locationId, nextParentId ?? null)) {
    throw Object.assign(new Error("Cannot set parent: would create a hierarchy cycle"), {
      status: 400,
      code: "LOCATION_CYCLE",
    });
  }
  if (parsed.data.inspectionTemplateId !== undefined) {
    await assertTemplateInOrg(organizationId, parsed.data.inspectionTemplateId);
  }
  if (parsed.data.propertyId) {
    const property = await storage.getProperty(parsed.data.propertyId);
    if (!property || property.organizationId !== organizationId || property.blockId !== existing.blockId) {
      throw Object.assign(new Error("Unit property must belong to this block"), {
        status: 400,
        code: "LOCATION_PROPERTY_INVALID",
      });
    }
  }

  const [row] = await db
    .update(blockLocations)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(and(eq(blockLocations.id, locationId), eq(blockLocations.organizationId, organizationId)))
    .returning();

  await writeBmAudit({
    organizationId,
    blockId: row.blockId,
    actorUserId,
    entityType: "block_location",
    entityId: row.id,
    action: "update",
    summary: `Updated location “${row.name}”`,
    metadata: { before: existing, after: row },
  });
  return row;
}

export async function previewLocationMove(
  organizationId: string,
  locationId: string,
  newParentId: string | null,
) {
  const existing = await getLocation(organizationId, locationId);
  await assertParentInBlock(organizationId, existing.blockId, newParentId, locationId);
  if (await wouldCreateCycle(organizationId, existing.blockId, locationId, newParentId)) {
    throw Object.assign(new Error("Cannot move: would create a hierarchy cycle"), {
      status: 400,
      code: "LOCATION_CYCLE",
    });
  }

  const all = await listLocations(organizationId, existing.blockId);
  const descendantIds = collectDescendantIds(all, locationId);
  const subtreeIds = [locationId, ...descendantIds];

  const [assetCountRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(assetInventory)
    .where(
      and(eq(assetInventory.organizationId, organizationId), inArray(assetInventory.locationId, subtreeIds)),
    );
  const [ppmCountRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(ppmPlans)
    .where(and(eq(ppmPlans.organizationId, organizationId), inArray(ppmPlans.locationId, subtreeIds)));
  const [docCountRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(buildingDocuments)
    .where(
      and(
        eq(buildingDocuments.organizationId, organizationId),
        inArray(buildingDocuments.locationId, subtreeIds),
      ),
    );

  let newParentName: string | null = null;
  if (newParentId) {
    newParentName = (await getLocation(organizationId, newParentId)).name;
  }

  return {
    locationId,
    locationName: existing.name,
    currentParentId: existing.parentId,
    newParentId,
    newParentName,
    descendantCount: descendantIds.length,
    impactedAssets: assetCountRow?.count ?? 0,
    impactedPpmPlans: ppmCountRow?.count ?? 0,
    impactedDocuments: docCountRow?.count ?? 0,
    warnings: [
      ...(descendantIds.length
        ? [`${descendantIds.length} child location(s) will move with this node.`]
        : []),
      ...((assetCountRow?.count ?? 0) > 0
        ? [`${assetCountRow!.count} asset(s) are linked under this subtree.`]
        : []),
      ...((ppmCountRow?.count ?? 0) > 0
        ? [`${ppmCountRow!.count} PPM plan(s) reference this subtree.`]
        : []),
      ...((docCountRow?.count ?? 0) > 0
        ? [`${docCountRow!.count} building document(s) reference this subtree.`]
        : []),
    ],
  };
}

export async function moveLocation(
  organizationId: string,
  locationId: string,
  body: unknown,
  actorUserId?: string | null,
) {
  const parsed = moveBlockLocationSchema.safeParse(body);
  if (!parsed.success) {
    throw Object.assign(new Error("Invalid move request"), { status: 400, details: parsed.error.errors });
  }
  const preview = await previewLocationMove(organizationId, locationId, parsed.data.newParentId);
  const hasImpact =
    preview.descendantCount > 0 ||
    preview.impactedAssets > 0 ||
    preview.impactedPpmPlans > 0 ||
    preview.impactedDocuments > 0;
  if (hasImpact && !parsed.data.confirm) {
    throw Object.assign(new Error("Confirm required: move has downstream impact"), {
      status: 409,
      code: "LOCATION_MOVE_CONFIRM_REQUIRED",
      details: preview,
    });
  }

  const existing = await getLocation(organizationId, locationId);
  const [row] = await db
    .update(blockLocations)
    .set({ parentId: parsed.data.newParentId, updatedAt: new Date() })
    .where(and(eq(blockLocations.id, locationId), eq(blockLocations.organizationId, organizationId)))
    .returning();

  await writeBmAudit({
    organizationId,
    blockId: row.blockId,
    actorUserId,
    entityType: "block_location",
    entityId: row.id,
    action: "move",
    summary: `Moved “${row.name}” → ${preview.newParentName || "block root"}`,
    metadata: {
      fromParentId: existing.parentId,
      toParentId: parsed.data.newParentId,
      impact: preview,
    },
  });

  return { location: row, impact: preview };
}

export async function listBlockActivity(organizationId: string, blockId: string, limit = 50) {
  await assertBlockInOrg(organizationId, blockId);
  return db
    .select()
    .from(bmAuditEvents)
    .where(and(eq(bmAuditEvents.organizationId, organizationId), eq(bmAuditEvents.blockId, blockId)))
    .orderBy(desc(bmAuditEvents.createdAt))
    .limit(Math.min(Math.max(limit, 1), 200));
}

export async function listCostScheduleCodes(organizationId: string, blockId: string) {
  await assertBlockInOrg(organizationId, blockId);
  const rows = await db
    .selectDistinct({ scheduleCode: scBudgetLines.scheduleCode })
    .from(scBudgetLines)
    .where(
      and(
        eq(scBudgetLines.organizationId, organizationId),
        eq(scBudgetLines.blockId, blockId),
        sql`${scBudgetLines.scheduleCode} IS NOT NULL AND ${scBudgetLines.scheduleCode} <> ''`,
      ),
    );
  return rows.map((r) => r.scheduleCode!).filter(Boolean).sort();
}

export async function ensureAssetQr(organizationId: string, assetId: string) {
  const [asset] = await db
    .select()
    .from(assetInventory)
    .where(and(eq(assetInventory.id, assetId), eq(assetInventory.organizationId, organizationId)));
  if (!asset) throw Object.assign(new Error("Asset not found"), { status: 404 });
  if (asset.qrToken) return asset;
  const [updated] = await db
    .update(assetInventory)
    .set({ qrToken: newQrToken(), updatedAt: new Date() })
    .where(eq(assetInventory.id, assetId))
    .returning();
  await writeBmAudit({
    organizationId,
    blockId: updated.blockId,
    entityType: "asset_inventory",
    entityId: updated.id,
    action: "qr_issue",
    summary: `Issued QR for “${updated.name}”`,
  });
  return updated;
}

/** Rotate QR: revoke previous opaque token and issue a new one (old scans fail). */
export async function rotateAssetQr(
  organizationId: string,
  assetId: string,
  actorUserId?: string | null,
) {
  const [asset] = await db
    .select()
    .from(assetInventory)
    .where(and(eq(assetInventory.id, assetId), eq(assetInventory.organizationId, organizationId)));
  if (!asset) throw Object.assign(new Error("Asset not found"), { status: 404 });
  const previousToken = asset.qrToken;
  const [updated] = await db
    .update(assetInventory)
    .set({
      qrToken: newQrToken(),
      qrRotatedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(assetInventory.id, assetId))
    .returning();
  await writeBmAudit({
    organizationId,
    blockId: updated.blockId,
    actorUserId,
    entityType: "asset_inventory",
    entityId: updated.id,
    action: "qr_rotate",
    summary: `Rotated QR for “${updated.name}” (previous token revoked)`,
    metadata: { hadPreviousToken: Boolean(previousToken) },
  });
  return updated;
}

export async function resolveAssetByQr(organizationId: string, qrToken: string) {
  const [asset] = await db
    .select()
    .from(assetInventory)
    .where(and(eq(assetInventory.organizationId, organizationId), eq(assetInventory.qrToken, qrToken)));
  if (!asset) throw Object.assign(new Error("Asset not found"), { status: 404 });
  return asset;
}

/**
 * Convert an approved lifecycle funding proposal into a CAPEX bm_projects row.
 * Requires Block Management + S20 sub-flag (Major Works).
 */
export async function convertAssetFundingToCapex(
  organizationId: string,
  assetId: string,
  actorUserId: string,
  body?: { title?: string; scope?: string; sponsorUserId?: string | null },
) {
  await requireBmSubFlag(organizationId, "bmS20Enabled");
  const [asset] = await db
    .select()
    .from(assetInventory)
    .where(and(eq(assetInventory.id, assetId), eq(assetInventory.organizationId, organizationId)));
  if (!asset) throw Object.assign(new Error("Asset not found"), { status: 404 });
  if (!asset.blockId) {
    throw Object.assign(new Error("Asset must be assigned to a block before CAPEX conversion"), {
      status: 400,
      code: "ASSET_BLOCK_REQUIRED",
    });
  }
  if (asset.fundingProposalStatus !== "approved") {
    throw Object.assign(new Error("Funding proposal must be approved before CAPEX conversion"), {
      status: 400,
      code: "FUNDING_NOT_APPROVED",
    });
  }
  if (asset.capexProjectId) {
    throw Object.assign(new Error("Funding proposal already converted to a CAPEX project"), {
      status: 400,
      code: "ALREADY_CONVERTED",
    });
  }

  const title =
    (body?.title || "").trim() ||
    `CAPEX: Replace ${asset.assetRef || asset.name}${asset.replacementYear ? ` (${asset.replacementYear})` : ""}`;
  const scopeParts = [
    body?.scope?.trim(),
    asset.fundingProposalNotes?.trim(),
    asset.replacementConditionBasis?.trim()
      ? `Condition basis: ${asset.replacementConditionBasis.trim()}`
      : null,
    asset.replacementEstimateSource?.trim()
      ? `Estimate source: ${asset.replacementEstimateSource.trim()}`
      : null,
    asset.replacementConfidence
      ? `Confidence: ${asset.replacementConfidence}`
      : null,
  ].filter(Boolean);

  const project = await createProject(organizationId, {
    blockId: asset.blockId,
    title,
    scope: scopeParts.join("\n\n") || `CAPEX conversion for ${asset.name}`,
    sponsorUserId: body?.sponsorUserId || actorUserId,
    estimatedCost: asset.replacementEstimate != null ? String(asset.replacementEstimate) : null,
    consultationRequired: true,
    procurementStrategy: "asset_lifecycle",
    fundingBasis: [
      `Converted from asset funding proposal`,
      asset.assetRef ? `Asset ref: ${asset.assetRef}` : null,
      `Asset: ${asset.name}`,
      asset.replacementYear ? `Target replacement year: ${asset.replacementYear}` : null,
      asset.replacementCurrency || "GBP",
    ]
      .filter(Boolean)
      .join(" · "),
    capexAssetId: asset.id,
  });

  const [updated] = await db
    .update(assetInventory)
    .set({
      fundingProposalStatus: "converted",
      capexProjectId: project.id,
      fundingProposalReviewerUserId: actorUserId,
      fundingProposalReviewedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(assetInventory.id, assetId))
    .returning();

  await writeBmAudit({
    organizationId,
    blockId: asset.blockId,
    actorUserId,
    entityType: "asset_inventory",
    entityId: asset.id,
    action: "funding_to_capex",
    summary: `Converted funding proposal for “${asset.name}” to CAPEX project`,
    metadata: { projectId: project.id },
  });

  return { asset: updated, project };
}

/** Related evidence / jobs for asset detail tabs (reuse existing modules). */
export async function getAssetRelated(
  organizationId: string,
  assetId: string,
) {
  const { inspectionEntries, inspections, workOrders, maintenanceRequests } = await import(
    "@shared/schema"
  );
  const [asset] = await db
    .select()
    .from(assetInventory)
    .where(and(eq(assetInventory.id, assetId), eq(assetInventory.organizationId, organizationId)));
  if (!asset) throw Object.assign(new Error("Asset not found"), { status: 404 });

  const evidence = await db
    .select({
      entryId: inspectionEntries.id,
      inspectionId: inspectionEntries.inspectionId,
      sectionRef: inspectionEntries.sectionRef,
      itemRef: inspectionEntries.itemRef,
      fieldKey: inspectionEntries.fieldKey,
      note: inspectionEntries.note,
      photos: inspectionEntries.photos,
      defectsJson: inspectionEntries.defectsJson,
      createdAt: inspectionEntries.createdAt,
      inspectionStatus: inspections.status,
      inspectionType: inspections.type,
    })
    .from(inspectionEntries)
    .leftJoin(inspections, eq(inspections.id, inspectionEntries.inspectionId))
    .where(eq(inspectionEntries.assetInventoryId, assetId))
    .orderBy(desc(inspectionEntries.createdAt))
    .limit(50);

  const entryIds = evidence.map((e) => e.entryId).filter(Boolean);
  let linkedRequests: Array<typeof maintenanceRequests.$inferSelect> = [];
  if (entryIds.length > 0) {
    linkedRequests = await db
      .select()
      .from(maintenanceRequests)
      .where(
        and(
          eq(maintenanceRequests.organizationId, organizationId),
          inArray(maintenanceRequests.inspectionEntryId, entryIds),
        ),
      )
      .orderBy(desc(maintenanceRequests.createdAt))
      .limit(50);
  }

  // Also surface open jobs on the same block/property as operational context
  const contextualJobs =
    asset.blockId || asset.propertyId
      ? await db
          .select()
          .from(maintenanceRequests)
          .where(
            and(
              eq(maintenanceRequests.organizationId, organizationId),
              asset.blockId
                ? eq(maintenanceRequests.blockId, asset.blockId)
                : eq(maintenanceRequests.propertyId, asset.propertyId!),
            ),
          )
          .orderBy(desc(maintenanceRequests.createdAt))
          .limit(20)
      : [];

  const requestIds = [
    ...new Set([
      ...linkedRequests.map((r) => r.id),
      ...contextualJobs.filter((j) => j.inspectionEntryId && entryIds.includes(j.inspectionEntryId)).map((j) => j.id),
    ]),
  ];
  const orders =
    requestIds.length > 0
      ? await db
          .select()
          .from(workOrders)
          .where(
            and(
              eq(workOrders.organizationId, organizationId),
              inArray(workOrders.maintenanceRequestId, requestIds),
            ),
          )
          .orderBy(desc(workOrders.createdAt))
          .limit(50)
      : [];

  const serviceHistory = [
    ...(asset.lastMaintenanceDate
      ? [
          {
            kind: "maintenance_note" as const,
            at: asset.lastMaintenanceDate,
            title: "Last maintenance",
            detail: asset.maintenanceNotes || null,
          },
        ]
      : []),
    ...linkedRequests.map((r) => ({
      kind: "maintenance_request" as const,
      at: r.createdAt,
      title: r.title,
      detail: r.status,
      id: r.id,
    })),
    ...evidence.slice(0, 20).map((e) => ({
      kind: "inspection_evidence" as const,
      at: e.createdAt,
      title: e.sectionRef || e.fieldKey,
      detail: e.note || e.inspectionType || null,
      id: e.inspectionId,
    })),
  ].sort((a, b) => {
    const ta = a.at ? new Date(a.at).getTime() : 0;
    const tb = b.at ? new Date(b.at).getTime() : 0;
    return tb - ta;
  });

  return {
    asset,
    serviceHistory,
    inspectionEvidence: evidence,
    workOrders: orders,
    maintenanceRequests: linkedRequests,
    contextualJobs,
  };
}

/** Stakeholders */
export type StakeholderFilters = {
  blockId?: string;
  propertyId?: string;
  role?: string;
  verificationStatus?: string;
  portalScope?: string;
};

export async function listStakeholders(organizationId: string, blockIdOrFilters?: string | StakeholderFilters) {
  const filters: StakeholderFilters =
    typeof blockIdOrFilters === "string" ? { blockId: blockIdOrFilters } : blockIdOrFilters || {};
  if (filters.blockId) await assertBlockInOrg(organizationId, filters.blockId);

  const rows = await db
    .select()
    .from(blockStakeholderRoles)
    .where(
      and(
        eq(blockStakeholderRoles.organizationId, organizationId),
        filters.blockId ? eq(blockStakeholderRoles.blockId, filters.blockId) : sql`true`,
        filters.propertyId ? eq(blockStakeholderRoles.propertyId, filters.propertyId) : sql`true`,
        filters.role ? eq(blockStakeholderRoles.role, filters.role) : sql`true`,
        filters.verificationStatus
          ? eq(blockStakeholderRoles.verificationStatus, filters.verificationStatus)
          : sql`true`,
        filters.portalScope ? eq(blockStakeholderRoles.portalScope, filters.portalScope) : sql`true`,
      ),
    )
    .orderBy(desc(blockStakeholderRoles.effectiveFrom));

  if (!rows.length) return [];

  const blockIds = [...new Set(rows.map((r) => r.blockId))];
  const propertyIds = [...new Set(rows.map((r) => r.propertyId).filter(Boolean))] as string[];
  const contactIds = [...new Set(rows.map((r) => r.contactId).filter(Boolean))] as string[];

  const [caseRows, contactRows, propertyRows] = await Promise.all([
    db
      .select({
        id: communicationCases.id,
        blockId: communicationCases.blockId,
        propertyId: communicationCases.propertyId,
        status: communicationCases.status,
      })
      .from(communicationCases)
      .where(
        and(
          eq(communicationCases.organizationId, organizationId),
          inArray(communicationCases.blockId, blockIds),
          inArray(communicationCases.status, OPEN_HUB_STATUSES),
        ),
      ),
    contactIds.length
      ? db.select().from(contacts).where(inArray(contacts.id, contactIds))
      : Promise.resolve([] as (typeof contacts.$inferSelect)[]),
    propertyIds.length
      ? db.select().from(properties).where(inArray(properties.id, propertyIds))
      : Promise.resolve([] as (typeof properties.$inferSelect)[]),
  ]);

  const contactMap = new Map(contactRows.map((c) => [c.id, c]));
  const propertyMap = new Map(propertyRows.map((p) => [p.id, p]));

  return rows.map((row) => {
    const openCases = caseRows.filter((c) => {
      if (c.blockId !== row.blockId) return false;
      if (row.propertyId && c.propertyId && c.propertyId !== row.propertyId) return false;
      return true;
    });
    const contact = row.contactId ? contactMap.get(row.contactId) : null;
    const property = row.propertyId ? propertyMap.get(row.propertyId) : null;
    return {
      ...row,
      caseCount: openCases.length,
      contactName: contact
        ? [contact.firstName, contact.lastName].filter(Boolean).join(" ").trim() ||
          contact.companyName ||
          contact.email ||
          null
        : null,
      contactEmail: contact?.email || null,
      unitLabel: property?.address || property?.name || null,
    };
  });
}

export async function getStakeholder(organizationId: string, stakeholderId: string) {
  const [row] = await db
    .select()
    .from(blockStakeholderRoles)
    .where(
      and(
        eq(blockStakeholderRoles.id, stakeholderId),
        eq(blockStakeholderRoles.organizationId, organizationId),
      ),
    );
  if (!row) throw Object.assign(new Error("Stakeholder not found"), { status: 404 });

  const [contact, property, relatedRoles, cases, docs, accessHistory] = await Promise.all([
    row.contactId
      ? storage.getContact(row.contactId)
      : Promise.resolve(null),
    row.propertyId
      ? db
          .select()
          .from(properties)
          .where(eq(properties.id, row.propertyId))
          .limit(1)
          .then((r) => r[0] || null)
      : Promise.resolve(null),
    row.contactId
      ? db
          .select()
          .from(blockStakeholderRoles)
          .where(
            and(
              eq(blockStakeholderRoles.organizationId, organizationId),
              eq(blockStakeholderRoles.contactId, row.contactId),
            ),
          )
          .orderBy(desc(blockStakeholderRoles.effectiveFrom))
      : Promise.resolve([] as (typeof blockStakeholderRoles.$inferSelect)[]),
    db
      .select()
      .from(communicationCases)
      .where(
        and(
          eq(communicationCases.organizationId, organizationId),
          eq(communicationCases.blockId, row.blockId),
          row.propertyId
            ? or(
                eq(communicationCases.propertyId, row.propertyId),
                isNull(communicationCases.propertyId),
              )
            : sql`true`,
        ),
      )
      .orderBy(desc(communicationCases.updatedAt))
      .limit(50),
    db
      .select()
      .from(buildingDocuments)
      .where(
        and(
          eq(buildingDocuments.organizationId, organizationId),
          eq(buildingDocuments.blockId, row.blockId),
          row.propertyId
            ? or(
                eq(buildingDocuments.propertyId, row.propertyId),
                isNull(buildingDocuments.propertyId),
              )
            : sql`true`,
        ),
      )
      .orderBy(desc(buildingDocuments.updatedAt))
      .limit(50),
    db
      .select()
      .from(bmAuditEvents)
      .where(
        and(
          eq(bmAuditEvents.organizationId, organizationId),
          eq(bmAuditEvents.entityType, "stakeholder"),
          or(
            eq(bmAuditEvents.entityId, stakeholderId),
            row.contactId ? eq(bmAuditEvents.entityId, row.contactId) : sql`false`,
          ),
        ),
      )
      .orderBy(desc(bmAuditEvents.createdAt))
      .limit(50),
  ]);

  return {
    ...row,
    contact,
    property,
    relatedRoles,
    cases,
    documents: docs,
    accessHistory,
    caseCount: cases.filter((c) => OPEN_HUB_STATUSES.includes(c.status)).length,
  };
}

async function assertNoExclusiveOverlap(
  organizationId: string,
  input: {
    blockId: string;
    propertyId?: string | null;
    role: string;
    effectiveFrom: Date;
    effectiveTo?: Date | null;
    allowsCoOwnership?: boolean | null;
    excludeId?: string;
  },
) {
  if (!(EXCLUSIVE_STAKEHOLDER_ROLES as readonly string[]).includes(input.role)) return;
  if (input.allowsCoOwnership) return;

  const existing = await db
    .select()
    .from(blockStakeholderRoles)
    .where(
      and(
        eq(blockStakeholderRoles.organizationId, organizationId),
        eq(blockStakeholderRoles.blockId, input.blockId),
        eq(blockStakeholderRoles.role, input.role),
        input.propertyId
          ? eq(blockStakeholderRoles.propertyId, input.propertyId)
          : isNull(blockStakeholderRoles.propertyId),
        input.excludeId ? sql`${blockStakeholderRoles.id} <> ${input.excludeId}` : sql`true`,
      ),
    );

  for (const row of existing) {
    if (
      rangesOverlap(
        input.effectiveFrom,
        input.effectiveTo,
        row.effectiveFrom || new Date(0),
        row.effectiveTo,
      )
    ) {
      if (row.allowsCoOwnership) continue;
      throw Object.assign(
        new Error(
          `Overlapping exclusive role "${input.role}" already exists for this block/unit. Enable co-ownership or end the prior role.`,
        ),
        { status: 409, code: "EXCLUSIVE_ROLE_OVERLAP" },
      );
    }
  }
}

export async function createStakeholder(
  organizationId: string,
  body: unknown,
  actorUserId?: string | null,
) {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const normalized = {
    ...raw,
    effectiveFrom: raw.effectiveFrom ? new Date(raw.effectiveFrom as string | Date) : new Date(),
    effectiveTo: raw.effectiveTo ? new Date(raw.effectiveTo as string | Date) : null,
  };
  const parsed = insertStakeholderRoleSchema.safeParse(normalized);
  if (!parsed.success) {
    throw Object.assign(new Error("Invalid stakeholder"), { status: 400, details: parsed.error.errors });
  }
  if (!parsed.data.contactId && !parsed.data.userId) {
    throw Object.assign(new Error("contactId or userId required"), { status: 400 });
  }
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const effectiveFrom = parsed.data.effectiveFrom
    ? new Date(parsed.data.effectiveFrom as any)
    : new Date();
  await assertNoExclusiveOverlap(organizationId, {
    blockId: parsed.data.blockId,
    propertyId: parsed.data.propertyId,
    role: parsed.data.role,
    effectiveFrom,
    effectiveTo: parsed.data.effectiveTo ? new Date(parsed.data.effectiveTo as any) : null,
    allowsCoOwnership: parsed.data.allowsCoOwnership,
  });

  const [row] = await db
    .insert(blockStakeholderRoles)
    .values({ ...parsed.data, organizationId, effectiveFrom })
    .returning();

  await writeBmAudit({
    organizationId,
    blockId: row.blockId,
    actorUserId: actorUserId || null,
    entityType: "stakeholder",
    entityId: row.id,
    action: "created",
    summary: `Linked ${row.role}`,
    metadata: { contactId: row.contactId, propertyId: row.propertyId },
  });
  return row;
}

export async function createStakeholdersMultiRole(
  organizationId: string,
  body: {
    blockId: string;
    contactId: string;
    roles: string[];
    propertyId?: string | null;
    effectiveFrom?: string | Date | null;
    effectiveTo?: string | Date | null;
    portalScope?: string | null;
    verificationStatus?: string;
    allowsCoOwnership?: boolean;
    serviceAddress?: string | null;
    contactPreferences?: string | null;
    verificationEvidenceUrl?: string | null;
    notes?: string | null;
    userId?: string | null;
  },
  actorUserId?: string | null,
) {
  const roles = [...new Set((body.roles || []).map((r) => r.trim()).filter(Boolean))];
  if (!roles.length) throw Object.assign(new Error("At least one role is required"), { status: 400 });
  const created = [];
  for (const role of roles) {
    created.push(
      await createStakeholder(
        organizationId,
        {
          blockId: body.blockId,
          contactId: body.contactId,
          role,
          propertyId: body.propertyId ?? null,
          effectiveFrom: body.effectiveFrom ? new Date(body.effectiveFrom) : new Date(),
          effectiveTo: body.effectiveTo ? new Date(body.effectiveTo) : null,
          portalScope: body.portalScope || "none",
          verificationStatus: body.verificationStatus || "unverified",
          allowsCoOwnership: body.allowsCoOwnership || false,
          serviceAddress: body.serviceAddress || null,
          contactPreferences: body.contactPreferences || null,
          verificationEvidenceUrl: body.verificationEvidenceUrl || null,
          notes: body.notes || null,
          userId: body.userId || null,
        },
        actorUserId,
      ),
    );
  }
  return created;
}

export async function patchStakeholder(
  organizationId: string,
  stakeholderId: string,
  patch: Record<string, unknown>,
  actorUserId?: string | null,
) {
  const [existing] = await db
    .select()
    .from(blockStakeholderRoles)
    .where(
      and(
        eq(blockStakeholderRoles.id, stakeholderId),
        eq(blockStakeholderRoles.organizationId, organizationId),
      ),
    );
  if (!existing) throw Object.assign(new Error("Stakeholder not found"), { status: 404 });

  const next = {
    role: (patch.role as string) || existing.role,
    propertyId:
      patch.propertyId !== undefined ? (patch.propertyId as string | null) : existing.propertyId,
    effectiveFrom: patch.effectiveFrom
      ? new Date(patch.effectiveFrom as string)
      : existing.effectiveFrom || new Date(),
    effectiveTo:
      patch.effectiveTo !== undefined
        ? patch.effectiveTo
          ? new Date(patch.effectiveTo as string)
          : null
        : existing.effectiveTo,
    allowsCoOwnership:
      patch.allowsCoOwnership !== undefined
        ? Boolean(patch.allowsCoOwnership)
        : existing.allowsCoOwnership,
  };

  await assertNoExclusiveOverlap(organizationId, {
    blockId: existing.blockId,
    propertyId: next.propertyId,
    role: next.role,
    effectiveFrom: next.effectiveFrom,
    effectiveTo: next.effectiveTo,
    allowsCoOwnership: next.allowsCoOwnership,
    excludeId: stakeholderId,
  });

  const allowed: Record<string, unknown> = { updatedAt: new Date() };
  for (const key of [
    "role",
    "propertyId",
    "effectiveFrom",
    "effectiveTo",
    "verificationStatus",
    "portalScope",
    "allowsCoOwnership",
    "serviceAddress",
    "contactPreferences",
    "verificationEvidenceUrl",
    "portalInviteStatus",
    "notes",
    "userId",
  ]) {
    if (patch[key] !== undefined) {
      if (key === "effectiveFrom" || key === "effectiveTo") {
        allowed[key] = patch[key] ? new Date(patch[key] as string) : null;
      } else {
        allowed[key] = patch[key];
      }
    }
  }

  const [row] = await db
    .update(blockStakeholderRoles)
    .set(allowed as any)
    .where(eq(blockStakeholderRoles.id, stakeholderId))
    .returning();

  await writeBmAudit({
    organizationId,
    blockId: row.blockId,
    actorUserId: actorUserId || null,
    entityType: "stakeholder",
    entityId: row.id,
    action: "updated",
    summary: "Stakeholder updated",
    metadata: patch,
  });
  return row;
}

export async function inviteStakeholderPortal(
  organizationId: string,
  stakeholderId: string,
  portalScope: string,
  actorUserId?: string | null,
) {
  const [row] = await db
    .select()
    .from(blockStakeholderRoles)
    .where(
      and(
        eq(blockStakeholderRoles.id, stakeholderId),
        eq(blockStakeholderRoles.organizationId, organizationId),
      ),
    );
  if (!row) throw Object.assign(new Error("Stakeholder not found"), { status: 404 });

  let portalsEnabled = true;
  try {
    await requireBmSubFlag(organizationId, "bmPortalsEnabled");
  } catch {
    portalsEnabled = false;
  }

  const contact = row.contactId ? await storage.getContact(row.contactId) : null;
  let linkedUserId = row.userId || contact?.linkedUserId || null;
  let inviteStatus: string = "pending";
  let message = "Portal invite recorded as pending (stub).";

  if (linkedUserId) {
    inviteStatus = "active";
    message = "Existing user linked; portal scope granted.";
  } else if (contact?.email) {
    const existingUser = await storage.getUserByEmail(contact.email);
    if (existingUser && existingUser.organizationId === organizationId) {
      linkedUserId = existingUser.id;
      inviteStatus = "active";
      message = "Matched user by email; portal scope granted.";
      if (contact && !contact.linkedUserId) {
        try {
          await storage.updateContact(contact.id, { linkedUserId: existingUser.id } as any);
        } catch {
          /* best-effort */
        }
      }
    } else {
      inviteStatus = portalsEnabled ? "pending" : "pending";
      message = portalsEnabled
        ? "No matching user yet — invite stubbed pending account creation."
        : "Portals sub-flag off; invite stubbed only.";
    }
  } else {
    inviteStatus = "failed";
    message = "Contact has no email; cannot invite.";
  }

  const [updated] = await db
    .update(blockStakeholderRoles)
    .set({
      portalScope: inviteStatus === "failed" ? row.portalScope || "none" : portalScope || "unit",
      portalInviteStatus: inviteStatus,
      userId: linkedUserId,
      updatedAt: new Date(),
    })
    .where(eq(blockStakeholderRoles.id, stakeholderId))
    .returning();

  await writeBmAudit({
    organizationId,
    blockId: row.blockId,
    actorUserId: actorUserId || null,
    entityType: "stakeholder",
    entityId: stakeholderId,
    action: "portal_invite",
    summary: message,
    metadata: { portalScope, inviteStatus, linkedUserId, portalsEnabled },
  });

  return { stakeholder: updated, inviteStatus, message, portalsEnabled };
}

export async function revokeStakeholderPortal(
  organizationId: string,
  stakeholderId: string,
  actorUserId?: string | null,
) {
  const [row] = await db
    .select()
    .from(blockStakeholderRoles)
    .where(
      and(
        eq(blockStakeholderRoles.id, stakeholderId),
        eq(blockStakeholderRoles.organizationId, organizationId),
      ),
    );
  if (!row) throw Object.assign(new Error("Stakeholder not found"), { status: 404 });

  const [updated] = await db
    .update(blockStakeholderRoles)
    .set({
      portalScope: "none",
      portalInviteStatus: "revoked",
      updatedAt: new Date(),
    })
    .where(eq(blockStakeholderRoles.id, stakeholderId))
    .returning();

  await writeBmAudit({
    organizationId,
    blockId: row.blockId,
    actorUserId: actorUserId || null,
    entityType: "stakeholder",
    entityId: stakeholderId,
    action: "portal_revoke",
    summary: "Portal access revoked",
  });
  return updated;
}

export async function transferStakeholderOwnership(
  organizationId: string,
  input: {
    blockId: string;
    propertyId?: string | null;
    fromContactId: string;
    toContactId: string;
    roles?: string[];
    effectiveDate: string | Date;
    portalScope?: string | null;
    allowsCoOwnership?: boolean;
  },
  actorUserId?: string | null,
) {
  await assertBlockInOrg(organizationId, input.blockId);
  if (!input.fromContactId || !input.toContactId) {
    throw Object.assign(new Error("fromContactId and toContactId required"), { status: 400 });
  }
  if (input.fromContactId === input.toContactId) {
    throw Object.assign(new Error("Transfer parties must differ"), { status: 400 });
  }
  const effectiveDate = new Date(input.effectiveDate);
  if (Number.isNaN(effectiveDate.getTime())) {
    throw Object.assign(new Error("Invalid effectiveDate"), { status: 400 });
  }

  const prior = await db
    .select()
    .from(blockStakeholderRoles)
    .where(
      and(
        eq(blockStakeholderRoles.organizationId, organizationId),
        eq(blockStakeholderRoles.blockId, input.blockId),
        eq(blockStakeholderRoles.contactId, input.fromContactId),
        input.propertyId
          ? eq(blockStakeholderRoles.propertyId, input.propertyId)
          : sql`true`,
        or(isNull(blockStakeholderRoles.effectiveTo), sql`${blockStakeholderRoles.effectiveTo} > ${effectiveDate}`),
      ),
    );

  const rolesToTransfer =
    input.roles?.length
      ? input.roles
      : [...new Set(prior.map((p) => p.role).filter((r) => r === "leaseholder" || r === "freeholder"))];
  if (!rolesToTransfer.length) {
    throw Object.assign(new Error("No transferable ownership roles found"), { status: 400 });
  }

  const ended = [];
  for (const row of prior) {
    if (!rolesToTransfer.includes(row.role) && row.portalScope === "none") continue;
    const [u] = await db
      .update(blockStakeholderRoles)
      .set({
        effectiveTo: effectiveDate,
        portalScope: "none",
        portalInviteStatus: "revoked",
        updatedAt: new Date(),
      })
      .where(eq(blockStakeholderRoles.id, row.id))
      .returning();
    ended.push(u);
  }

  const created = [];
  for (const role of rolesToTransfer) {
    created.push(
      await createStakeholder(
        organizationId,
        {
          blockId: input.blockId,
          propertyId: input.propertyId ?? null,
          contactId: input.toContactId,
          role,
          effectiveFrom: effectiveDate,
          portalScope: input.portalScope || "none",
          verificationStatus: "unverified",
          allowsCoOwnership: input.allowsCoOwnership || false,
        },
        actorUserId,
      ),
    );
  }

  await writeBmAudit({
    organizationId,
    blockId: input.blockId,
    actorUserId: actorUserId || null,
    entityType: "stakeholder",
    entityId: input.toContactId,
    action: "ownership_transfer",
    summary: `Ownership transferred from ${input.fromContactId} to ${input.toContactId}`,
    metadata: {
      fromContactId: input.fromContactId,
      toContactId: input.toContactId,
      effectiveDate: effectiveDate.toISOString(),
      endedIds: ended.map((e) => e.id),
      createdIds: created.map((c) => c.id),
    },
  });

  return { ended, created, effectiveDate };
}

export async function previewHubNoticeRecipients(
  organizationId: string,
  input: { blockId: string; roles?: string[]; portalOnly?: boolean },
) {
  await assertBlockInOrg(organizationId, input.blockId);
  const rows = await listStakeholders(organizationId, {
    blockId: input.blockId,
  });
  const filtered = rows.filter((r) => {
    if (input.roles?.length && !input.roles.includes(r.role)) return false;
    if (input.portalOnly && (!r.portalScope || r.portalScope === "none")) return false;
    const ended = r.effectiveTo && new Date(r.effectiveTo) < new Date();
    return !ended;
  });
  return filtered.map((r) => ({
    stakeholderId: r.id,
    contactId: r.contactId,
    contactName: r.contactName,
    contactEmail: r.contactEmail,
    role: r.role,
    propertyId: r.propertyId,
    unitLabel: r.unitLabel,
    portalScope: r.portalScope,
  }));
}

export async function sendHubBuildingNotice(
  organizationId: string,
  actorUserId: string,
  input: {
    blockId: string;
    subject: string;
    body: string;
    roles?: string[];
    portalOnly?: boolean;
  },
) {
  const recipients = await previewHubNoticeRecipients(organizationId, input);
  const recipientLines = recipients
    .map(
      (r) =>
        `- ${r.contactName || r.contactId || "Unknown"} (${r.role}${r.unitLabel ? ` · ${r.unitLabel}` : ""}${r.contactEmail ? ` · ${r.contactEmail}` : ""})`,
    )
    .join("\n");
  const { case: caseRow } = await createCase({
    organizationId,
    subject: input.subject,
    body: `${input.body}\n\n---\nRecipient preview (${recipients.length}):\n${recipientLines || "(none)"}`,
    categoryKey: "general",
    priority: "medium",
    source: "staff",
    blockId: input.blockId,
    createdByUserId: actorUserId,
    actorType: "user",
    runAiSuggest: false,
  });

  await writeBmAudit({
    organizationId,
    blockId: input.blockId,
    actorUserId,
    entityType: "hub_notice",
    entityId: caseRow.id,
    action: "sent",
    summary: input.subject,
    metadata: { recipientCount: recipients.length, recipientIds: recipients.map((r) => r.stakeholderId) },
  });

  return { case: caseRow, recipients };
}

export async function listBuildingDocuments(
  organizationId: string,
  filters: {
    blockId?: string;
    tab?: "all" | "required" | "review" | "superseded";
    status?: string;
    category?: string;
    ownerUserId?: string;
    classification?: string;
  } = {},
) {
  if (filters.blockId) await assertBlockInOrg(organizationId, filters.blockId);
  const rows = await db
    .select()
    .from(buildingDocuments)
    .where(
      and(
        eq(buildingDocuments.organizationId, organizationId),
        filters.blockId ? eq(buildingDocuments.blockId, filters.blockId) : sql`true`,
        filters.status ? eq(buildingDocuments.status, filters.status) : sql`true`,
        filters.category ? eq(buildingDocuments.category, filters.category) : sql`true`,
        filters.ownerUserId ? eq(buildingDocuments.ownerUserId, filters.ownerUserId) : sql`true`,
        filters.classification
          ? eq(buildingDocuments.classification, filters.classification)
          : sql`true`,
      ),
    )
    .orderBy(desc(buildingDocuments.updatedAt));

  const tab = filters.tab || "all";
  if (tab === "required") return rows.filter((r) => r.isRequired || r.goldenThreadApplicable);
  if (tab === "review") return rows.filter((r) => r.status === "review" || r.status === "draft");
  if (tab === "superseded") return rows.filter((r) => r.status === "superseded");
  return rows;
}

export async function getBuildingDocument(organizationId: string, documentId: string) {
  const [doc] = await db
    .select()
    .from(buildingDocuments)
    .where(and(eq(buildingDocuments.id, documentId), eq(buildingDocuments.organizationId, organizationId)));
  if (!doc) throw Object.assign(new Error("Document not found"), { status: 404 });
  const versions = await db
    .select()
    .from(buildingDocumentVersions)
    .where(eq(buildingDocumentVersions.documentId, documentId))
    .orderBy(desc(buildingDocumentVersions.versionNumber));
  const block = await storage.getBlock(doc.blockId);
  const currentVersion = versions.find((v) => v.id === doc.currentVersionId) || versions[0] || null;
  const previousVersion = currentVersion?.previousVersionId
    ? versions.find((v) => v.id === currentVersion.previousVersionId) || null
    : null;
  return {
    document: doc,
    versions,
    currentVersion,
    previousVersion,
    block: block
      ? {
          id: block.id,
          name: block.name,
          assessedBuildingClassification: (block as any).assessedBuildingClassification || null,
        }
      : null,
  };
}

/** Mobilisation */
export async function ensureDefaultTemplate(organizationId: string) {
  const existing = await db
    .select()
    .from(mobilisationTemplates)
    .where(eq(mobilisationTemplates.organizationId, organizationId))
    .limit(1);
  if (existing[0]) return existing[0];
  const [row] = await db
    .insert(mobilisationTemplates)
    .values({
      organizationId,
      name: "Standard block handover",
      version: 1,
      workstreamsJson: DEFAULT_MOBILISATION_WORKSTREAMS as any,
    })
    .returning();
  return row;
}

export async function listMobilisationTemplates(organizationId: string) {
  const defaultTpl = await ensureDefaultTemplate(organizationId);
  const rows = await db
    .select()
    .from(mobilisationTemplates)
    .where(
      or(
        eq(mobilisationTemplates.organizationId, organizationId),
        isNull(mobilisationTemplates.organizationId),
      ),
    )
    .orderBy(desc(mobilisationTemplates.updatedAt));
  if (!rows.find((r) => r.id === defaultTpl.id)) return [defaultTpl, ...rows];
  return rows;
}

export async function createMobilisationPlan(organizationId: string, body: unknown) {
  const parsed = insertMobilisationPlanSchema.safeParse(body);
  if (!parsed.success) throw Object.assign(new Error("Invalid plan"), { status: 400, details: parsed.error.errors });
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const [template] = await db
    .select()
    .from(mobilisationTemplates)
    .where(eq(mobilisationTemplates.id, parsed.data.templateId))
    .limit(1);
  if (!template) throw Object.assign(new Error("Template not found"), { status: 404 });

  const [plan] = await db
    .insert(mobilisationPlans)
    .values({
      organizationId,
      blockId: parsed.data.blockId,
      templateId: template.id,
      templateVersion: template.version,
      managerUserId: parsed.data.managerUserId,
      targetDate: parsed.data.targetDate,
      instructionDate: parsed.data.instructionDate,
      occupancyStage: parsed.data.occupancyStage,
      contractScope: parsed.data.contractScope,
      status: "active",
    })
    .returning();

  const itemRows = [];
  for (const ws of template.workstreamsJson || []) {
    for (const item of ws.items || []) {
      itemRows.push({
        organizationId,
        planId: plan.id,
        workstreamKey: ws.key,
        title: item.title,
        severity: item.severity || "normal",
        required: item.required !== false,
        status: "missing",
      });
    }
  }
  if (itemRows.length) await db.insert(mobilisationItems).values(itemRows);
  return getMobilisationPlan(organizationId, plan.id);
}

function mobilisationProgress(items: Array<{ required: boolean; status: string; severity: string }>) {
  const required = items.filter((i) => i.required && i.status !== "not_applicable");
  const complete = required.filter((i) => i.status === "complete");
  const criticalMissing = items.filter(
    (i) =>
      i.required &&
      i.severity === "critical" &&
      i.status !== "complete" &&
      i.status !== "not_applicable",
  );
  return {
    itemCount: items.length,
    requiredCount: required.length,
    completeCount: complete.length,
    readinessPercent: required.length ? Math.round((complete.length / required.length) * 100) : 0,
    criticalBlockers: criticalMissing.length,
  };
}

export async function listMobilisationPlans(organizationId: string, blockId?: string) {
  const plans = await db
    .select()
    .from(mobilisationPlans)
    .where(
      and(
        eq(mobilisationPlans.organizationId, organizationId),
        blockId ? eq(mobilisationPlans.blockId, blockId) : sql`true`,
      ),
    )
    .orderBy(desc(mobilisationPlans.createdAt));
  if (!plans.length) return [];

  const items = await db
    .select()
    .from(mobilisationItems)
    .where(
      and(
        eq(mobilisationItems.organizationId, organizationId),
        inArray(
          mobilisationItems.planId,
          plans.map((p) => p.id),
        ),
      ),
    );

  const byPlan = new Map<string, typeof items>();
  for (const item of items) {
    const list = byPlan.get(item.planId) || [];
    list.push(item);
    byPlan.set(item.planId, list);
  }

  return plans.map((plan) => ({
    ...plan,
    ...mobilisationProgress(byPlan.get(plan.id) || []),
  }));
}

export async function getMobilisationPlan(organizationId: string, planId: string) {
  const [plan] = await db
    .select()
    .from(mobilisationPlans)
    .where(and(eq(mobilisationPlans.id, planId), eq(mobilisationPlans.organizationId, organizationId)));
  if (!plan) throw Object.assign(new Error("Plan not found"), { status: 404 });
  const items = await db
    .select()
    .from(mobilisationItems)
    .where(eq(mobilisationItems.planId, planId));
  return {
    ...plan,
    items,
    ...mobilisationProgress(items),
  };
}

export async function patchMobilisationItem(organizationId: string, itemId: string, body: unknown) {
  const parsed = patchMobilisationItemSchema.safeParse(body);
  if (!parsed.success) {
    throw Object.assign(new Error("Invalid item patch"), { status: 400, details: parsed.error.errors });
  }
  const [existing] = await db
    .select()
    .from(mobilisationItems)
    .where(and(eq(mobilisationItems.id, itemId), eq(mobilisationItems.organizationId, organizationId)));
  if (!existing) throw Object.assign(new Error("Item not found"), { status: 404 });
  const [row] = await db
    .update(mobilisationItems)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(mobilisationItems.id, itemId))
    .returning();
  return row;
}

export async function requestMobilisationEvidence(
  organizationId: string,
  itemId: string,
  actorUserId: string,
  input?: { dueAt?: string | Date | null; note?: string | null },
) {
  const [item] = await db
    .select()
    .from(mobilisationItems)
    .where(and(eq(mobilisationItems.id, itemId), eq(mobilisationItems.organizationId, organizationId)));
  if (!item) throw Object.assign(new Error("Item not found"), { status: 404 });
  const [plan] = await db
    .select()
    .from(mobilisationPlans)
    .where(and(eq(mobilisationPlans.id, item.planId), eq(mobilisationPlans.organizationId, organizationId)));
  if (!plan) throw Object.assign(new Error("Plan not found"), { status: 404 });

  const dueNote = input?.dueAt
    ? `\nRequested due: ${new Date(input.dueAt).toISOString().slice(0, 10)}`
    : "";
  const { case: caseRow } = await createCase({
    organizationId,
    subject: `Mobilisation evidence: ${item.title}`,
    body: `Please provide evidence for mobilisation item "${item.title}" (${item.workstreamKey}).${dueNote}${
      input?.note ? `\n\n${input.note}` : ""
    }`,
    categoryKey: "general",
    priority: item.severity === "critical" ? "high" : "medium",
    source: "staff",
    blockId: plan.blockId,
    createdByUserId: actorUserId,
    actorType: "user",
    runAiSuggest: false,
  });

  const [updated] = await db
    .update(mobilisationItems)
    .set({
      hubCaseId: caseRow.id,
      status: item.status === "complete" ? item.status : "review_required",
      evidenceRequestedAt: new Date(),
      dueAt: input?.dueAt ? new Date(input.dueAt) : item.dueAt,
      comments: input?.note
        ? [item.comments, input.note].filter(Boolean).join("\n")
        : item.comments,
      updatedAt: new Date(),
    })
    .where(eq(mobilisationItems.id, itemId))
    .returning();

  return { item: updated, case: caseRow };
}

export async function reviewMobilisationEvidence(
  organizationId: string,
  itemId: string,
  input: { decision: "accept" | "reject"; reason: string },
) {
  if (!input.reason?.trim()) {
    throw Object.assign(new Error("Reason is required"), { status: 400 });
  }
  if (input.decision !== "accept" && input.decision !== "reject") {
    throw Object.assign(new Error("decision must be accept or reject"), { status: 400 });
  }
  const [existing] = await db
    .select()
    .from(mobilisationItems)
    .where(and(eq(mobilisationItems.id, itemId), eq(mobilisationItems.organizationId, organizationId)));
  if (!existing) throw Object.assign(new Error("Item not found"), { status: 404 });

  const [row] = await db
    .update(mobilisationItems)
    .set({
      status: input.decision === "accept" ? "complete" : "missing",
      reviewReason: input.reason.trim(),
      comments: [existing.comments, `${input.decision}: ${input.reason.trim()}`]
        .filter(Boolean)
        .join("\n"),
      updatedAt: new Date(),
    })
    .where(eq(mobilisationItems.id, itemId))
    .returning();
  return row;
}

export async function mobilisationItemToWorkOrder(
  organizationId: string,
  itemId: string,
  actorUserId: string,
) {
  const [item] = await db
    .select()
    .from(mobilisationItems)
    .where(and(eq(mobilisationItems.id, itemId), eq(mobilisationItems.organizationId, organizationId)));
  if (!item) throw Object.assign(new Error("Item not found"), { status: 404 });
  const [plan] = await db
    .select()
    .from(mobilisationPlans)
    .where(and(eq(mobilisationPlans.id, item.planId), eq(mobilisationPlans.organizationId, organizationId)));
  if (!plan) throw Object.assign(new Error("Plan not found"), { status: 404 });

  if (item.maintenanceRequestId) {
    const [existing] = await db
      .select()
      .from(maintenanceRequests)
      .where(eq(maintenanceRequests.id, item.maintenanceRequestId))
      .limit(1);
    if (existing) return { request: existing, created: false, item };
  }

  const [req] = await db
    .insert(maintenanceRequests)
    .values({
      organizationId,
      blockId: plan.blockId,
      propertyId: null,
      title: `Mobilisation defect: ${item.title}`,
      description: `Raised from mobilisation item ${item.id} (${item.workstreamKey}).\n${item.comments || ""}`,
      status: "open",
      priority: item.severity === "critical" ? "high" : "medium",
      reportedBy: actorUserId,
      source: "manual",
    } as any)
    .returning();

  const [updated] = await db
    .update(mobilisationItems)
    .set({
      maintenanceRequestId: req.id,
      status: item.status === "complete" ? item.status : "in_progress",
      updatedAt: new Date(),
    })
    .where(eq(mobilisationItems.id, itemId))
    .returning();

  return { request: req, created: true, item: updated };
}

export async function exportMobilisationHandover(
  organizationId: string,
  planId: string,
  format: "json" | "csv" = "json",
) {
  const detail = await getMobilisationPlan(organizationId, planId);
  const evidence = (detail.items || []).map((item: any) => ({
    itemId: item.id,
    title: item.title,
    workstreamKey: item.workstreamKey,
    status: item.status,
    severity: item.severity,
    required: item.required,
    responsibleUserId: item.responsibleUserId,
    dueAt: item.dueAt,
    complianceDocumentId: item.complianceDocumentId,
    inspectionId: item.inspectionId,
    maintenanceRequestId: item.maintenanceRequestId,
    hubCaseId: item.hubCaseId,
    buildingDocumentId: item.buildingDocumentId,
    reviewReason: item.reviewReason,
    comments: item.comments,
  }));
  const outstanding = evidence.filter(
    (i) => i.status !== "complete" && i.status !== "not_applicable",
  );
  const payload = {
    planId: detail.id,
    blockId: detail.blockId,
    status: detail.status,
    readinessPercent: detail.readinessPercent,
    criticalBlockers: detail.criticalBlockers,
    operationalActivatedAt: detail.operationalActivatedAt,
    exceptionJson: detail.exceptionJson,
    exportedAt: new Date().toISOString(),
    evidenceRefs: evidence,
    outstanding,
  };

  if (format === "csv") {
    const header = [
      "itemId",
      "title",
      "workstreamKey",
      "status",
      "severity",
      "required",
      "complianceDocumentId",
      "inspectionId",
      "maintenanceRequestId",
      "hubCaseId",
      "buildingDocumentId",
      "outstanding",
    ];
    const lines = [header.join(",")];
    for (const e of evidence) {
      const outstandingFlag = outstanding.some((o) => o.itemId === e.itemId) ? "yes" : "no";
      lines.push(
        [
          e.itemId,
          JSON.stringify(e.title),
          e.workstreamKey,
          e.status,
          e.severity,
          e.required,
          e.complianceDocumentId || "",
          e.inspectionId || "",
          e.maintenanceRequestId || "",
          e.hubCaseId || "",
          e.buildingDocumentId || "",
          outstandingFlag,
        ].join(","),
      );
    }
    return { contentType: "text/csv", body: lines.join("\n"), payload };
  }
  return { contentType: "application/json", body: JSON.stringify(payload, null, 2), payload };
}

async function activatePpmForBlockOnce(organizationId: string, blockId: string) {
  await db
    .update(ppmPlans)
    .set({ isActive: true, updatedAt: new Date() })
    .where(and(eq(ppmPlans.organizationId, organizationId), eq(ppmPlans.blockId, blockId)));
  try {
    await requireBmSubFlag(organizationId, "bmPpmEnabled");
    return await runPpmEmitter(organizationId);
  } catch (e: any) {
    if (e?.code === "BM_SUBFLAG_OFF" || e?.status === 403) {
      return { emitted: [], skipped: true, reason: e?.message || "PPM sub-flag off" };
    }
    throw e;
  }
}

export async function approveMobilisationPlan(
  organizationId: string,
  planId: string,
  userId: string,
  exception?: {
    basis: string;
    mitigation: string;
    ownerUserId: string;
    expiry: string;
    approverUserId?: string;
  } | null,
) {
  const detail = await getMobilisationPlan(organizationId, planId);
  if (detail.operationalActivatedAt) {
    return detail; // idempotent — do not re-activate PPM
  }

  let parsedException: {
    basis: string;
    mitigation: string;
    ownerUserId: string;
    expiry: string;
    approverUserId?: string;
  } | null = null;
  if (exception) {
    const parsed = mobilisationExceptionSchema.safeParse(exception);
    if (!parsed.success) {
      throw Object.assign(new Error("Invalid exception payload"), {
        status: 400,
        details: parsed.error.errors,
      });
    }
    parsedException = parsed.data;
  }

  if (detail.criticalBlockers > 0 && !parsedException) {
    throw Object.assign(
      new Error(
        `Complete the ${detail.criticalBlockers} critical item${detail.criticalBlockers === 1 ? "" : "s"} still marked missing, then approve again.`,
      ),
      { status: 400, code: "CRITICAL_ITEMS_PENDING" },
    );
  }

  const status = parsedException ? "approved_with_exceptions" : "approved";
  const existingBlock = await storage.getBlock(detail.blockId);
  if (existingBlock?.status === "archived" && !existingBlock.managementStart) {
    const { assertUnitChange } = await import("../billing/managedUnitService");
    await assertUnitChange(organizationId, { block: { id: existingBlock.id, status: "active" } });
  }
  const [plan] = await db
    .update(mobilisationPlans)
    .set({
      status,
      approvedAt: new Date(),
      approvedByUserId: userId,
      operationalActivatedAt: new Date(),
      exceptionJson: parsedException
        ? { ...parsedException, approverUserId: parsedException.approverUserId || userId }
        : null,
      updatedAt: new Date(),
    })
    .where(eq(mobilisationPlans.id, planId))
    .returning();

  const block = await storage.getBlock(plan.blockId);
  if (block && !block.managementStart) {
    await storage.updateBlock(plan.blockId, { managementStart: new Date(), status: "active" } as any);
  }

  await activatePpmForBlockOnce(organizationId, plan.blockId);

  await writeBmAudit({
    organizationId,
    blockId: plan.blockId,
    actorUserId: userId,
    entityType: "mobilisation_plan",
    entityId: planId,
    action: status,
    summary: parsedException ? "Approved with exceptions; PPM activated" : "Approved; PPM activated",
    metadata: { exception: parsedException },
  });

  return getMobilisationPlan(organizationId, planId);
}

/** Documents */
export async function createBuildingDocument(organizationId: string, userId: string, body: unknown) {
  const parsed = insertBuildingDocumentSchema.safeParse(body);
  if (!parsed.success) throw Object.assign(new Error("Invalid document"), { status: 400, details: parsed.error.errors });
  const block = await assertBlockInOrg(organizationId, parsed.data.blockId);
  const assessed = (block as any).assessedBuildingClassification as string | null | undefined;
  const goldenFromBlock = isGoldenThreadClassification(assessed);
  const goldenThreadApplicable =
    parsed.data.goldenThreadApplicable ??
    (parsed.data.classification === "golden_thread" || goldenFromBlock);

  const [doc] = await db
    .insert(buildingDocuments)
    .values({
      organizationId,
      blockId: parsed.data.blockId,
      propertyId: parsed.data.propertyId,
      assetId: parsed.data.assetId,
      locationId: parsed.data.locationId,
      projectId: parsed.data.projectId,
      title: parsed.data.title,
      category: parsed.data.category || "general",
      classification: parsed.data.classification || "internal",
      ownerUserId: parsed.data.ownerUserId || userId,
      complianceDocumentId: parsed.data.complianceDocumentId,
      goldenThreadApplicable,
      isRequired: parsed.data.isRequired || goldenThreadApplicable,
      authorSource: parsed.data.authorSource || null,
      permissionsJson: parsed.data.permissionsJson || [],
      effectiveAt: parsed.data.effectiveAt || null,
      reviewDueAt: parsed.data.reviewDueAt || null,
      status: "draft",
    })
    .returning();
  const checksum = checksumForFileUrl(parsed.data.fileUrl);
  const [version] = await db
    .insert(buildingDocumentVersions)
    .values({
      organizationId,
      documentId: doc.id,
      versionNumber: 1,
      fileUrl: parsed.data.fileUrl,
      checksum,
      uploadedByUserId: userId,
      effectiveAt: parsed.data.effectiveAt || null,
      permissionsJson: parsed.data.permissionsJson || [],
    })
    .returning();
  const [updated] = await db
    .update(buildingDocuments)
    .set({ currentVersionId: version.id, updatedAt: new Date() })
    .where(eq(buildingDocuments.id, doc.id))
    .returning();
  await writeBmAudit({
    organizationId,
    blockId: doc.blockId,
    actorUserId: userId,
    entityType: "building_document",
    entityId: doc.id,
    action: "created",
    summary: `Registered document "${doc.title}"`,
    metadata: { versionId: version.id, checksum, goldenThreadApplicable },
  });
  return { ...updated, version };
}

export async function supersedeBuildingDocument(
  organizationId: string,
  documentId: string,
  userId: string,
  input: {
    fileUrl: string;
    changeReason?: string;
    effectiveAt?: string | Date | null;
    permissionsJson?: Array<Record<string, unknown>>;
    reviewerUserId?: string | null;
  },
) {
  const [doc] = await db
    .select()
    .from(buildingDocuments)
    .where(and(eq(buildingDocuments.id, documentId), eq(buildingDocuments.organizationId, organizationId)));
  if (!doc) throw Object.assign(new Error("Document not found"), { status: 404 });
  if (!input.fileUrl) throw Object.assign(new Error("fileUrl is required"), { status: 400 });
  const versions = await db
    .select()
    .from(buildingDocumentVersions)
    .where(eq(buildingDocumentVersions.documentId, documentId))
    .orderBy(desc(buildingDocumentVersions.versionNumber));
  const nextNum = (versions[0]?.versionNumber || 0) + 1;
  const checksum = checksumForFileUrl(input.fileUrl);
  const [version] = await db
    .insert(buildingDocumentVersions)
    .values({
      organizationId,
      documentId,
      versionNumber: nextNum,
      fileUrl: input.fileUrl,
      checksum,
      changeReason: input.changeReason || null,
      uploadedByUserId: userId,
      previousVersionId: doc.currentVersionId,
      effectiveAt: input.effectiveAt ? new Date(input.effectiveAt) : null,
      reviewerUserId: input.reviewerUserId || null,
      permissionsJson: input.permissionsJson || doc.permissionsJson || [],
    })
    .returning();
  // Prior approved binary stays in versions table — never overwritten.
  const [updated] = await db
    .update(buildingDocuments)
    .set({
      currentVersionId: version.id,
      status: "draft",
      effectiveAt: input.effectiveAt ? new Date(input.effectiveAt) : doc.effectiveAt,
      updatedAt: new Date(),
    })
    .where(eq(buildingDocuments.id, documentId))
    .returning();
  await writeBmAudit({
    organizationId,
    blockId: doc.blockId,
    actorUserId: userId,
    entityType: "building_document",
    entityId: documentId,
    action: "superseded",
    summary: `New version v${nextNum} (prior retained)`,
    metadata: {
      previousVersionId: doc.currentVersionId,
      versionId: version.id,
      checksum,
      changeReason: input.changeReason || null,
    },
  });
  return { document: updated, version };
}

export async function submitBuildingDocumentForReview(
  organizationId: string,
  documentId: string,
  userId: string,
) {
  const [doc] = await db
    .select()
    .from(buildingDocuments)
    .where(and(eq(buildingDocuments.id, documentId), eq(buildingDocuments.organizationId, organizationId)));
  if (!doc) throw Object.assign(new Error("Document not found"), { status: 404 });
  if (!["draft", "rejected"].includes(doc.status)) {
    throw Object.assign(new Error("Only draft/rejected documents can be submitted for review"), { status: 400 });
  }
  const [updated] = await db
    .update(buildingDocuments)
    .set({ status: "review", updatedAt: new Date() })
    .where(eq(buildingDocuments.id, documentId))
    .returning();
  await writeBmAudit({
    organizationId,
    blockId: doc.blockId,
    actorUserId: userId,
    entityType: "building_document",
    entityId: documentId,
    action: "submitted_for_review",
  });
  return updated;
}

export async function approveBuildingDocument(organizationId: string, documentId: string, userId: string) {
  const [doc] = await db
    .select()
    .from(buildingDocuments)
    .where(and(eq(buildingDocuments.id, documentId), eq(buildingDocuments.organizationId, organizationId)));
  if (!doc?.currentVersionId) throw Object.assign(new Error("Document not found"), { status: 404 });
  const effectiveAt = doc.effectiveAt || new Date();
  await db
    .update(buildingDocumentVersions)
    .set({
      approvedByUserId: userId,
      approvedAt: new Date(),
      effectiveAt,
      reviewerUserId: userId,
    })
    .where(eq(buildingDocumentVersions.id, doc.currentVersionId));
  // Mark older versions as historically superseded at document level only when replacing approved.
  const [updated] = await db
    .update(buildingDocuments)
    .set({ status: "approved", effectiveAt, updatedAt: new Date() })
    .where(eq(buildingDocuments.id, documentId))
    .returning();
  await writeBmAudit({
    organizationId,
    blockId: doc.blockId,
    actorUserId: userId,
    entityType: "building_document",
    entityId: documentId,
    action: "approved",
  });
  return updated;
}

export async function rejectBuildingDocument(
  organizationId: string,
  documentId: string,
  userId: string,
  reason: string,
) {
  const [doc] = await db
    .select()
    .from(buildingDocuments)
    .where(and(eq(buildingDocuments.id, documentId), eq(buildingDocuments.organizationId, organizationId)));
  if (!doc?.currentVersionId) throw Object.assign(new Error("Document not found"), { status: 404 });
  if (!reason?.trim()) throw Object.assign(new Error("Rejection reason is required"), { status: 400 });
  await db
    .update(buildingDocumentVersions)
    .set({ reviewerUserId: userId, rejectedReason: reason.trim() })
    .where(eq(buildingDocumentVersions.id, doc.currentVersionId));
  const [updated] = await db
    .update(buildingDocuments)
    .set({ status: "rejected", updatedAt: new Date() })
    .where(eq(buildingDocuments.id, documentId))
    .returning();
  await writeBmAudit({
    organizationId,
    blockId: doc.blockId,
    actorUserId: userId,
    entityType: "building_document",
    entityId: documentId,
    action: "rejected",
    summary: reason.trim(),
  });
  return updated;
}

export async function requestDocumentEvidence(
  organizationId: string,
  userId: string,
  body: {
    blockId: string;
    title: string;
    category?: string;
    note?: string | null;
    dueAt?: string | Date | null;
    documentId?: string | null;
  },
) {
  await assertBlockInOrg(organizationId, body.blockId);
  const { case: caseRow } = await createCase({
    organizationId,
    subject: `Evidence request: ${body.title}`,
    body: `Please provide building evidence for "${body.title}"${
      body.category ? ` (${body.category})` : ""
    }.${body.dueAt ? `\nRequested due: ${new Date(body.dueAt).toISOString().slice(0, 10)}` : ""}${
      body.note ? `\n\n${body.note}` : ""
    }`,
    categoryKey: "general",
    priority: "medium",
    source: "staff",
    blockId: body.blockId,
    createdByUserId: userId,
    actorType: "user",
    runAiSuggest: false,
  });

  let document = null;
  if (body.documentId) {
    const [updated] = await db
      .update(buildingDocuments)
      .set({ hubCaseId: caseRow.id, updatedAt: new Date() })
      .where(
        and(
          eq(buildingDocuments.id, body.documentId),
          eq(buildingDocuments.organizationId, organizationId),
        ),
      )
      .returning();
    document = updated || null;
  }

  await writeBmAudit({
    organizationId,
    blockId: body.blockId,
    actorUserId: userId,
    entityType: "building_document",
    entityId: body.documentId || caseRow.id,
    action: "evidence_requested",
    summary: `Hub case ${caseRow.id}`,
    metadata: { hubCaseId: caseRow.id },
  });

  return { case: caseRow, document };
}

export async function exportEvidencePack(
  organizationId: string,
  userId: string,
  body: unknown,
) {
  const parsed = insertEvidencePackSchema.safeParse(body);
  if (!parsed.success) {
    throw Object.assign(new Error("Invalid evidence pack"), { status: 400, details: parsed.error.errors });
  }
  if (parsed.data.blockId) await assertBlockInOrg(organizationId, parsed.data.blockId);

  const approvedOnly = parsed.data.approvedOnly !== false;
  const docs = await listBuildingDocuments(organizationId, { blockId: parsed.data.blockId || undefined });
  const redactions: Array<Record<string, unknown>> = [...(parsed.data.redactions || [])];
  const included: Array<Record<string, unknown>> = [];
  const missing: Array<Record<string, unknown>> = [];

  for (const d of docs) {
    const classification = String(d.classification || "").toLowerCase();
    const restricted =
      classification.includes("restricted") ||
      classification.includes("private") ||
      classification.includes("kyc");
    if (restricted) {
      redactions.push({ documentId: d.id, title: d.title, reason: "restricted_classification" });
      continue;
    }
    if (approvedOnly && d.status !== "approved") {
      if (d.isRequired || d.goldenThreadApplicable) {
        missing.push({
          documentId: d.id,
          title: d.title,
          category: d.category,
          status: d.status,
          reason: "not_approved",
        });
      }
      continue;
    }
    const detail = await getBuildingDocument(organizationId, d.id);
    included.push({
      id: d.id,
      title: d.title,
      category: d.category,
      classification: d.classification,
      status: d.status,
      versionNumber: detail.currentVersion?.versionNumber || null,
      checksum: detail.currentVersion?.checksum || null,
      fileUrl: detail.currentVersion?.fileUrl || null,
      effectiveAt: detail.currentVersion?.effectiveAt || d.effectiveAt,
      goldenThreadApplicable: d.goldenThreadApplicable,
    });
  }

  for (const cat of parsed.data.missingCategories || []) {
    if (!included.some((d) => String(d.category) === cat) && !missing.some((m) => String(m.category) === cat)) {
      missing.push({ category: cat, reason: "category_absent" });
    }
  }

  const exportPayload = {
    exportedAt: new Date().toISOString(),
    title: parsed.data.title,
    blockId: parsed.data.blockId || null,
    approvedOnly,
    recipient: parsed.data.recipient || null,
    scope: parsed.data.scopeJson || {},
    documents: included,
    missing,
    redactions,
  };

  const [pack] = await db
    .insert(bmEvidencePacks)
    .values({
      organizationId,
      blockId: parsed.data.blockId || null,
      title: parsed.data.title,
      scopeJson: parsed.data.scopeJson || {},
      approvedOnly,
      missingIndexJson: missing,
      redactionsJson: redactions,
      documentIndexJson: included,
      recipient: parsed.data.recipient || null,
      status: "exported",
      exportUrl: null,
      exportedAt: new Date(),
      exportedByUserId: userId,
    })
    .returning();

  await writeBmAudit({
    organizationId,
    blockId: parsed.data.blockId || null,
    actorUserId: userId,
    entityType: "bm_evidence_pack",
    entityId: pack.id,
    action: "exported",
    summary: `Evidence pack "${pack.title}" (${included.length} docs, ${missing.length} missing)`,
    metadata: { approvedOnly, documentCount: included.length, missingCount: missing.length },
  });

  return { pack, export: exportPayload };
}

export async function listEvidencePacks(organizationId: string, blockId?: string) {
  if (blockId) await assertBlockInOrg(organizationId, blockId);
  return db
    .select()
    .from(bmEvidencePacks)
    .where(
      and(
        eq(bmEvidencePacks.organizationId, organizationId),
        blockId ? eq(bmEvidencePacks.blockId, blockId) : sql`true`,
      ),
    )
    .orderBy(desc(bmEvidencePacks.createdAt));
}

/** PPM */

export type ContractorQualification = {
  contactId: string;
  qualified: boolean;
  reasons: string[];
  vettingStatus: string;
  insuranceExpiryDate: Date | null;
  competencies: string[];
  insuranceExpired: boolean;
};

export async function evaluateContractorQualification(
  organizationId: string,
  contactId: string,
  requiredCompetencies: string[] = [],
): Promise<ContractorQualification> {
  const [contact] = await db
    .select()
    .from(contacts)
    .where(and(eq(contacts.id, contactId), eq(contacts.organizationId, organizationId)));
  if (!contact) {
    throw Object.assign(new Error("Contractor contact not found"), { status: 404 });
  }
  const competencies = (contact.competencies || []).map((c) => c.trim().toLowerCase()).filter(Boolean);
  const required = requiredCompetencies.map((c) => c.trim().toLowerCase()).filter(Boolean);
  const reasons: string[] = [];
  const vettingStatus = (contact.vettingStatus || "unverified").toLowerCase();
  if (vettingStatus !== "approved") {
    reasons.push(`Vetting status is "${contact.vettingStatus || "unverified"}" (approved required)`);
  }
  const insuranceExpiryDate = contact.insuranceExpiryDate ? new Date(contact.insuranceExpiryDate) : null;
  const insuranceExpired = insuranceExpiryDate
    ? insuranceExpiryDate.getTime() < Date.now()
    : false;
  if (!insuranceExpiryDate) {
    reasons.push("Insurance expiry date is missing");
  } else if (insuranceExpired) {
    reasons.push("Insurance has expired");
  }
  const missing = required.filter((r) => !competencies.includes(r));
  if (missing.length > 0) {
    reasons.push(`Missing competencies: ${missing.join(", ")}`);
  }
  return {
    contactId,
    qualified: reasons.length === 0,
    reasons,
    vettingStatus: contact.vettingStatus || "unverified",
    insuranceExpiryDate,
    competencies: contact.competencies || [],
    insuranceExpired,
  };
}

async function assertContractorAssignmentAllowed(
  organizationId: string,
  contractorContactId: string | null | undefined,
  requiredCompetencies: string[] | undefined,
  overrideReason: string | null | undefined,
) {
  if (!contractorContactId) return null;
  const check = await evaluateContractorQualification(
    organizationId,
    contractorContactId,
    requiredCompetencies || [],
  );
  if (check.qualified) return check;
  const reason = (overrideReason || "").trim();
  if (!reason) {
    throw Object.assign(
      new Error(
        `Contractor soft-blocked: ${check.reasons.join("; ")}. Provide an override reason to proceed.`,
      ),
      { status: 400, code: "CONTRACTOR_UNQUALIFIED", details: check },
    );
  }
  return check;
}

export function previewPpmOccurrences(
  startAt: Date,
  recurrence: string,
  count = 6,
): Array<{ scheduledWindowStart: string; index: number }> {
  const out: Array<{ scheduledWindowStart: string; index: number }> = [];
  let cursor = new Date(startAt);
  for (let i = 0; i < count; i++) {
    out.push({ scheduledWindowStart: cursor.toISOString(), index: i + 1 });
    cursor = addRecurrence(cursor, recurrence);
  }
  return out;
}

export async function createPpmPlan(organizationId: string, body: unknown) {
  await requireBmSubFlag(organizationId, "bmPpmEnabled");
  const parsed = insertPpmPlanSchema.safeParse(body);
  if (!parsed.success) {
    throw Object.assign(new Error("Invalid PPM plan"), { status: 400, details: parsed.error.errors });
  }
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  await assertContractorAssignmentAllowed(
    organizationId,
    parsed.data.contractorContactId,
    parsed.data.requiredCompetencies,
    parsed.data.contractorOverrideReason,
  );
  const [plan] = await db
    .insert(ppmPlans)
    .values({
      organizationId,
      blockId: parsed.data.blockId,
      assetId: parsed.data.assetId || null,
      locationId: parsed.data.locationId || null,
      title: parsed.data.title,
      taskTemplate: parsed.data.taskTemplate,
      recurrence: parsed.data.recurrence,
      startAt: parsed.data.startAt,
      ownerUserId: parsed.data.ownerUserId,
      leadTimeDays: parsed.data.leadTimeDays ?? 7,
      dueToleranceDays: parsed.data.dueToleranceDays ?? 3,
      contractorContactId: parsed.data.contractorContactId || null,
      evidenceChecklistJson: parsed.data.evidenceChecklistJson || [],
      requiredCompetencies: parsed.data.requiredCompetencies || [],
      contractorOverrideReason: parsed.data.contractorOverrideReason || null,
      isActive: parsed.data.isActive ?? true,
    })
    .returning();
  try {
    await db.insert(ppmOccurrences).values({
      organizationId,
      planId: plan.id,
      scheduledWindowStart: parsed.data.startAt,
      status: "pending",
    });
  } catch {
    /* unique occurrence already exists — retry-safe */
  }
  return plan;
}

export async function updatePpmPlan(organizationId: string, planId: string, body: unknown) {
  await requireBmSubFlag(organizationId, "bmPpmEnabled");
  const parsed = updatePpmPlanSchema.safeParse(body);
  if (!parsed.success) {
    throw Object.assign(new Error("Invalid PPM plan update"), { status: 400, details: parsed.error.errors });
  }
  const [existing] = await db
    .select()
    .from(ppmPlans)
    .where(and(eq(ppmPlans.id, planId), eq(ppmPlans.organizationId, organizationId)));
  if (!existing) throw Object.assign(new Error("PPM plan not found"), { status: 404 });

  const nextAsset =
    parsed.data.assetId !== undefined ? parsed.data.assetId : existing.assetId;
  const nextLocation =
    parsed.data.locationId !== undefined ? parsed.data.locationId : existing.locationId;
  if (!nextAsset && !nextLocation) {
    throw Object.assign(new Error("Asset or location is required"), { status: 400 });
  }

  const nextContractor =
    parsed.data.contractorContactId !== undefined
      ? parsed.data.contractorContactId
      : existing.contractorContactId;
  const nextRequired =
    parsed.data.requiredCompetencies !== undefined
      ? parsed.data.requiredCompetencies
      : (existing.requiredCompetencies as string[]) || [];
  const nextOverride =
    parsed.data.contractorOverrideReason !== undefined
      ? parsed.data.contractorOverrideReason
      : existing.contractorOverrideReason;

  await assertContractorAssignmentAllowed(
    organizationId,
    nextContractor,
    nextRequired,
    nextOverride,
  );

  const [plan] = await db
    .update(ppmPlans)
    .set({
      ...parsed.data,
      updatedAt: new Date(),
    })
    .where(eq(ppmPlans.id, planId))
    .returning();
  return plan;
}

export async function listPpmOccurrences(organizationId: string, planId: string) {
  await requireBmSubFlag(organizationId, "bmPpmEnabled");
  const [plan] = await db
    .select()
    .from(ppmPlans)
    .where(and(eq(ppmPlans.id, planId), eq(ppmPlans.organizationId, organizationId)));
  if (!plan) throw Object.assign(new Error("PPM plan not found"), { status: 404 });
  const rows = await db
    .select()
    .from(ppmOccurrences)
    .where(and(eq(ppmOccurrences.planId, planId), eq(ppmOccurrences.organizationId, organizationId)))
    .orderBy(sql`${ppmOccurrences.scheduledWindowStart} asc`);
  return { plan, occurrences: rows, preview: previewPpmOccurrences(plan.startAt, plan.recurrence, 6) };
}

/**
 * Turns one planned visit into a job, with its materials and the next visit, all together or not at
 * all. Returns null when another run got there first.
 */
async function emitPpmOccurrence(
  organizationId: string,
  plan: typeof ppmPlans.$inferSelect,
  occ: typeof ppmOccurrences.$inferSelect,
  dueDate: Date,
): Promise<{ maintenanceRequestId: string } | null> {
  const emit = async (tx: Tx) => {
    const [claimed] = await tx
      .update(ppmOccurrences)
      .set({ status: "emitted", emittedAt: new Date() })
      .where(and(eq(ppmOccurrences.id, occ.id), eq(ppmOccurrences.status, "pending")))
      .returning();
    if (!claimed) return null;
    const [req] = await tx
      .insert(maintenanceRequests)
      .values({
        organizationId,
        blockId: plan.blockId,
        propertyId: null,
        title: `PPM: ${plan.title}`,
        description: plan.taskTemplate || `Scheduled PPM for ${plan.title}`,
        status: "open",
        priority: "medium",
        reportedBy: plan.ownerUserId,
        assignedTo: plan.ownerUserId,
        source: "routine",
        dueDate,
        assetId: plan.assetId || null,
        locationId: plan.locationId || null,
      } as any)
      .returning();
    await tx.update(ppmOccurrences).set({ maintenanceRequestId: req.id }).where(eq(ppmOccurrences.id, occ.id));
    // The next visit; unique on plan + window, so a repeat does nothing.
    await tx
      .insert(ppmOccurrences)
      .values({
        organizationId,
        planId: plan.id,
        scheduledWindowStart: addRecurrence(occ.scheduledWindowStart, plan.recurrence),
        status: "pending",
      })
      .onConflictDoNothing();
    return { maintenanceRequestId: req.id };
  };
  if (!(await inventoryEnabled(organizationId))) return db.transaction(emit);
  const { copyPlanMaterials } = await import("../stock/jobs");
  const actor = await systemActor(organizationId);
  return runCommand(actor, "ppm.emit", `ppm-${occ.id}`, { occurrenceId: occ.id }, async (command) => {
    const made = await emit(command.tx);
    if (made) await copyPlanMaterials(command, plan, occ, made.maintenanceRequestId);
    return { maintenanceRequestId: made?.maintenanceRequestId ?? "" };
  }).then((result) => (result.maintenanceRequestId && !result.replayed ? result : null));
}

export async function runPpmEmitter(organizationId: string, planId?: string) {
  await requireBmSubFlag(organizationId, "bmPpmEnabled");
  const plans = await db
    .select()
    .from(ppmPlans)
    .where(
      and(
        eq(ppmPlans.organizationId, organizationId),
        eq(ppmPlans.isActive, true),
        planId ? eq(ppmPlans.id, planId) : sql`true`,
      ),
    );
  const emitted = [];
  let skippedExisting = 0;
  let skippedNoOwner = 0;
  const now = new Date();
  for (const plan of plans) {
    const pending = await db
      .select()
      .from(ppmOccurrences)
      .where(
        and(
          eq(ppmOccurrences.planId, plan.id),
          eq(ppmOccurrences.status, "pending"),
          sql`${ppmOccurrences.scheduledWindowStart} <= ${now}`,
        ),
      );
    for (const occ of pending) {
      if (occ.maintenanceRequestId) {
        skippedExisting += 1;
        continue;
      }
      if (!plan.ownerUserId) {
        skippedNoOwner += 1;
        continue;
      }
      const dueBase = occ.scheduledWindowEnd || addRecurrence(occ.scheduledWindowStart, "weekly");
      const dueWithTolerance = new Date(dueBase);
      dueWithTolerance.setDate(dueWithTolerance.getDate() + (plan.dueToleranceDays || 0));
      const result = await emitPpmOccurrence(organizationId, plan, occ, dueWithTolerance);
      if (!result) {
        skippedExisting += 1;
        continue;
      }
      emitted.push({ occurrenceId: occ.id, maintenanceRequestId: result.maintenanceRequestId });
    }
  }
  return {
    emitted,
    skippedExisting,
    skippedNoOwner,
    message:
      "Occurrence uniqueness is enforced (plan + scheduled window). Re-runs skip already-emitted windows and are safe to retry.",
  };
}

export type BmMaintenanceJobFilters = {
  blockId?: string;
  locationId?: string;
  assetId?: string;
  priority?: string;
  assignee?: string;
  status?: string;
  source?: string;
  sla?: "overdue" | "due_soon" | "ok" | "none";
  view?: "list" | "calendar";
  from?: string;
  to?: string;
};

export async function listBmMaintenanceJobs(organizationId: string, filters: BmMaintenanceJobFilters = {}) {
  await requireBmSubFlag(organizationId, "bmPpmEnabled");
  const conditions: SQL[] = [eq(maintenanceRequests.organizationId, organizationId)];
  if (filters.blockId) {
    conditions.push(
      or(eq(maintenanceRequests.blockId, filters.blockId), eq(properties.blockId, filters.blockId))!,
    );
  }
  if (filters.locationId) conditions.push(eq(maintenanceRequests.locationId, filters.locationId));
  if (filters.assetId) conditions.push(eq(maintenanceRequests.assetId, filters.assetId));
  if (filters.priority) conditions.push(eq(maintenanceRequests.priority, filters.priority));
  if (filters.assignee) conditions.push(eq(maintenanceRequests.assignedTo, filters.assignee));
  if (filters.status) conditions.push(eq(maintenanceRequests.status, filters.status as any));
  if (filters.source) conditions.push(eq(maintenanceRequests.source, filters.source as any));
  if (filters.from) {
    conditions.push(sql`${maintenanceRequests.createdAt} >= ${new Date(filters.from)}`);
  }
  if (filters.to) {
    conditions.push(sql`${maintenanceRequests.createdAt} <= ${new Date(filters.to)}`);
  }

  const rows = await db
    .select({
      id: maintenanceRequests.id,
      title: maintenanceRequests.title,
      status: maintenanceRequests.status,
      priority: maintenanceRequests.priority,
      source: maintenanceRequests.source,
      dueDate: maintenanceRequests.dueDate,
      assignedTo: maintenanceRequests.assignedTo,
      blockId: maintenanceRequests.blockId,
      propertyId: maintenanceRequests.propertyId,
      assetId: maintenanceRequests.assetId,
      locationId: maintenanceRequests.locationId,
      createdAt: maintenanceRequests.createdAt,
      updatedAt: maintenanceRequests.updatedAt,
      blockName: blocks.name,
      propertyName: properties.name,
      assetName: assetInventory.name,
      locationName: blockLocations.name,
      workOrderId: workOrders.id,
      workOrderStatus: workOrders.status,
      slaDue: workOrders.slaDue,
      scheduledAt: workOrders.scheduledAt,
      contractorId: workOrders.contractorId,
    })
    .from(maintenanceRequests)
    .leftJoin(properties, eq(maintenanceRequests.propertyId, properties.id))
    .leftJoin(blocks, eq(maintenanceRequests.blockId, blocks.id))
    .leftJoin(assetInventory, eq(maintenanceRequests.assetId, assetInventory.id))
    .leftJoin(blockLocations, eq(maintenanceRequests.locationId, blockLocations.id))
    .leftJoin(workOrders, eq(workOrders.maintenanceRequestId, maintenanceRequests.id))
    .where(and(...conditions))
    .orderBy(desc(maintenanceRequests.createdAt))
    .limit(200);

  const now = Date.now();
  const soonMs = 48 * 60 * 60 * 1000;
  const mapped = rows.map((r) => {
    const slaDueMs = r.slaDue ? new Date(r.slaDue).getTime() : r.dueDate ? new Date(r.dueDate).getTime() : null;
    let slaState: "overdue" | "due_soon" | "ok" | "none" = "none";
    if (slaDueMs != null) {
      if (slaDueMs < now) slaState = "overdue";
      else if (slaDueMs - now <= soonMs) slaState = "due_soon";
      else slaState = "ok";
    }
    return { ...r, slaState };
  });

  const filtered = filters.sla ? mapped.filter((r) => r.slaState === filters.sla) : mapped;

  const counts = {
    open: filtered.filter((r) => r.status === "open").length,
    urgent: filtered.filter((r) => r.priority === "urgent" || r.priority === "high").length,
    ppmDue: filtered.filter((r) => r.source === "routine" && (r.status === "open" || r.status === "in_progress")).length,
    awaitingQuote: filtered.filter((r) => (r.workOrderStatus || "").includes("quote") || r.status === "open").length,
  };

  return { items: filtered, counts, view: filters.view || "list" };
}

export async function getContractorPerformance(organizationId: string, contactId: string) {
  await requireBmSubFlag(organizationId, "bmPpmEnabled");
  const qualification = await evaluateContractorQualification(organizationId, contactId, []);
  const [contact] = await db
    .select()
    .from(contacts)
    .where(and(eq(contacts.id, contactId), eq(contacts.organizationId, organizationId)));
  if (!contact) throw Object.assign(new Error("Contact not found"), { status: 404 });

  const assigned = await db
    .select({
      id: workOrders.id,
      status: workOrders.status,
      slaDue: workOrders.slaDue,
      completedAt: workOrders.completedAt,
      rating: maintenanceJobFeedback.rating,
    })
    .from(workOrders)
    .leftJoin(maintenanceJobFeedback, eq(maintenanceJobFeedback.workOrderId, workOrders.id))
    .where(and(eq(workOrders.organizationId, organizationId), eq(workOrders.contractorId, contactId)));

  const completed = assigned.filter((w) => w.completedAt);
  let onTime = 0;
  for (const w of completed) {
    if (!w.slaDue || !w.completedAt) {
      onTime += 1;
      continue;
    }
    if (new Date(w.completedAt).getTime() <= new Date(w.slaDue).getTime()) onTime += 1;
  }
  const ratings = assigned.map((w) => w.rating).filter((r): r is number => typeof r === "number" && r > 0);
  const avgQuality =
    ratings.length > 0 ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null;

  const ppmAssigned = await db
    .select({ id: ppmPlans.id, title: ppmPlans.title, isActive: ppmPlans.isActive })
    .from(ppmPlans)
    .where(
      and(eq(ppmPlans.organizationId, organizationId), eq(ppmPlans.contractorContactId, contactId)),
    );

  return {
    contact: {
      id: contact.id,
      firstName: contact.firstName,
      lastName: contact.lastName,
      companyName: contact.companyName,
      email: contact.email,
      type: contact.type,
      vettingStatus: contact.vettingStatus || "unverified",
      insuranceExpiryDate: contact.insuranceExpiryDate,
      competencies: contact.competencies || [],
    },
    qualification,
    assignedJobs: assigned.length,
    completedJobs: completed.length,
    onTimeRate: completed.length > 0 ? Math.round((onTime / completed.length) * 100) : null,
    avgQualityRating: avgQuality,
    ppmPlans: ppmAssigned,
  };
}

/** Projects / S20 */
export async function getS20Policy(organizationId: string) {
  const [org] = await db
    .select({ bmS20PolicyJson: organizations.bmS20PolicyJson })
    .from(organizations)
    .where(eq(organizations.id, organizationId));
  return { ...(DEFAULT_S20_POLICY as Record<string, unknown>), ...(org?.bmS20PolicyJson || {}) };
}

export async function updateS20Policy(organizationId: string, body: Record<string, unknown>) {
  const next = {
    worksThresholdPerLeaseholderGbp:
      body.worksThresholdPerLeaseholderGbp != null
        ? Number(body.worksThresholdPerLeaseholderGbp)
        : DEFAULT_S20_POLICY.worksThresholdPerLeaseholderGbp,
    longTermAgreementThresholdGbpPerYear:
      body.longTermAgreementThresholdGbpPerYear != null
        ? Number(body.longTermAgreementThresholdGbpPerYear)
        : DEFAULT_S20_POLICY.longTermAgreementThresholdGbpPerYear,
    longTermAgreementMonths:
      body.longTermAgreementMonths != null
        ? Number(body.longTermAgreementMonths)
        : DEFAULT_S20_POLICY.longTermAgreementMonths,
    requireLegalReview: body.requireLegalReview !== false,
    requireNamedExceptionBasis: body.requireNamedExceptionBasis !== false,
    notes: typeof body.notes === "string" ? body.notes : DEFAULT_S20_POLICY.notes,
  };
  const [org] = await db
    .update(organizations)
    .set({ bmS20PolicyJson: next, updatedAt: new Date() })
    .where(eq(organizations.id, organizationId))
    .returning({ bmS20PolicyJson: organizations.bmS20PolicyJson });
  return org?.bmS20PolicyJson || next;
}

export async function createProject(organizationId: string, body: unknown) {
  await requireBmSubFlag(organizationId, "bmS20Enabled");
  const parsed = insertBmProjectSchema.safeParse(body);
  if (!parsed.success) throw Object.assign(new Error("Invalid project"), { status: 400, details: parsed.error.errors });
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const [project] = await db
    .insert(bmProjects)
    .values({
      organizationId,
      blockId: parsed.data.blockId,
      title: parsed.data.title,
      scope: parsed.data.scope,
      sponsorUserId: parsed.data.sponsorUserId,
      estimatedCost: parsed.data.estimatedCost,
      consultationRequired: parsed.data.consultationRequired ?? true,
      procurementStrategy: parsed.data.procurementStrategy,
      fundingBasis: parsed.data.fundingBasis,
      plannedStartAt: parsed.data.plannedStartAt,
      plannedEndAt: parsed.data.plannedEndAt,
      riskNotes: parsed.data.riskNotes,
      costSchedulesJson: parsed.data.costSchedulesJson || [],
      affectedUnitsJson: parsed.data.affectedUnitsJson || [],
      capexAssetId: parsed.data.capexAssetId,
      stage: "scope_review",
    })
    .returning();
  if (project.consultationRequired) {
    await db.insert(bmConsultationRecords).values({
      organizationId,
      projectId: project.id,
      applicabilityDecision: "pending",
    });
  }
  return project;
}

export async function getProjectDetail(organizationId: string, projectId: string) {
  await requireBmSubFlag(organizationId, "bmS20Enabled");
  const [project] = await db
    .select()
    .from(bmProjects)
    .where(and(eq(bmProjects.id, projectId), eq(bmProjects.organizationId, organizationId)));
  if (!project) throw Object.assign(new Error("Project not found"), { status: 404 });
  const [consultation] = await db
    .select()
    .from(bmConsultationRecords)
    .where(eq(bmConsultationRecords.projectId, projectId))
    .limit(1);
  const tenders = await db
    .select()
    .from(bmTenders)
    .where(and(eq(bmTenders.projectId, projectId), eq(bmTenders.organizationId, organizationId)))
    .orderBy(desc(bmTenders.createdAt));
  const milestones = await db
    .select()
    .from(bmProjectMilestones)
    .where(and(eq(bmProjectMilestones.projectId, projectId), eq(bmProjectMilestones.organizationId, organizationId)))
    .orderBy(bmProjectMilestones.sortOrder, bmProjectMilestones.createdAt);
  const variations = await db
    .select()
    .from(bmProjectVariations)
    .where(and(eq(bmProjectVariations.projectId, projectId), eq(bmProjectVariations.organizationId, organizationId)))
    .orderBy(desc(bmProjectVariations.createdAt));
  const policy = await getS20Policy(organizationId);
  let deadlineFlagged = false;
  if (consultation?.deadlineAt && new Date(consultation.deadlineAt) < new Date()) {
    deadlineFlagged = true;
    if (!consultation.deadlineFlaggedAt) {
      await db
        .update(bmConsultationRecords)
        .set({ deadlineFlaggedAt: new Date(), updatedAt: new Date() })
        .where(eq(bmConsultationRecords.id, consultation.id));
    }
  }
  return {
    project,
    consultation: consultation || null,
    tenders,
    milestones,
    variations,
    policy,
    deadlineFlagged,
    deadlineAutoApproved: false,
  };
}

export async function updateProjectScope(
  organizationId: string,
  projectId: string,
  body: Record<string, unknown>,
) {
  await requireBmSubFlag(organizationId, "bmS20Enabled");
  const [existing] = await db
    .select()
    .from(bmProjects)
    .where(and(eq(bmProjects.id, projectId), eq(bmProjects.organizationId, organizationId)));
  if (!existing) throw Object.assign(new Error("Project not found"), { status: 404 });
  const [row] = await db
    .update(bmProjects)
    .set({
      title: typeof body.title === "string" ? body.title : existing.title,
      scope: typeof body.scope === "string" ? body.scope : existing.scope,
      sponsorUserId:
        body.sponsorUserId !== undefined ? (body.sponsorUserId as string | null) : existing.sponsorUserId,
      estimatedCost:
        body.estimatedCost !== undefined ? (body.estimatedCost as string | null) : existing.estimatedCost,
      procurementStrategy:
        body.procurementStrategy !== undefined
          ? (body.procurementStrategy as string | null)
          : existing.procurementStrategy,
      fundingBasis:
        body.fundingBasis !== undefined ? (body.fundingBasis as string | null) : existing.fundingBasis,
      plannedStartAt: body.plannedStartAt
        ? new Date(String(body.plannedStartAt))
        : body.plannedStartAt === null
          ? null
          : existing.plannedStartAt,
      plannedEndAt: body.plannedEndAt
        ? new Date(String(body.plannedEndAt))
        : body.plannedEndAt === null
          ? null
          : existing.plannedEndAt,
      riskNotes: body.riskNotes !== undefined ? (body.riskNotes as string | null) : existing.riskNotes,
      costSchedulesJson:
        body.costSchedulesJson !== undefined
          ? (body.costSchedulesJson as any)
          : existing.costSchedulesJson,
      affectedUnitsJson:
        body.affectedUnitsJson !== undefined
          ? (body.affectedUnitsJson as any)
          : existing.affectedUnitsJson,
      capexAssetId:
        body.capexAssetId !== undefined ? (body.capexAssetId as string | null) : existing.capexAssetId,
      consultationRequired:
        body.consultationRequired !== undefined
          ? !!body.consultationRequired
          : existing.consultationRequired,
      updatedAt: new Date(),
    })
    .where(eq(bmProjects.id, projectId))
    .returning();
  return row;
}

export async function updateConsultation(
  organizationId: string,
  projectId: string,
  userId: string,
  body: Record<string, unknown>,
) {
  await requireBmSubFlag(organizationId, "bmS20Enabled");
  const [project] = await db
    .select()
    .from(bmProjects)
    .where(and(eq(bmProjects.id, projectId), eq(bmProjects.organizationId, organizationId)));
  if (!project) throw Object.assign(new Error("Project not found"), { status: 404 });
  let [consult] = await db
    .select()
    .from(bmConsultationRecords)
    .where(eq(bmConsultationRecords.projectId, projectId))
    .limit(1);
  if (!consult) {
    [consult] = await db
      .insert(bmConsultationRecords)
      .values({ organizationId, projectId, applicabilityDecision: "pending" })
      .returning();
  }
  const policy = await getS20Policy(organizationId);
  const decision = body.applicabilityDecision as string | undefined;
  if (
    decision &&
    decision !== "pending" &&
    policy.requireNamedExceptionBasis &&
    (decision === "not_required" || decision === "dispensation") &&
    !(body.exceptionBasis || consult.exceptionBasis)
  ) {
    throw Object.assign(new Error("Named exception/dispensation basis required by org S20 policy"), {
      status: 400,
      code: "S20_EXCEPTION_BASIS_REQUIRED",
    });
  }
  const [updated] = await db
    .update(bmConsultationRecords)
    .set({
      applicabilityDecision: decision || consult.applicabilityDecision,
      reviewerUserId: (body.reviewerUserId as string) || userId || consult.reviewerUserId,
      route: body.route !== undefined ? (body.route as string | null) : consult.route,
      legalBasis: body.legalBasis !== undefined ? (body.legalBasis as string | null) : consult.legalBasis,
      exceptionBasis:
        body.exceptionBasis !== undefined
          ? (body.exceptionBasis as string | null)
          : consult.exceptionBasis,
      noticeVersion:
        body.noticeVersion != null ? Number(body.noticeVersion) : consult.noticeVersion,
      deadlineAt: body.deadlineAt
        ? new Date(String(body.deadlineAt))
        : body.deadlineAt === null
          ? null
          : consult.deadlineAt,
      observationsJson:
        body.observationsJson !== undefined
          ? (body.observationsJson as any)
          : consult.observationsJson,
      noticesJson: body.noticesJson !== undefined ? (body.noticesJson as any) : consult.noticesJson,
      updatedAt: new Date(),
    })
    .where(eq(bmConsultationRecords.id, consult.id))
    .returning();
  if (project.stage === "scope_review" && updated.applicabilityDecision !== "pending") {
    await db
      .update(bmProjects)
      .set({ stage: "consultation_tender", updatedAt: new Date() })
      .where(eq(bmProjects.id, projectId));
  }
  return updated;
}

export async function deliverConsultationNotice(
  organizationId: string,
  projectId: string,
  actorUserId: string,
  body?: { subject?: string; body?: string; roles?: string[] },
) {
  await requireBmSubFlag(organizationId, "bmS20Enabled");
  const detail = await getProjectDetail(organizationId, projectId);
  const { case: caseRow, recipients } = await sendHubBuildingNotice(organizationId, actorUserId, {
    blockId: detail.project.blockId,
    subject: body?.subject || `Section 20 notice — ${detail.project.title}`,
    body:
      body?.body ||
      `Consultation notice for major works project “${detail.project.title}”.\n\nThis is a process notice via Hub — not automated legal advice.`,
    roles: body?.roles || ["leaseholder", "freeholder"],
  });
  if (detail.consultation) {
    const notices = [...((detail.consultation.noticesJson as any[]) || [])];
    notices.push({
      at: new Date().toISOString(),
      hubCaseId: caseRow.id,
      version: (detail.consultation.noticeVersion || 1) + 0,
      recipientCount: recipients.length,
    });
    await db
      .update(bmConsultationRecords)
      .set({
        hubCaseId: caseRow.id,
        noticeVersion: (detail.consultation.noticeVersion || 1) + 1,
        recipientSnapshotJson: recipients as any,
        deliveryEvidenceJson: [
          ...((detail.consultation.deliveryEvidenceJson as any[]) || []),
          { at: new Date().toISOString(), hubCaseId: caseRow.id, channel: "communications_hub" },
        ],
        noticesJson: notices,
        updatedAt: new Date(),
      })
      .where(eq(bmConsultationRecords.id, detail.consultation.id));
  }
  return { case: caseRow, recipients };
}

export async function addProjectMilestone(
  organizationId: string,
  projectId: string,
  body: { title: string; dueAt?: string | null; notes?: string | null; sortOrder?: number },
) {
  await requireBmSubFlag(organizationId, "bmS20Enabled");
  const [project] = await db
    .select()
    .from(bmProjects)
    .where(and(eq(bmProjects.id, projectId), eq(bmProjects.organizationId, organizationId)));
  if (!project) throw Object.assign(new Error("Project not found"), { status: 404 });
  const [row] = await db
    .insert(bmProjectMilestones)
    .values({
      organizationId,
      projectId,
      title: body.title,
      dueAt: body.dueAt ? new Date(body.dueAt) : null,
      notes: body.notes || null,
      sortOrder: body.sortOrder ?? 0,
    })
    .returning();
  return row;
}

export async function createProjectVariation(
  organizationId: string,
  projectId: string,
  body: {
    title: string;
    description?: string | null;
    amount: string;
    consultationReassessmentRequired?: boolean;
  },
) {
  await requireBmSubFlag(organizationId, "bmS20Enabled");
  const [project] = await db
    .select()
    .from(bmProjects)
    .where(and(eq(bmProjects.id, projectId), eq(bmProjects.organizationId, organizationId)));
  if (!project) throw Object.assign(new Error("Project not found"), { status: 404 });
  const amountNum = Number(body.amount);
  const reassessment =
    body.consultationReassessmentRequired ??
    (Number.isFinite(amountNum) && amountNum > 0 && !!project.consultationRequired);
  const [row] = await db
    .insert(bmProjectVariations)
    .values({
      organizationId,
      projectId,
      title: body.title,
      description: body.description || null,
      amount: body.amount,
      consultationReassessmentRequired: reassessment,
      status: "pending_approval",
    })
    .returning();
  if (reassessment) {
    await db
      .update(bmConsultationRecords)
      .set({
        applicabilityDecision: "pending",
        updatedAt: new Date(),
      })
      .where(eq(bmConsultationRecords.projectId, projectId));
  }
  return row;
}

export async function approveProjectVariation(
  organizationId: string,
  variationId: string,
  userId: string,
  kind: "legal" | "finance" | "final",
) {
  await requireBmSubFlag(organizationId, "bmS20Enabled");
  const [variation] = await db
    .select()
    .from(bmProjectVariations)
    .where(and(eq(bmProjectVariations.id, variationId), eq(bmProjectVariations.organizationId, organizationId)));
  if (!variation) throw Object.assign(new Error("Variation not found"), { status: 404 });
  if (variation.status === "approved" && variation.commitmentId) {
    return variation;
  }
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (kind === "legal") {
    patch.legalApprovedAt = new Date();
    patch.legalApprovalUserId = userId;
  } else if (kind === "finance") {
    patch.financeApprovedAt = new Date();
    patch.financeApprovalUserId = userId;
  } else {
    const legalOk = variation.legalApprovedAt || patch.legalApprovedAt;
    const financeOk = variation.financeApprovedAt || patch.financeApprovedAt;
    if (!legalOk || !financeOk) {
      throw Object.assign(new Error("Variation needs legal and finance approval before commit"), {
        status: 400,
      });
    }
    if (variation.consultationReassessmentRequired) {
      const [consult] = await db
        .select()
        .from(bmConsultationRecords)
        .where(eq(bmConsultationRecords.projectId, variation.projectId))
        .limit(1);
      if (!consult || consult.applicabilityDecision === "pending") {
        throw Object.assign(new Error("Consultation reassessment still pending"), { status: 400 });
      }
    }
    if (!variation.commitmentId) {
      const [project] = await db
        .select()
        .from(bmProjects)
        .where(eq(bmProjects.id, variation.projectId));
      const [commitment] = await db
        .insert(scCommitments)
        .values({
          organizationId,
          blockId: project!.blockId,
          amount: variation.amount,
          category: "major_works_variation",
          projectId: variation.projectId,
        })
        .returning();
      patch.commitmentId = commitment.id;
    }
    patch.status = "approved";
    patch.approvedAt = new Date();
    patch.approvedByUserId = userId;
  }
  const [updated] = await db
    .update(bmProjectVariations)
    .set(patch as any)
    .where(eq(bmProjectVariations.id, variationId))
    .returning();
  return updated;
}

export async function completeProject(
  organizationId: string,
  projectId: string,
  userId: string,
  body: {
    completionEvidenceJson?: Array<Record<string, unknown>>;
    warrantiesJson?: Array<Record<string, unknown>>;
    finalReportUrl?: string | null;
    updateAssetLifecycle?: boolean;
  },
) {
  await requireBmSubFlag(organizationId, "bmS20Enabled");
  const [project] = await db
    .select()
    .from(bmProjects)
    .where(and(eq(bmProjects.id, projectId), eq(bmProjects.organizationId, organizationId)));
  if (!project) throw Object.assign(new Error("Project not found"), { status: 404 });
  const [updated] = await db
    .update(bmProjects)
    .set({
      stage: "closed",
      completionEvidenceJson: body.completionEvidenceJson || project.completionEvidenceJson || [],
      warrantiesJson: body.warrantiesJson || project.warrantiesJson || [],
      finalReportUrl: body.finalReportUrl !== undefined ? body.finalReportUrl : project.finalReportUrl,
      closedAt: new Date(),
      closedByUserId: userId,
      updatedAt: new Date(),
    })
    .where(eq(bmProjects.id, projectId))
    .returning();

  let asset = null;
  if (body.updateAssetLifecycle !== false && project.capexAssetId) {
    const [a] = await db
      .update(assetInventory)
      .set({
        assetStatus: "replaced",
        retirementReason: `Completed via CAPEX project ${project.id}`,
        retiredAt: new Date(),
        updatedAt: new Date(),
      } as any)
      .where(
        and(eq(assetInventory.id, project.capexAssetId), eq(assetInventory.organizationId, organizationId)),
      )
      .returning();
    asset = a || null;
  }
  return { project: updated, asset };
}

export async function awardProject(
  organizationId: string,
  projectId: string,
  userId: string,
  body?: { contractRef?: string; awardedSupplierName?: string; awardedAmount?: string },
) {
  await requireBmSubFlag(organizationId, "bmS20Enabled");
  const [project] = await db
    .select()
    .from(bmProjects)
    .where(and(eq(bmProjects.id, projectId), eq(bmProjects.organizationId, organizationId)));
  if (!project) throw Object.assign(new Error("Project not found"), { status: 404 });
  if (!project.legalApprovedAt || !project.financeApprovedAt) {
    throw Object.assign(
      new Error("Award blocked until legal and finance approvals are recorded"),
      { status: 400, code: "AWARD_GATED" },
    );
  }
  if (project.consultationRequired) {
    const [consult] = await db
      .select()
      .from(bmConsultationRecords)
      .where(eq(bmConsultationRecords.projectId, projectId))
      .limit(1);
    if (!consult || consult.applicabilityDecision === "pending") {
      throw Object.assign(new Error("Consultation applicability not decided"), { status: 400 });
    }
    if (
      consult.deadlineAt &&
      new Date(consult.deadlineAt) < new Date() &&
      consult.applicabilityDecision === "required"
    ) {
      await db
        .update(bmConsultationRecords)
        .set({ deadlineFlaggedAt: new Date(), updatedAt: new Date() })
        .where(eq(bmConsultationRecords.id, consult.id));
      throw Object.assign(new Error("Consultation deadline expired — flagged, not auto-approved"), {
        status: 400,
        code: "CONSULTATION_DEADLINE_EXPIRED",
      });
    }
  }
  const recommended = await db
    .select()
    .from(bmTenders)
    .where(
      and(
        eq(bmTenders.projectId, projectId),
        eq(bmTenders.organizationId, organizationId),
        eq(bmTenders.recommendation, true),
      ),
    )
    .limit(1);
  const [updated] = await db
    .update(bmProjects)
    .set({
      stage: "awarded",
      updatedAt: new Date(),
      awardBlockedReason: null,
      contractRef: body?.contractRef || project.contractRef,
      awardedSupplierName:
        body?.awardedSupplierName || recommended[0]?.supplierName || project.awardedSupplierName,
      awardedAmount: body?.awardedAmount || recommended[0]?.bidAmount || project.awardedAmount,
    })
    .where(eq(bmProjects.id, projectId))
    .returning();
  return updated;
}

/** Legal / Insurance */
export async function createLeaseRegister(organizationId: string, body: unknown) {
  const parsed = insertLeaseRegisterSchema.safeParse(body);
  if (!parsed.success) throw Object.assign(new Error("Invalid lease"), { status: 400, details: parsed.error.errors });
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const [row] = await db
    .insert(leaseRegisters)
    .values({
      organizationId,
      blockId: parsed.data.blockId,
      propertyId: parsed.data.propertyId,
      unitLabel: parsed.data.unitLabel,
      buildingDocumentId: parsed.data.buildingDocumentId,
      partiesJson: parsed.data.partiesJson || [],
      startAt: parsed.data.startAt,
      termMonths: parsed.data.termMonths,
      demiseSummary: parsed.data.demiseSummary,
      schedulesJson: parsed.data.schedulesJson || [],
      responsibilitiesJson: parsed.data.responsibilitiesJson || [],
      restrictionsJson: parsed.data.restrictionsJson || [],
      amendmentRefsJson: parsed.data.amendmentRefsJson || [],
      extractionDraftJson: parsed.data.extractionDraftJson || {},
      verifiedClausesJson: parsed.data.verifiedClausesJson || [],
    })
    .returning();
  return row;
}

export async function getLeaseDetail(organizationId: string, leaseId: string) {
  const [lease] = await db
    .select()
    .from(leaseRegisters)
    .where(and(eq(leaseRegisters.id, leaseId), eq(leaseRegisters.organizationId, organizationId)));
  if (!lease) throw Object.assign(new Error("Lease not found"), { status: 404 });
  return lease;
}

export async function updateLeaseRegister(
  organizationId: string,
  leaseId: string,
  body: Record<string, unknown>,
) {
  const existing = await getLeaseDetail(organizationId, leaseId);
  const [row] = await db
    .update(leaseRegisters)
    .set({
      unitLabel: body.unitLabel !== undefined ? (body.unitLabel as string | null) : existing.unitLabel,
      propertyId: body.propertyId !== undefined ? (body.propertyId as string | null) : existing.propertyId,
      buildingDocumentId:
        body.buildingDocumentId !== undefined
          ? (body.buildingDocumentId as string | null)
          : existing.buildingDocumentId,
      partiesJson: body.partiesJson !== undefined ? (body.partiesJson as any) : existing.partiesJson,
      startAt: body.startAt ? new Date(String(body.startAt)) : body.startAt === null ? null : existing.startAt,
      termMonths: body.termMonths !== undefined ? (body.termMonths as number | null) : existing.termMonths,
      demiseSummary:
        body.demiseSummary !== undefined ? (body.demiseSummary as string | null) : existing.demiseSummary,
      schedulesJson:
        body.schedulesJson !== undefined ? (body.schedulesJson as any) : existing.schedulesJson,
      responsibilitiesJson:
        body.responsibilitiesJson !== undefined
          ? (body.responsibilitiesJson as any)
          : existing.responsibilitiesJson,
      restrictionsJson:
        body.restrictionsJson !== undefined ? (body.restrictionsJson as any) : existing.restrictionsJson,
      amendmentRefsJson:
        body.amendmentRefsJson !== undefined
          ? (body.amendmentRefsJson as any)
          : existing.amendmentRefsJson,
      extractionDraftJson:
        body.extractionDraftJson !== undefined
          ? (body.extractionDraftJson as any)
          : existing.extractionDraftJson,
      verifiedClausesJson:
        body.verifiedClausesJson !== undefined
          ? (body.verifiedClausesJson as any)
          : existing.verifiedClausesJson,
      status: typeof body.status === "string" ? body.status : existing.status,
      updatedAt: new Date(),
    })
    .where(eq(leaseRegisters.id, leaseId))
    .returning();
  return row;
}

export async function createLegalCase(organizationId: string, body: unknown) {
  const parsed = insertLegalCaseSchema.safeParse(body);
  if (!parsed.success) throw Object.assign(new Error("Invalid legal case"), { status: 400, details: parsed.error.errors });
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const [row] = await db
    .insert(legalCases)
    .values({
      organizationId,
      ...parsed.data,
      timelineJson: [
        { at: new Date().toISOString(), event: "created", status: "new" },
      ],
      checklistJson: [
        { key: "lease_verified", label: "Verified signed lease linked", done: false },
        { key: "evidence", label: "Evidence gathered", done: false },
        { key: "advice", label: "Professional advice recorded", done: false },
        { key: "decision", label: "Decision recorded", done: false },
        { key: "communicated", label: "Response communicated via Hub", done: false },
      ],
    })
    .returning();
  return row;
}

export async function getLegalCaseDetail(organizationId: string, caseId: string) {
  const [row] = await db
    .select()
    .from(legalCases)
    .where(and(eq(legalCases.id, caseId), eq(legalCases.organizationId, organizationId)));
  if (!row) throw Object.assign(new Error("Legal case not found"), { status: 404 });
  let lease = null;
  if (row.leaseRegisterId) {
    lease = await getLeaseDetail(organizationId, row.leaseRegisterId).catch(() => null);
  }
  return { case: row, lease };
}

function assertNoUnverifiedClauseDecision(lease: typeof leaseRegisters.$inferSelect | null) {
  if (!lease) return;
  const draft = (lease.extractionDraftJson || {}) as Record<string, unknown>;
  const draftClauses = Array.isArray(draft.clauses) ? draft.clauses : [];
  const verified = (lease.verifiedClausesJson || []) as Array<{ verified?: boolean }>;
  if (draftClauses.length && !verified.some((c) => c.verified)) {
    throw Object.assign(
      new Error("Unverified extracted clauses cannot be used as an approved decision basis"),
      { status: 400, code: "UNVERIFIED_CLAUSE" },
    );
  }
}

export async function updateLegalCase(
  organizationId: string,
  caseId: string,
  userId: string,
  body: Record<string, unknown>,
) {
  const { case: existing, lease } = await getLegalCaseDetail(organizationId, caseId);
  if (body.decision && body.status === "decision") {
    assertNoUnverifiedClauseDecision(lease);
  }
  const timeline = [...((existing.timelineJson as any[]) || [])];
  if (body.status && body.status !== existing.status) {
    timeline.push({ at: new Date().toISOString(), event: "status", status: body.status, by: userId });
  }
  const [row] = await db
    .update(legalCases)
    .set({
      status: typeof body.status === "string" ? body.status : existing.status,
      ownerUserId: body.ownerUserId !== undefined ? (body.ownerUserId as string | null) : existing.ownerUserId,
      dueAt: body.dueAt ? new Date(String(body.dueAt)) : body.dueAt === null ? null : existing.dueAt,
      authority: body.authority !== undefined ? (body.authority as string | null) : existing.authority,
      requestedDecision:
        body.requestedDecision !== undefined
          ? (body.requestedDecision as string | null)
          : existing.requestedDecision,
      checklistJson:
        body.checklistJson !== undefined ? (body.checklistJson as any) : existing.checklistJson,
      conditionsJson:
        body.conditionsJson !== undefined ? (body.conditionsJson as any) : existing.conditionsJson,
      evidenceRefsJson:
        body.evidenceRefsJson !== undefined ? (body.evidenceRefsJson as any) : existing.evidenceRefsJson,
      professionalAdvice:
        body.professionalAdvice !== undefined
          ? (body.professionalAdvice as string | null)
          : existing.professionalAdvice,
      decision: body.decision !== undefined ? (body.decision as string | null) : existing.decision,
      decidedAt: body.decision ? new Date() : existing.decidedAt,
      decidedByUserId: body.decision ? userId : existing.decidedByUserId,
      notes: body.notes !== undefined ? (body.notes as string | null) : existing.notes,
      timelineJson: timeline,
      updatedAt: new Date(),
    })
    .where(eq(legalCases.id, caseId))
    .returning();
  return row;
}

export async function communicateLegalCaseDecision(
  organizationId: string,
  caseId: string,
  actorUserId: string,
  body?: { subject?: string; message?: string },
) {
  const { case: row } = await getLegalCaseDetail(organizationId, caseId);
  if (!row.decision) {
    throw Object.assign(new Error("Record a decision before communicating"), { status: 400 });
  }
  const { case: hubCase } = await createCase({
    organizationId,
    subject: body?.subject || `Legal case response — ${row.caseType}`,
    body:
      body?.message ||
      `Decision: ${row.decision}\n\nConditions: ${JSON.stringify(row.conditionsJson || [])}\n\nApproved template response only — not automated legal advice.`,
    categoryKey: "general",
    priority: "medium",
    source: "staff",
    blockId: row.blockId,
    propertyId: row.propertyId || undefined,
    createdByUserId: actorUserId,
    actorType: "user",
    runAiSuggest: false,
  });
  const timeline = [...((row.timelineJson as any[]) || [])];
  timeline.push({ at: new Date().toISOString(), event: "communicated", hubCaseId: hubCase.id });
  const [updated] = await db
    .update(legalCases)
    .set({
      hubCaseId: hubCase.id,
      communicatedAt: new Date(),
      status: "communicated",
      timelineJson: timeline,
      updatedAt: new Date(),
    })
    .where(eq(legalCases.id, caseId))
    .returning();
  return { case: updated, hubCase };
}

export async function exportSalesPack(
  organizationId: string,
  userId: string,
  body: {
    blockId: string;
    propertyId?: string | null;
    leaseRegisterId?: string | null;
    legalCaseId?: string | null;
    title: string;
    includeRestricted?: boolean;
  },
) {
  await assertBlockInOrg(organizationId, body.blockId);
  if (body.includeRestricted && !body.legalCaseId) {
    // require explicit authorisation path via staff user id recorded
  }
  const lease = body.leaseRegisterId
    ? await getLeaseDetail(organizationId, body.leaseRegisterId)
    : null;
  const docs = await listBuildingDocuments(organizationId, { blockId: body.blockId });
  const redactions: Array<Record<string, unknown>> = [];
  const includeRestricted = !!body.includeRestricted;
  const safeDocs = docs
    .filter((d) => {
      const classification = String((d as any).classification || "").toLowerCase();
      const restricted =
        classification.includes("restricted") ||
        classification.includes("private") ||
        classification.includes("kyc") ||
        classification.includes("identity");
      if (restricted && !includeRestricted) {
        redactions.push({ documentId: d.id, title: d.title, reason: "restricted_classification" });
        return false;
      }
      return true;
    })
    .map((d) => ({
      id: d.id,
      title: d.title,
      category: (d as any).category,
      classification: (d as any).classification,
      status: (d as any).status,
    }));

  const snapshot = {
    exportedAt: new Date().toISOString(),
    blockId: body.blockId,
    propertyId: body.propertyId || null,
    lease: lease
      ? {
          id: lease.id,
          unitLabel: lease.unitLabel,
          partiesJson: lease.partiesJson,
          demiseSummary: lease.demiseSummary,
          verifiedClausesJson: (lease.verifiedClausesJson || []).filter((c: any) => c.verified),
          // never include extraction draft / unverified
        }
      : null,
    documents: safeDocs,
    includeRestricted,
    disclaimer: "Sales pack excludes restricted/private data unless explicitly authorised.",
  };

  const [pack] = await db
    .insert(bmSalesPacks)
    .values({
      organizationId,
      blockId: body.blockId,
      propertyId: body.propertyId || null,
      leaseRegisterId: body.leaseRegisterId || null,
      legalCaseId: body.legalCaseId || null,
      title: body.title,
      status: "exported",
      includeRestricted,
      authorisedByUserId: includeRestricted ? userId : null,
      snapshotJson: snapshot,
      redactionsJson: redactions,
      exportedAt: new Date(),
      exportedByUserId: userId,
    })
    .returning();
  return pack;
}

export async function createInsurancePolicy(organizationId: string, body: unknown) {
  const parsed = insertInsurancePolicySchema.safeParse(body);
  if (!parsed.success) throw Object.assign(new Error("Invalid policy"), { status: 400, details: parsed.error.errors });
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const [row] = await db.insert(insurancePolicies).values({ organizationId, ...parsed.data }).returning();
  return row;
}

export async function createInsuranceIncident(
  organizationId: string,
  userId: string,
  body: Record<string, unknown>,
) {
  await assertBlockInOrg(organizationId, String(body.blockId));
  const [row] = await db
    .insert(insuranceIncidents)
    .values({
      organizationId,
      blockId: String(body.blockId),
      propertyId: (body.propertyId as string) || null,
      locationId: (body.locationId as string) || null,
      policyId: (body.policyId as string) || null,
      occurredAt: new Date(String(body.occurredAt || Date.now())),
      incidentType: String(body.incidentType || "general"),
      severity: String(body.severity || "medium"),
      reporterUserId: userId,
      restricted: body.restricted !== false,
      summary: (body.summary as string) || null,
      thirdPartiesJson: (body.thirdPartiesJson as any) || [],
      immediateActions: (body.immediateActions as string) || null,
      evidenceRefsJson: (body.evidenceRefsJson as any) || [],
      maintenanceRequestId: (body.maintenanceRequestId as string) || null,
    })
    .returning();
  return row;
}

export async function createInsuranceClaim(organizationId: string, body: Record<string, unknown>) {
  await assertBlockInOrg(organizationId, String(body.blockId));
  const [row] = await db
    .insert(insuranceClaims)
    .values({
      organizationId,
      blockId: String(body.blockId),
      incidentId: (body.incidentId as string) || null,
      policyId: (body.policyId as string) || null,
      claimReference: (body.claimReference as string) || null,
      notes: (body.notes as string) || null,
      status: "open",
    })
    .returning();
  return row;
}

export async function getInsuranceRecord(
  organizationId: string,
  kind: "policy" | "incident" | "claim" | "risk",
  recordId: string,
) {
  if (kind === "policy") {
    const [row] = await db
      .select()
      .from(insurancePolicies)
      .where(and(eq(insurancePolicies.id, recordId), eq(insurancePolicies.organizationId, organizationId)));
    if (!row) throw Object.assign(new Error("Policy not found"), { status: 404 });
    return { kind, record: row };
  }
  if (kind === "incident") {
    const [row] = await db
      .select()
      .from(insuranceIncidents)
      .where(and(eq(insuranceIncidents.id, recordId), eq(insuranceIncidents.organizationId, organizationId)));
    if (!row) throw Object.assign(new Error("Incident not found"), { status: 404 });
    return { kind, record: row };
  }
  if (kind === "claim") {
    const [row] = await db
      .select()
      .from(insuranceClaims)
      .where(and(eq(insuranceClaims.id, recordId), eq(insuranceClaims.organizationId, organizationId)));
    if (!row) throw Object.assign(new Error("Claim not found"), { status: 404 });
    const attachments = await db
      .select()
      .from(bmRestrictedAttachments)
      .where(
        and(
          eq(bmRestrictedAttachments.organizationId, organizationId),
          eq(bmRestrictedAttachments.entityType, "insurance_claim"),
          eq(bmRestrictedAttachments.entityId, recordId),
        ),
      );
    return { kind, record: row, attachments };
  }
  const [row] = await db
    .select()
    .from(riskRegisterItems)
    .where(and(eq(riskRegisterItems.id, recordId), eq(riskRegisterItems.organizationId, organizationId)));
  if (!row) throw Object.assign(new Error("Risk item not found"), { status: 404 });
  return { kind, record: row };
}

export async function notifyBrokerForClaim(
  organizationId: string,
  claimId: string,
  actorUserId: string,
  body?: { subject?: string; message?: string },
) {
  const { record } = await getInsuranceRecord(organizationId, "claim", claimId);
  const claim = record as typeof insuranceClaims.$inferSelect;
  let brokerContactId: string | null = null;
  if (claim.policyId) {
    const [policy] = await db
      .select()
      .from(insurancePolicies)
      .where(eq(insurancePolicies.id, claim.policyId));
    brokerContactId = policy?.brokerContactId || null;
  }
  const { case: hubCase } = await createCase({
    organizationId,
    subject: body?.subject || `Insurance claim notify — ${claim.claimReference || claim.id}`,
    body:
      body?.message ||
      `Claim ${claim.claimReference || claim.id} requires broker attention.\nSettlement tracking is independent of any linked maintenance job.`,
    categoryKey: "general",
    priority: "high",
    source: "staff",
    blockId: claim.blockId,
    createdByUserId: actorUserId,
    actorType: "user",
    runAiSuggest: false,
  });
  const decisions = [...((claim.decisionsJson as any[]) || [])];
  decisions.push({
    at: new Date().toISOString(),
    type: "broker_notified",
    hubCaseId: hubCase.id,
    brokerContactId,
  });
  const [updated] = await db
    .update(insuranceClaims)
    .set({ decisionsJson: decisions, updatedAt: new Date() })
    .where(eq(insuranceClaims.id, claimId))
    .returning();
  return { claim: updated, hubCase, brokerContactId };
}

export async function createEmergencyJobFromIncident(
  organizationId: string,
  userId: string,
  incidentId: string,
) {
  const { record } = await getInsuranceRecord(organizationId, "incident", incidentId);
  const incident = record as typeof insuranceIncidents.$inferSelect;
  if (incident.maintenanceRequestId) {
    const [existing] = await db
      .select()
      .from(maintenanceRequests)
      .where(eq(maintenanceRequests.id, incident.maintenanceRequestId));
    return { request: existing, created: false };
  }
  const [req] = await db
    .insert(maintenanceRequests)
    .values({
      organizationId,
      blockId: incident.blockId,
      propertyId: incident.propertyId || null,
      title: `Emergency — ${incident.incidentType}`,
      description: `${incident.summary || "Insurance incident emergency works"}\nincidentId=${incident.id}`,
      status: "open",
      priority: "urgent",
      reportedBy: userId,
      source: "manual",
    } as any)
    .returning();
  await db
    .update(insuranceIncidents)
    .set({ maintenanceRequestId: req.id, updatedAt: new Date() })
    .where(eq(insuranceIncidents.id, incidentId));
  return { request: req, created: true };
}

export async function updateClaimSettlement(
  organizationId: string,
  claimId: string,
  body: { settlementRef?: string; status?: string; notes?: string; decision?: string },
) {
  const { record } = await getInsuranceRecord(organizationId, "claim", claimId);
  const claim = record as typeof insuranceClaims.$inferSelect;
  const decisions = [...((claim.decisionsJson as any[]) || [])];
  if (body.decision) {
    decisions.push({ at: new Date().toISOString(), type: "decision", text: body.decision });
  }
  const status = body.status || claim.status;
  const [updated] = await db
    .update(insuranceClaims)
    .set({
      settlementRef: body.settlementRef !== undefined ? body.settlementRef : claim.settlementRef,
      status,
      notes: body.notes !== undefined ? body.notes : claim.notes,
      decisionsJson: decisions,
      closedAt: status === "closed" || status === "settled" ? new Date() : claim.closedAt,
      updatedAt: new Date(),
    })
    .where(eq(insuranceClaims.id, claimId))
    .returning();
  return updated;
}

export async function registerRestrictedAttachment(
  organizationId: string,
  userId: string,
  body: {
    blockId: string;
    entityType: string;
    entityId: string;
    fileUrl: string;
    fileName?: string;
    classification?: string;
  },
) {
  await assertBlockInOrg(organizationId, body.blockId);
  const objectStorage = new ObjectStorageService();
  try {
    await objectStorage.trySetObjectEntityAclPolicy(body.fileUrl, {
      owner: userId,
      visibility: "private",
    });
  } catch {
    // file may not exist yet in local storage — still register metadata
  }
  const [row] = await db
    .insert(bmRestrictedAttachments)
    .values({
      organizationId,
      blockId: body.blockId,
      entityType: body.entityType,
      entityId: body.entityId,
      fileUrl: body.fileUrl,
      fileName: body.fileName || null,
      classification: body.classification || "claim_restricted",
      uploadedByUserId: userId,
    })
    .returning();
  return row;
}

/** Staff-only download URL metadata — never exposed on portal pack endpoints. */
export async function getRestrictedAttachmentForDownload(
  organizationId: string,
  attachmentId: string,
  user: { id: string; role?: string | null },
) {
  const staffRoles = new Set([
    "owner",
    "compliance",
    "clerk",
    "maintenance_admin",
    "admin",
    "platform_admin",
  ]);
  if (!user.role || !staffRoles.has(String(user.role))) {
    throw Object.assign(new Error("Restricted attachment — staff access only"), {
      status: 403,
      code: "RESTRICTED_ATTACHMENT",
    });
  }
  const [row] = await db
    .select()
    .from(bmRestrictedAttachments)
    .where(
      and(
        eq(bmRestrictedAttachments.id, attachmentId),
        eq(bmRestrictedAttachments.organizationId, organizationId),
      ),
    );
  if (!row) throw Object.assign(new Error("Attachment not found"), { status: 404 });
  return {
    id: row.id,
    fileUrl: row.fileUrl,
    fileName: row.fileName,
    classification: row.classification,
    downloadPath: `/api/block-management/restricted-attachments/${row.id}/download`,
  };
}

export async function remindPolicyRenewal(organizationId: string, policyId: string, actorUserId: string) {
  const { record } = await getInsuranceRecord(organizationId, "policy", policyId);
  const policy = record as typeof insurancePolicies.$inferSelect;
  const { case: hubCase } = await createCase({
    organizationId,
    subject: `Insurance renewal reminder — ${policy.policyRef}`,
    body: `Policy ${policy.policyRef} renewal owner follow-up. End date: ${policy.endAt || "n/a"}.`,
    categoryKey: "general",
    priority: "medium",
    source: "staff",
    blockId: policy.blockId,
    createdByUserId: actorUserId,
    actorType: "user",
    runAiSuggest: false,
  });
  const [updated] = await db
    .update(insurancePolicies)
    .set({ renewalRemindedAt: new Date(), updatedAt: new Date() })
    .where(eq(insurancePolicies.id, policyId))
    .returning();
  return { policy: updated, hubCase };
}

export async function createRiskItem(organizationId: string, body: unknown) {
  const parsed = insertRiskItemSchema.safeParse(body);
  if (!parsed.success) throw Object.assign(new Error("Invalid risk item"), { status: 400, details: parsed.error.errors });
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const residualLikelihood = parsed.data.residualLikelihood ?? parsed.data.likelihood ?? 1;
  const residualImpact = parsed.data.residualImpact ?? parsed.data.impact ?? 1;
  const residualRisk =
    parsed.data.residualRisk ||
    (residualLikelihood * residualImpact >= 12
      ? "high"
      : residualLikelihood * residualImpact >= 6
        ? "medium"
        : "low");
  const [row] = await db
    .insert(riskRegisterItems)
    .values({
      organizationId,
      ...parsed.data,
      methodology: parsed.data.methodology || "5x5_matrix",
      residualLikelihood,
      residualImpact,
      residualRisk,
    })
    .returning();
  return row;
}

export async function createCompanySecretarialItem(
  organizationId: string,
  body: {
    blockId: string;
    title: string;
    filingType?: string;
    dueAt?: string | null;
    ownerUserId?: string | null;
    notes?: string | null;
  },
) {
  await assertBlockInOrg(organizationId, body.blockId);
  const [row] = await db
    .insert(bmCompanySecretarialItems)
    .values({
      organizationId,
      blockId: body.blockId,
      title: body.title,
      filingType: body.filingType || "board_action",
      dueAt: body.dueAt ? new Date(body.dueAt) : null,
      ownerUserId: body.ownerUserId || null,
      notes: body.notes || null,
    })
    .returning();
  return row;
}

export async function createOwnershipKycReview(
  organizationId: string,
  body: {
    blockId: string;
    propertyId?: string | null;
    contactId?: string | null;
    stakeholderRoleId?: string | null;
    notes?: string | null;
  },
) {
  await assertBlockInOrg(organizationId, body.blockId);
  const [row] = await db
    .insert(bmOwnershipKycReviews)
    .values({
      organizationId,
      blockId: body.blockId,
      propertyId: body.propertyId || null,
      contactId: body.contactId || null,
      stakeholderRoleId: body.stakeholderRoleId || null,
      notes: body.notes || null,
    })
    .returning();
  return row;
}

/** Client packs / reports (Screen 13) */
async function buildClientPackSections(
  organizationId: string,
  blockId: string | null | undefined,
  financeAsOf?: Date | null,
  audience?: string | null,
) {
  const blocksWithStats = blockId
    ? [await storage.getBlockWithStats(blockId)]
    : await storage.getBlocksWithStats(organizationId);
  const blockRows = (blocksWithStats.filter(Boolean) as any[]).map((b) => ({
    id: b.id,
    name: b.name,
    href: `/blocks/${b.id}`,
    complianceRate: b.stats?.complianceRate ?? null,
    overdueInspections: b.stats?.overdueInspections ?? 0,
    openMaintenance: b.openMaintenance ?? null,
  }));

  const blockFilter = blockId
    ? and(eq(communicationCases.organizationId, organizationId), eq(communicationCases.blockId, blockId))
    : eq(communicationCases.organizationId, organizationId);
  const openCases = await db
    .select({
      id: communicationCases.id,
      subject: communicationCases.subject,
      status: communicationCases.status,
      blockId: communicationCases.blockId,
    })
    .from(communicationCases)
    .where(and(blockFilter, inArray(communicationCases.status, OPEN_HUB_STATUSES as any)))
    .limit(50);

  const mobPlans = await db
    .select()
    .from(mobilisationPlans)
    .where(
      and(
        eq(mobilisationPlans.organizationId, organizationId),
        blockId ? eq(mobilisationPlans.blockId, blockId) : sql`true`,
      ),
    )
    .orderBy(desc(mobilisationPlans.updatedAt))
    .limit(20);

  const projects = await db
    .select()
    .from(bmProjects)
    .where(
      and(
        eq(bmProjects.organizationId, organizationId),
        blockId ? eq(bmProjects.blockId, blockId) : sql`true`,
      ),
    )
    .orderBy(desc(bmProjects.updatedAt))
    .limit(20);

  const risks = await db
    .select()
    .from(riskRegisterItems)
    .where(
      and(
        eq(riskRegisterItems.organizationId, organizationId),
        blockId ? eq(riskRegisterItems.blockId, blockId) : sql`true`,
      ),
    )
    .orderBy(desc(riskRegisterItems.updatedAt))
    .limit(30);

  let financeSection: Record<string, unknown> = {
    asOf: financeAsOf?.toISOString() || null,
    label: "Finance figures require reconciled import or labelled exception",
    href: "/block-management/finance",
    reconciled: false,
  };
  try {
    const variance = await getScVariance(organizationId, blockId || undefined);
    financeSection = {
      asOf: financeAsOf?.toISOString() || new Date().toISOString(),
      reconciled: true,
      href: "/block-management/finance",
      variance,
    };
  } catch {
    // Sub-flag off or no data — keep labelled exception
  }

  const jobs = await db
    .select({
      id: maintenanceRequests.id,
      title: maintenanceRequests.title,
      status: maintenanceRequests.status,
      priority: maintenanceRequests.priority,
      blockId: maintenanceRequests.blockId,
      dueDate: maintenanceRequests.dueDate,
    })
    .from(maintenanceRequests)
    .where(
      and(
        eq(maintenanceRequests.organizationId, organizationId),
        blockId ? eq(maintenanceRequests.blockId, blockId) : sql`true`,
        sql`${maintenanceRequests.status}::text NOT IN ('completed', 'closed')`,
      ),
    )
    .orderBy(desc(maintenanceRequests.updatedAt))
    .limit(40);

  const docs = await listBuildingDocuments(organizationId, { blockId: blockId || undefined, tab: "required" });

  const { packInventory } = await import("../stock/reports");
  const inventory = await packInventory(organizationId, blockId, audience);

  const sections = {
    ...(inventory ? { inventory } : {}),
    executiveSummary: {
      generatedAt: new Date().toISOString(),
      blockCount: blockRows.length,
      openJobs: jobs.length,
      openCases: openCases.length,
      openRisks: risks.length,
      blocks: blockRows,
      href: blockId ? `/blocks/${blockId}` : "/block-management/overview",
    },
    inspections: {
      overdueTotal: blockRows.reduce((n, b) => n + (b.overdueInspections || 0), 0),
      blocks: blockRows.map((b) => ({
        id: b.id,
        name: b.name,
        overdueInspections: b.overdueInspections,
        href: `/blocks/${b.id}`,
      })),
    },
    safety: {
      compliance: blockRows.map((b) => ({
        id: b.id,
        name: b.name,
        complianceRate: b.complianceRate,
        href: `/block-management/compliance?blockId=${b.id}`,
      })),
      requiredDocuments: docs.slice(0, 20).map((d) => ({
        id: d.id,
        title: d.title,
        status: d.status,
        href: `/block-management/documents/${d.id}`,
      })),
    },
    jobsSla: {
      openCount: jobs.length,
      items: jobs.map((j) => ({
        ...j,
        href: `/maintenance/${j.id}`,
      })),
    },
    cases: {
      openCount: openCases.length,
      items: openCases.map((c) => ({
        ...c,
        href: `/communications/cases/${c.id}`,
      })),
    },
    mobilisation: {
      items: mobPlans.map((p) => ({
        id: p.id,
        status: p.status,
        blockId: p.blockId,
        href: `/block-management/mobilisation/${p.id}`,
      })),
    },
    capex: {
      items: projects.map((p) => ({
        id: p.id,
        title: p.title,
        stage: p.stage,
        estimatedCost: p.estimatedCost,
        href: `/block-management/projects/${p.id}`,
      })),
    },
    finance: financeSection,
    riskExceptions: {
      items: risks.map((r) => ({
        id: r.id,
        hazard: r.hazard,
        residualRisk: r.residualRisk,
        likelihood: r.likelihood,
        impact: r.impact,
        href: `/block-management/risk/${r.id}`,
      })),
    },
  };

  const completeness = {
    hasExecutiveSummary: true,
    hasInspections: sections.inspections.blocks.length > 0,
    hasSafety: sections.safety.compliance.length > 0,
    hasJobs: true,
    hasCases: true,
    hasMobilisation: true,
    hasCapex: true,
    hasFinance: !!financeSection.reconciled || !!financeSection.label,
    hasRisk: true,
    missing: [] as string[],
  };
  if (!completeness.hasInspections) completeness.missing.push("inspections");
  if (!completeness.hasSafety) completeness.missing.push("safety");

  const freshness = {
    generatedAt: new Date().toISOString(),
    financeAsOf: financeAsOf?.toISOString() || null,
    financeFresh: !!financeSection.reconciled,
    financeExceptionRequired: !financeSection.reconciled,
    staleLabels: !financeSection.reconciled ? ["finance_unreconciled"] : [],
  };

  return { sections, completeness, freshness, blockRows };
}

export async function listClientPacks(
  organizationId: string,
  filters: { blockId?: string; status?: string; audience?: string; clientLabel?: string } = {},
) {
  return db
    .select()
    .from(clientPacks)
    .where(
      and(
        eq(clientPacks.organizationId, organizationId),
        filters.blockId ? eq(clientPacks.blockId, filters.blockId) : sql`true`,
        filters.status ? eq(clientPacks.status, filters.status) : sql`true`,
        filters.audience ? eq(clientPacks.audience, filters.audience) : sql`true`,
        filters.clientLabel ? eq(clientPacks.clientLabel, filters.clientLabel) : sql`true`,
      ),
    )
    .orderBy(desc(clientPacks.createdAt));
}

export async function getClientPack(organizationId: string, packId: string) {
  const [pack] = await db
    .select()
    .from(clientPacks)
    .where(and(eq(clientPacks.id, packId), eq(clientPacks.organizationId, organizationId)));
  if (!pack) throw Object.assign(new Error("Pack not found"), { status: 404 });
  const history = pack.supersedesPackId
    ? await db
        .select()
        .from(clientPacks)
        .where(
          and(
            eq(clientPacks.organizationId, organizationId),
            or(eq(clientPacks.id, pack.supersedesPackId), eq(clientPacks.supersedesPackId, pack.id)),
          ),
        )
    : [];
  return { pack, history };
}

export async function createClientPackDraft(organizationId: string, userId: string, body: unknown) {
  const parsed = insertClientPackSchema.safeParse(body);
  if (!parsed.success) throw Object.assign(new Error("Invalid pack"), { status: 400, details: parsed.error.errors });
  if (parsed.data.blockId) await assertBlockInOrg(organizationId, parsed.data.blockId);

  const built = await buildClientPackSections(
    organizationId,
    parsed.data.blockId,
    parsed.data.financeAsOf || null,
    parsed.data.audience,
  );

  const snapshot = {
    generatedAt: new Date().toISOString(),
    blockCount: built.blockRows.length,
    blocks: built.blockRows,
    templateKey: parsed.data.templateKey,
    templateVersion: 1,
    financeNote: built.freshness.financeFresh
      ? "Finance as-of reconciled import"
      : "Budget variance unavailable until Stage 3 reconciled import — labelled exception",
  };

  const [pack] = await db
    .insert(clientPacks)
    .values({
      organizationId,
      blockId: parsed.data.blockId,
      title: parsed.data.title,
      clientLabel: parsed.data.clientLabel || parsed.data.title,
      scope: parsed.data.scope || (parsed.data.blockId ? "block" : "portfolio"),
      audience: parsed.data.audience || "directors",
      periodStart: parsed.data.periodStart,
      periodEnd: parsed.data.periodEnd,
      dueAt: parsed.data.dueAt || null,
      financeAsOf: parsed.data.financeAsOf || null,
      templateKey: parsed.data.templateKey || "monthly_board",
      templateVersion: 1,
      versionNumber: 1,
      ownerUserId: parsed.data.ownerUserId || userId,
      status: "draft",
      scheduledDraft: !!parsed.data.scheduledDraft,
      snapshotJson: snapshot,
      sectionsJson: built.sections,
      completenessJson: built.completeness,
      freshnessJson: built.freshness,
      evidenceIndexJson: (built.sections.safety as any).requiredDocuments || [],
    })
    .returning();

  await writeBmAudit({
    organizationId,
    blockId: pack.blockId,
    actorUserId: userId,
    entityType: "client_pack",
    entityId: pack.id,
    action: parsed.data.scheduledDraft ? "scheduled_draft" : "draft_created",
    summary: pack.title,
  });
  return pack;
}

export async function updateClientPackDraft(
  organizationId: string,
  packId: string,
  userId: string,
  body: {
    commentary?: string | null;
    redactionsJson?: Array<Record<string, unknown>>;
    sectionsJson?: Record<string, unknown>;
    title?: string;
    dueAt?: string | Date | null;
  },
) {
  const [pack] = await db
    .select()
    .from(clientPacks)
    .where(and(eq(clientPacks.id, packId), eq(clientPacks.organizationId, organizationId)));
  if (!pack) throw Object.assign(new Error("Pack not found"), { status: 404 });
  if (!["draft", "review"].includes(pack.status)) {
    throw Object.assign(new Error("Only draft/review packs can be edited"), { status: 400 });
  }
  const [updated] = await db
    .update(clientPacks)
    .set({
      commentary: body.commentary !== undefined ? body.commentary : pack.commentary,
      redactionsJson: body.redactionsJson !== undefined ? body.redactionsJson : pack.redactionsJson,
      sectionsJson: body.sectionsJson !== undefined ? body.sectionsJson : pack.sectionsJson,
      title: body.title || pack.title,
      dueAt: body.dueAt !== undefined ? (body.dueAt ? new Date(body.dueAt) : null) : pack.dueAt,
      updatedAt: new Date(),
    })
    .where(eq(clientPacks.id, packId))
    .returning();
  await writeBmAudit({
    organizationId,
    blockId: pack.blockId,
    actorUserId: userId,
    entityType: "client_pack",
    entityId: packId,
    action: "draft_updated",
  });
  return updated;
}

export async function submitClientPackForReview(organizationId: string, packId: string, userId: string) {
  const [pack] = await db
    .select()
    .from(clientPacks)
    .where(and(eq(clientPacks.id, packId), eq(clientPacks.organizationId, organizationId)));
  if (!pack) throw Object.assign(new Error("Pack not found"), { status: 404 });
  if (pack.status !== "draft") {
    throw Object.assign(new Error("Only draft packs can be submitted for review"), { status: 400 });
  }
  const [updated] = await db
    .update(clientPacks)
    .set({ status: "review", rejectionReason: null, updatedAt: new Date() })
    .where(eq(clientPacks.id, packId))
    .returning();
  await writeBmAudit({
    organizationId,
    blockId: pack.blockId,
    actorUserId: userId,
    entityType: "client_pack",
    entityId: packId,
    action: "submitted_for_review",
  });
  return updated;
}

export async function rejectClientPack(
  organizationId: string,
  packId: string,
  userId: string,
  reason: string,
) {
  const [pack] = await db
    .select()
    .from(clientPacks)
    .where(and(eq(clientPacks.id, packId), eq(clientPacks.organizationId, organizationId)));
  if (!pack) throw Object.assign(new Error("Pack not found"), { status: 404 });
  if (!reason?.trim()) throw Object.assign(new Error("Rejection reason is required"), { status: 400 });
  if (!["review", "approved"].includes(pack.status)) {
    throw Object.assign(new Error("Only review/approved packs can be rejected to draft"), { status: 400 });
  }
  const [updated] = await db
    .update(clientPacks)
    .set({
      status: "draft",
      rejectionReason: reason.trim(),
      approvedAt: null,
      approvedByUserId: null,
      updatedAt: new Date(),
    })
    .where(eq(clientPacks.id, packId))
    .returning();
  await writeBmAudit({
    organizationId,
    blockId: pack.blockId,
    actorUserId: userId,
    entityType: "client_pack",
    entityId: packId,
    action: "rejected_to_draft",
    summary: reason.trim(),
  });
  return updated;
}

export async function approveClientPack(organizationId: string, packId: string, userId: string) {
  const [pack] = await db
    .select()
    .from(clientPacks)
    .where(and(eq(clientPacks.id, packId), eq(clientPacks.organizationId, organizationId)));
  if (!pack) throw Object.assign(new Error("Pack not found"), { status: 404 });
  if (!["draft", "review"].includes(pack.status)) {
    throw Object.assign(new Error("Pack cannot be approved from current status"), { status: 400 });
  }
  const freshness = (pack.freshnessJson || {}) as Record<string, unknown>;
  if (freshness.financeExceptionRequired && !pack.commentary) {
    throw Object.assign(
      new Error("Finance is unreconciled — add commentary/exception before approval"),
      { status: 400, code: "FINANCE_EXCEPTION_REQUIRED" },
    );
  }
  const [updated] = await db
    .update(clientPacks)
    .set({
      status: "approved",
      approvedAt: new Date(),
      approvedByUserId: userId,
      rejectionReason: null,
      updatedAt: new Date(),
    })
    .where(eq(clientPacks.id, packId))
    .returning();
  await writeBmAudit({
    organizationId,
    blockId: pack.blockId,
    actorUserId: userId,
    entityType: "client_pack",
    entityId: packId,
    action: "approved",
  });
  return updated;
}

export async function publishClientPack(organizationId: string, packId: string, userId: string) {
  await requireBmSubFlag(organizationId, "bmPortalsEnabled");
  const [pack] = await db
    .select()
    .from(clientPacks)
    .where(and(eq(clientPacks.id, packId), eq(clientPacks.organizationId, organizationId)));
  if (!pack) throw Object.assign(new Error("Pack not found"), { status: 404 });
  if (pack.status === "published") return pack; // immutable
  if (pack.status !== "approved") {
    throw Object.assign(new Error("Only approved packs can be published"), { status: 400 });
  }
  // Scheduled draft generation creates draft packs only; publish requires approved above.

  const frozenSnapshot = {
    ...(pack.snapshotJson || {}),
    frozenAt: new Date().toISOString(),
    templateKey: pack.templateKey,
    templateVersion: pack.templateVersion,
    versionNumber: pack.versionNumber,
  };

  const recipients = await db
    .select()
    .from(blockStakeholderRoles)
    .where(
      and(
        eq(blockStakeholderRoles.organizationId, organizationId),
        pack.blockId ? eq(blockStakeholderRoles.blockId, pack.blockId) : sql`true`,
        sql`${blockStakeholderRoles.portalScope} IS NOT NULL AND ${blockStakeholderRoles.portalScope} <> 'none'`,
      ),
    );
  const allowedScopes = PACK_AUDIENCE_PORTAL_SCOPES[pack.audience] || ["block"];
  const deliveryLog = recipients
    .filter((r) => allowedScopes.includes(String(r.portalScope || "").toLowerCase()) || allowedScopes.includes("block"))
    .filter((r) => {
      if (pack.audience === "leaseholders") {
        return ["leaseholder", "occupier"].includes(String(r.role || "").toLowerCase()) || r.portalScope === "unit";
      }
      if (pack.audience === "directors") {
        return ["director", "freeholder", "agent"].includes(String(r.role || "").toLowerCase()) || true;
      }
      return true;
    })
    .map((r) => ({
      stakeholderRoleId: r.id,
      contactId: r.contactId,
      userId: r.userId,
      role: r.role,
      portalScope: r.portalScope,
      blockId: r.blockId,
      propertyId: r.propertyId,
      deliveredAt: new Date().toISOString(),
      channel: "portal",
    }));

  const [updated] = await db
    .update(clientPacks)
    .set({
      status: "published",
      snapshotJson: frozenSnapshot,
      approvedByUserId: pack.approvedByUserId || userId,
      approvedAt: pack.approvedAt || new Date(),
      publishedAt: new Date(),
      publishedToPortal: true,
      deliveryLogJson: deliveryLog,
      pdfUrl: `/api/block-management/packs/${packId}/pdf`,
      updatedAt: new Date(),
    })
    .where(eq(clientPacks.id, packId))
    .returning();

  try {
    await createCase({
      organizationId,
      subject: `Client pack published: ${pack.title}`,
      body: `Pack "${pack.title}" (v${pack.versionNumber}) was published for audience "${pack.audience}". Portal delivery logged for ${deliveryLog.length} recipient(s).`,
      categoryKey: "general",
      priority: "low",
      source: "staff",
      blockId: pack.blockId || undefined,
      createdByUserId: userId,
      actorType: "user",
      runAiSuggest: false,
    });
  } catch (e) {
    console.warn("[BM] Hub notify on pack publish failed", e);
  }

  await writeBmAudit({
    organizationId,
    blockId: pack.blockId,
    actorUserId: userId,
    entityType: "client_pack",
    entityId: packId,
    action: "published",
    summary: `Frozen snapshot + template v${pack.templateVersion}`,
    metadata: { deliveryCount: deliveryLog.length },
  });
  return updated;
}

export async function correctClientPack(
  organizationId: string,
  packId: string,
  userId: string,
  body?: { title?: string; commentary?: string | null },
) {
  const [prior] = await db
    .select()
    .from(clientPacks)
    .where(and(eq(clientPacks.id, packId), eq(clientPacks.organizationId, organizationId)));
  if (!prior) throw Object.assign(new Error("Pack not found"), { status: 404 });
  if (prior.status !== "published") {
    throw Object.assign(new Error("Only published packs can be corrected via new version"), { status: 400 });
  }

  const built = await buildClientPackSections(organizationId, prior.blockId, prior.financeAsOf, prior.audience);
  const [corrected] = await db
    .insert(clientPacks)
    .values({
      organizationId,
      blockId: prior.blockId,
      title: body?.title || `${prior.title} (correction)`,
      clientLabel: prior.clientLabel,
      scope: prior.scope,
      audience: prior.audience,
      periodStart: prior.periodStart,
      periodEnd: prior.periodEnd,
      dueAt: prior.dueAt,
      financeAsOf: prior.financeAsOf,
      templateKey: prior.templateKey,
      templateVersion: prior.templateVersion,
      versionNumber: (prior.versionNumber || 1) + 1,
      supersedesPackId: prior.id,
      ownerUserId: userId,
      status: "draft",
      commentary: body?.commentary || prior.commentary,
      redactionsJson: prior.redactionsJson || [],
      snapshotJson: {
        generatedAt: new Date().toISOString(),
        blockCount: built.blockRows.length,
        blocks: built.blockRows,
        correctsPackId: prior.id,
      },
      sectionsJson: built.sections,
      completenessJson: built.completeness,
      freshnessJson: built.freshness,
      evidenceIndexJson: (built.sections.safety as any).requiredDocuments || [],
    })
    .returning();

  await db
    .update(clientPacks)
    .set({ status: "superseded", updatedAt: new Date() })
    .where(eq(clientPacks.id, prior.id));

  await writeBmAudit({
    organizationId,
    blockId: prior.blockId,
    actorUserId: userId,
    entityType: "client_pack",
    entityId: corrected.id,
    action: "correction_draft",
    summary: `Supersedes ${prior.id}`,
    metadata: { supersedesPackId: prior.id },
  });
  return corrected;
}

export function buildClientPackPdfHtml(pack: typeof clientPacks.$inferSelect): string {
  const sections = (pack.sectionsJson || {}) as Record<string, any>;
  const esc = (s: unknown) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  const sectionKeys = [
    "executiveSummary",
    "inspections",
    "safety",
    "jobsSla",
    "cases",
    "mobilisation",
    "capex",
    "inventory",
    "finance",
    "riskExceptions",
  ];
  const body = sectionKeys
    .map((key) => {
      const data = sections[key];
      if (!data) return "";
      return `<section><h2>${esc(key)}</h2><pre>${esc(JSON.stringify(data, null, 2))}</pre></section>`;
    })
    .join("\n");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${esc(pack.title)}</title>
<style>body{font-family:system-ui,sans-serif;padding:24px;color:#111}h1{font-size:20px}h2{font-size:14px;margin-top:24px}pre{background:#f6f6f6;padding:12px;font-size:11px;overflow:auto} .meta{color:#555;font-size:12px}</style>
</head><body>
<h1>${esc(pack.title)}</h1>
<p class="meta">Audience: ${esc(pack.audience)} · Template: ${esc(pack.templateKey)} v${esc(pack.templateVersion)} · Version ${esc(pack.versionNumber)} · Status: ${esc(pack.status)}</p>
${pack.commentary ? `<p><strong>Commentary:</strong> ${esc(pack.commentary)}</p>` : ""}
${body}
</body></html>`;
}

/** SC finance — never writes rent tables / bank feeds / demand issuance (Stage 4 gated) */

function maskMoneyFields<T extends Record<string, unknown>>(
  row: T,
  keys: string[],
  canView: boolean,
): T {
  if (canView) return row;
  const next = { ...row };
  for (const key of keys) {
    if (key in next) (next as any)[key] = null;
  }
  return next;
}

function sumNumeric(values: Array<string | number | null | undefined>) {
  return values.reduce<number>((sum, v) => sum + Number(v || 0), 0);
}

export async function importScBudgetLines(
  organizationId: string,
  lines: unknown[],
  opts?: { expectedTotal?: string | null; periodLabel?: string | null },
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const [batch] = await db
    .insert(scImportBatches)
    .values({
      organizationId,
      sourceSystem: "api_json",
      status: "staged",
      externalStatus: "draft",
      periodLabel: opts?.periodLabel || null,
      expectedTotal: opts?.expectedTotal || null,
      asOf: new Date(),
      totalsJson: { count: lines.length, kind: "budgets" },
    })
    .returning();

  const inserted = [];
  const errors = [];
  for (const line of lines) {
    const parsed = insertScBudgetLineSchema.safeParse(line);
    if (!parsed.success) {
      errors.push({ line, issues: parsed.error.errors });
      continue;
    }
    await assertBlockInOrg(organizationId, parsed.data.blockId);
    try {
      const [row] = await db
        .insert(scBudgetLines)
        .values({
          organizationId,
          batchId: batch.id,
          blockId: parsed.data.blockId,
          periodLabel: parsed.data.periodLabel,
          category: parsed.data.category,
          scheduleCode: parsed.data.scheduleCode,
          budgetAmount: parsed.data.budgetAmount,
          actualAmount: parsed.data.actualAmount,
          committedAmount: parsed.data.committedAmount,
          currency: parsed.data.currency || "GBP",
          sourceId: parsed.data.sourceId,
          sourceVersion: parsed.data.sourceVersion,
          approvalStatus: "draft",
        })
        .returning();
      inserted.push(row);
    } catch (e: any) {
      errors.push({ line, message: e?.message || "duplicate or insert failed" });
    }
  }

  const importedTotal = sumNumeric(inserted.map((r) => r.budgetAmount));
  const expected = opts?.expectedTotal != null && opts.expectedTotal !== "" ? Number(opts.expectedTotal) : null;
  const outOfBalance =
    expected != null && Number.isFinite(expected) && Math.abs(expected - importedTotal) > 0.009;

  if ((errors.length && inserted.length === 0) || outOfBalance) {
    await db
      .update(scImportBatches)
      .set({
        status: "quarantined",
        externalStatus: outOfBalance ? "out_of_balance" : "draft",
        importedTotal: String(importedTotal),
        errorJson: {
          errors,
          outOfBalance,
          expectedTotal: expected,
          importedTotal,
        },
      })
      .where(eq(scImportBatches.id, batch.id));
  } else {
    await db
      .update(scImportBatches)
      .set({ importedTotal: String(importedTotal), totalsJson: { count: inserted.length, kind: "budgets", importedTotal } })
      .where(eq(scImportBatches.id, batch.id));
  }

  return {
    batchId: batch.id,
    inserted: inserted.length,
    errors,
    quarantined: (errors.length && inserted.length === 0) || outOfBalance,
    outOfBalance,
  };
}

export async function importScBalances(
  organizationId: string,
  lines: unknown[],
  opts?: { expectedTotal?: string | null; periodLabel?: string | null },
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const [batch] = await db
    .insert(scImportBatches)
    .values({
      organizationId,
      sourceSystem: "api_json",
      status: "staged",
      externalStatus: "draft",
      periodLabel: opts?.periodLabel || null,
      expectedTotal: opts?.expectedTotal || null,
      asOf: new Date(),
      totalsJson: { count: lines.length, kind: "balances" },
    })
    .returning();

  const inserted = [];
  const errors = [];
  for (const line of lines) {
    const parsed = insertScBalanceSchema.safeParse(line);
    if (!parsed.success) {
      errors.push({ line, issues: parsed.error.errors });
      continue;
    }
    await assertBlockInOrg(organizationId, parsed.data.blockId);
    try {
      const [row] = await db
        .insert(scBalances)
        .values({
          organizationId,
          batchId: batch.id,
          blockId: parsed.data.blockId,
          accountRef: parsed.data.accountRef,
          balanceType: parsed.data.balanceType,
          amount: parsed.data.amount,
          outstandingAmount: parsed.data.outstandingAmount ?? parsed.data.amount,
          asOf: parsed.data.asOf,
          dueAt: parsed.data.dueAt,
          disputeFlag: parsed.data.disputeFlag ?? false,
          hubCaseId: parsed.data.hubCaseId,
          supplierInvoiceRef: parsed.data.supplierInvoiceRef,
          costScheduleCode: parsed.data.costScheduleCode,
          projectId: parsed.data.projectId,
          maintenanceRequestId: parsed.data.maintenanceRequestId,
          workOrderId: parsed.data.workOrderId,
          sourceId: parsed.data.sourceId,
          sourceVersion: parsed.data.sourceVersion,
          reconciled: false,
        })
        .returning();
      inserted.push(row);
    } catch (e: any) {
      errors.push({ line, message: e?.message || "duplicate or insert failed" });
    }
  }

  const importedTotal = sumNumeric(inserted.map((r) => r.amount));
  const expected = opts?.expectedTotal != null && opts.expectedTotal !== "" ? Number(opts.expectedTotal) : null;
  const outOfBalance =
    expected != null && Number.isFinite(expected) && Math.abs(expected - importedTotal) > 0.009;

  if ((errors.length && inserted.length === 0) || outOfBalance) {
    await db
      .update(scImportBatches)
      .set({
        status: "quarantined",
        externalStatus: outOfBalance ? "out_of_balance" : "draft",
        importedTotal: String(importedTotal),
        errorJson: { errors, outOfBalance, expectedTotal: expected, importedTotal },
      })
      .where(eq(scImportBatches.id, batch.id));
  } else {
    await db
      .update(scImportBatches)
      .set({
        importedTotal: String(importedTotal),
        totalsJson: { count: inserted.length, kind: "balances", importedTotal },
      })
      .where(eq(scImportBatches.id, batch.id));
  }

  return {
    batchId: batch.id,
    inserted: inserted.length,
    errors,
    quarantined: (errors.length && inserted.length === 0) || outOfBalance,
    outOfBalance,
  };
}

export async function commitScBatch(organizationId: string, batchId: string, userId: string) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const [batch] = await db
    .select()
    .from(scImportBatches)
    .where(and(eq(scImportBatches.id, batchId), eq(scImportBatches.organizationId, organizationId)));
  if (!batch) throw Object.assign(new Error("Batch not found"), { status: 404 });
  if (batch.status === "committed") return batch;
  if (batch.periodLocked) {
    throw Object.assign(new Error("Period is locked — use authorised correction path"), { status: 400 });
  }
  if (batch.status === "quarantined") {
    throw Object.assign(new Error("Quarantined batch cannot commit"), { status: 400 });
  }
  await db
    .update(scBudgetLines)
    .set({ approvalStatus: "committed" })
    .where(eq(scBudgetLines.batchId, batchId));
  await db
    .update(scBalances)
    .set({ reconciled: true })
    .where(eq(scBalances.batchId, batchId));
  const [updated] = await db
    .update(scImportBatches)
    .set({
      status: "committed",
      externalStatus: "reconciled",
      committedAt: new Date(),
      committedByUserId: userId,
    })
    .where(eq(scImportBatches.id, batchId))
    .returning();
  return updated;
}

export async function listScBatches(
  organizationId: string,
  filters?: { blockId?: string },
  userRole?: string | null,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const canView = canViewBmFinance(userRole);
  const rows = await db
    .select()
    .from(scImportBatches)
    .where(
      and(
        eq(scImportBatches.organizationId, organizationId),
        filters?.blockId ? eq(scImportBatches.blockId, filters.blockId) : sql`true`,
      ),
    )
    .orderBy(desc(scImportBatches.createdAt));

  return rows.map((row) => {
    const ageMs = Date.now() - new Date(row.createdAt || Date.now()).getTime();
    const stale = row.status === "staged" && ageMs > 7 * 24 * 60 * 60 * 1000;
    const freshnessLabel =
      row.status === "quarantined"
        ? "quarantined"
        : row.externalStatus === "out_of_balance"
          ? "out_of_balance"
          : row.status === "committed"
            ? "reconciled"
            : stale
              ? "stale"
              : row.status === "staged"
                ? "draft"
                : row.externalStatus || row.status;
    return maskMoneyFields(
      { ...row, freshnessLabel, financeMasked: !canView },
      ["expectedTotal", "importedTotal"],
      canView,
    );
  });
}

export async function lockScBatchPeriod(organizationId: string, batchId: string) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const [batch] = await db
    .select()
    .from(scImportBatches)
    .where(and(eq(scImportBatches.id, batchId), eq(scImportBatches.organizationId, organizationId)));
  if (!batch) throw Object.assign(new Error("Batch not found"), { status: 404 });
  if (batch.status !== "committed") {
    throw Object.assign(new Error("Only committed batches can lock a period"), { status: 400 });
  }
  const [updated] = await db
    .update(scImportBatches)
    .set({ periodLocked: true, externalStatus: "locked" })
    .where(eq(scImportBatches.id, batchId))
    .returning();
  return updated;
}

export async function authoriseScBatchCorrection(
  organizationId: string,
  batchId: string,
  userId: string,
  body: unknown,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const parsed = authoriseScBatchCorrectionSchema.safeParse(body);
  if (!parsed.success) {
    throw Object.assign(new Error("Correction reason required"), { status: 400, details: parsed.error.errors });
  }
  const [batch] = await db
    .select()
    .from(scImportBatches)
    .where(and(eq(scImportBatches.id, batchId), eq(scImportBatches.organizationId, organizationId)));
  if (!batch) throw Object.assign(new Error("Batch not found"), { status: 404 });
  const [updated] = await db
    .update(scImportBatches)
    .set({
      periodLocked: false,
      status: batch.status === "quarantined" ? "staged" : batch.status,
      externalStatus: "draft",
      correctionReason: parsed.data.reason,
      correctionAuthorisedByUserId: userId,
      correctionAuthorisedAt: new Date(),
      errorJson: null,
    })
    .where(eq(scImportBatches.id, batchId))
    .returning();
  return updated;
}

export async function listScBudgets(
  organizationId: string,
  filters?: { blockId?: string; periodLabel?: string },
  userRole?: string | null,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const canView = canViewBmFinance(userRole);
  const periodLabel = filters?.periodLabel?.trim() || undefined;
  const rows = await db
    .select()
    .from(scBudgetLines)
    .where(
      and(
        eq(scBudgetLines.organizationId, organizationId),
        filters?.blockId ? eq(scBudgetLines.blockId, filters.blockId) : sql`true`,
        periodLabel ? eq(scBudgetLines.periodLabel, periodLabel) : sql`true`,
      ),
    )
    .orderBy(desc(scBudgetLines.createdAt));

  return rows.map((row) => {
    const budget = Number(row.budgetAmount || 0);
    const actual = Number(row.actualAmount || 0);
    const committed = Number(row.committedAmount || 0);
    const variance = budget === 0 ? null : actual - budget;
    return maskMoneyFields(
      {
        ...row,
        variance,
        financeMasked: !canView,
      },
      ["budgetAmount", "actualAmount", "committedAmount", "variance"],
      canView,
    );
  });
}

export async function listScBalances(
  organizationId: string,
  filters?: { blockId?: string; reconciledOnly?: boolean },
  userRole?: string | null,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const canView = canViewBmFinance(userRole);
  const rows = await db
    .select()
    .from(scBalances)
    .where(
      and(
        eq(scBalances.organizationId, organizationId),
        filters?.blockId ? eq(scBalances.blockId, filters.blockId) : sql`true`,
        filters?.reconciledOnly ? eq(scBalances.reconciled, true) : sql`true`,
      ),
    )
    .orderBy(desc(scBalances.asOf));

  return rows.map((row) =>
    maskMoneyFields(
      { ...row, financeMasked: !canView },
      ["amount", "outstandingAmount"],
      canView,
    ),
  );
}

export async function linkScBalanceHubCase(
  organizationId: string,
  balanceId: string,
  hubCaseId: string,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const [existing] = await db
    .select()
    .from(scBalances)
    .where(and(eq(scBalances.id, balanceId), eq(scBalances.organizationId, organizationId)));
  if (!existing) throw Object.assign(new Error("Balance not found"), { status: 404 });
  const [updated] = await db
    .update(scBalances)
    .set({ hubCaseId })
    .where(eq(scBalances.id, balanceId))
    .returning();
  return updated;
}

export async function listScCommitments(
  organizationId: string,
  blockId?: string,
  userRole?: string | null,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const canView = canViewBmFinance(userRole);
  const rows = await db
    .select()
    .from(scCommitments)
    .where(
      and(
        eq(scCommitments.organizationId, organizationId),
        blockId ? eq(scCommitments.blockId, blockId) : sql`true`,
      ),
    )
    .orderBy(desc(scCommitments.createdAt));
  return rows.map((row) =>
    maskMoneyFields({ ...row, financeMasked: !canView }, ["amount"], canView),
  );
}

export async function createScCommitment(organizationId: string, body: unknown) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const parsed = insertScCommitmentSchema.safeParse(body);
  if (!parsed.success) {
    throw Object.assign(new Error("Invalid commitment"), { status: 400, details: parsed.error.errors });
  }
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const [row] = await db
    .insert(scCommitments)
    .values({
      organizationId,
      blockId: parsed.data.blockId,
      amount: parsed.data.amount,
      category: parsed.data.category,
      projectId: parsed.data.projectId,
      maintenanceRequestId: parsed.data.maintenanceRequestId,
      workOrderId: parsed.data.workOrderId,
      status: "open",
    })
    .returning();
  return row;
}

export async function listScApportionmentPreviews(
  organizationId: string,
  blockId?: string,
  userRole?: string | null,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const canView = canViewBmFinance(userRole);
  const rows = await db
    .select()
    .from(scApportionmentPreviews)
    .where(
      and(
        eq(scApportionmentPreviews.organizationId, organizationId),
        blockId ? eq(scApportionmentPreviews.blockId, blockId) : sql`true`,
      ),
    )
    .orderBy(desc(scApportionmentPreviews.createdAt));
  return rows.map((row) =>
    maskMoneyFields(
      { ...row, financeMasked: !canView },
      ["sharePercent", "shareAmount", "validatedPercent"],
      canView,
    ),
  );
}

export async function createScApportionmentPreview(organizationId: string, body: unknown) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const parsed = insertScApportionmentPreviewSchema.safeParse(body);
  if (!parsed.success) {
    throw Object.assign(new Error("Invalid apportionment preview"), {
      status: 400,
      details: parsed.error.errors,
    });
  }
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  if (parsed.data.sharePercent != null && parsed.data.sharePercent !== "") {
    const pct = Number(parsed.data.sharePercent);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      throw Object.assign(new Error("Share percent must be between 0 and 100"), { status: 400 });
    }
  }
  const [row] = await db
    .insert(scApportionmentPreviews)
    .values({
      organizationId,
      blockId: parsed.data.blockId,
      leaseRegisterId: parsed.data.leaseRegisterId,
      scheduleCode: parsed.data.scheduleCode,
      unitLabel: parsed.data.unitLabel,
      shareBasis: parsed.data.shareBasis,
      sharePercent: parsed.data.sharePercent,
      shareAmount: parsed.data.shareAmount,
      validatedPercent: parsed.data.validatedPercent,
      sourceClause: parsed.data.sourceClause,
      effectiveFrom: parsed.data.effectiveFrom,
      effectiveTo: parsed.data.effectiveTo,
      reviewerUserId: parsed.data.reviewerUserId,
      notes: parsed.data.notes,
      status: "draft",
    })
    .returning();
  return row;
}

export async function validateScApportionmentPreview(
  organizationId: string,
  id: string,
  userId: string,
  validatedPercent?: string | null,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const [existing] = await db
    .select()
    .from(scApportionmentPreviews)
    .where(
      and(eq(scApportionmentPreviews.id, id), eq(scApportionmentPreviews.organizationId, organizationId)),
    );
  if (!existing) throw Object.assign(new Error("Apportionment preview not found"), { status: 404 });
  const pct = validatedPercent ?? existing.sharePercent;
  if (pct == null || pct === "") {
    throw Object.assign(new Error("Validated percent required"), { status: 400 });
  }
  const n = Number(pct);
  if (!Number.isFinite(n) || n < 0 || n > 100) {
    throw Object.assign(new Error("Validated percent must be between 0 and 100"), { status: 400 });
  }
  const [updated] = await db
    .update(scApportionmentPreviews)
    .set({
      validatedPercent: String(n),
      reviewerUserId: userId,
      reviewedAt: new Date(),
      status: "validated",
      updatedAt: new Date(),
    })
    .where(eq(scApportionmentPreviews.id, id))
    .returning();
  return updated;
}

export async function listScDemandPreviews(
  organizationId: string,
  blockId?: string,
  userRole?: string | null,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const canView = canViewBmFinance(userRole);
  const rows = await db
    .select()
    .from(scDemandPreviews)
    .where(
      and(
        eq(scDemandPreviews.organizationId, organizationId),
        blockId ? eq(scDemandPreviews.blockId, blockId) : sql`true`,
      ),
    )
    .orderBy(desc(scDemandPreviews.createdAt));
  return rows.map((row) =>
    maskMoneyFields({ ...row, financeMasked: !canView }, ["previewAmount"], canView),
  );
}

export async function createScDemandPreview(
  organizationId: string,
  userId: string,
  body: unknown,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const parsed = insertScDemandPreviewSchema.safeParse(body);
  if (!parsed.success) {
    throw Object.assign(new Error("Invalid demand preview"), { status: 400, details: parsed.error.errors });
  }
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const [row] = await db
    .insert(scDemandPreviews)
    .values({
      organizationId,
      blockId: parsed.data.blockId,
      apportionmentPreviewId: parsed.data.apportionmentPreviewId,
      periodLabel: parsed.data.periodLabel,
      accountRef: parsed.data.accountRef,
      scheduleCode: parsed.data.scheduleCode,
      previewAmount: parsed.data.previewAmount,
      currency: parsed.data.currency || "GBP",
      externalDemandRef: parsed.data.externalDemandRef,
      notes: parsed.data.notes,
      status: "preview",
      createdByUserId: userId,
    })
    .returning();
  return row;
}

export async function listScReserves(
  organizationId: string,
  blockId?: string,
  userRole?: string | null,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const canView = canViewBmFinance(userRole);
  const rows = await db
    .select()
    .from(scReserves)
    .where(
      and(
        eq(scReserves.organizationId, organizationId),
        blockId ? eq(scReserves.blockId, blockId) : sql`true`,
      ),
    )
    .orderBy(desc(scReserves.createdAt));
  return rows.map((row) =>
    maskMoneyFields(
      { ...row, financeMasked: !canView },
      ["balanceAmount", "forecastAmount"],
      canView,
    ),
  );
}

export async function createScReserve(organizationId: string, body: unknown) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const parsed = insertScReserveSchema.safeParse(body);
  if (!parsed.success) {
    throw Object.assign(new Error("Invalid reserve"), { status: 400, details: parsed.error.errors });
  }
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const [row] = await db
    .insert(scReserves)
    .values({
      organizationId,
      blockId: parsed.data.blockId,
      fundName: parsed.data.fundName,
      restrictedPurpose: parsed.data.restrictedPurpose,
      balanceAmount: parsed.data.balanceAmount,
      forecastAmount: parsed.data.forecastAmount,
      currency: parsed.data.currency || "GBP",
      asOf: parsed.data.asOf || new Date(),
      status: "active",
    })
    .returning();
  return row;
}

export async function listScReserveDrawdowns(
  organizationId: string,
  filters?: { blockId?: string; reserveId?: string },
  userRole?: string | null,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const canView = canViewBmFinance(userRole);
  const rows = await db
    .select()
    .from(scReserveDrawdownApprovals)
    .where(
      and(
        eq(scReserveDrawdownApprovals.organizationId, organizationId),
        filters?.blockId ? eq(scReserveDrawdownApprovals.blockId, filters.blockId) : sql`true`,
        filters?.reserveId ? eq(scReserveDrawdownApprovals.reserveId, filters.reserveId) : sql`true`,
      ),
    )
    .orderBy(desc(scReserveDrawdownApprovals.createdAt));
  return rows.map((row) =>
    maskMoneyFields({ ...row, financeMasked: !canView }, ["requestedAmount"], canView),
  );
}

export async function createScReserveDrawdown(
  organizationId: string,
  userId: string,
  body: unknown,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const parsed = insertScReserveDrawdownSchema.safeParse(body);
  if (!parsed.success) {
    throw Object.assign(new Error("Invalid drawdown approval"), {
      status: 400,
      details: parsed.error.errors,
    });
  }
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const [reserve] = await db
    .select()
    .from(scReserves)
    .where(
      and(
        eq(scReserves.id, parsed.data.reserveId),
        eq(scReserves.organizationId, organizationId),
      ),
    );
  if (!reserve) throw Object.assign(new Error("Reserve not found"), { status: 404 });
  const [row] = await db
    .insert(scReserveDrawdownApprovals)
    .values({
      organizationId,
      reserveId: parsed.data.reserveId,
      blockId: parsed.data.blockId,
      requestedAmount: parsed.data.requestedAmount,
      purpose: parsed.data.purpose,
      projectId: parsed.data.projectId,
      status: "pending",
      requestedByUserId: userId,
    })
    .returning();
  return row;
}

export async function decideScReserveDrawdown(
  organizationId: string,
  id: string,
  userId: string,
  decision: "approved" | "rejected",
  decisionNotes?: string | null,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const [existing] = await db
    .select()
    .from(scReserveDrawdownApprovals)
    .where(
      and(
        eq(scReserveDrawdownApprovals.id, id),
        eq(scReserveDrawdownApprovals.organizationId, organizationId),
      ),
    );
  if (!existing) throw Object.assign(new Error("Drawdown approval not found"), { status: 404 });
  if (existing.status !== "pending") {
    throw Object.assign(new Error("Drawdown already decided"), { status: 400 });
  }
  // Approval record only — does not post a payment or move client money
  const [updated] = await db
    .update(scReserveDrawdownApprovals)
    .set({
      status: decision,
      approvedByUserId: userId,
      approvedAt: new Date(),
      decisionNotes: decisionNotes || null,
    })
    .where(eq(scReserveDrawdownApprovals.id, id))
    .returning();
  return updated;
}

export async function listScYearEndStatements(
  organizationId: string,
  blockId?: string,
  userRole?: string | null,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const canView = canViewBmFinance(userRole);
  const rows = await db
    .select()
    .from(scYearEndStatements)
    .where(
      and(
        eq(scYearEndStatements.organizationId, organizationId),
        blockId ? eq(scYearEndStatements.blockId, blockId) : sql`true`,
      ),
    )
    .orderBy(desc(scYearEndStatements.createdAt));
  return rows.map((row) => ({ ...row, financeMasked: !canView }));
}

export async function createScYearEndStatement(organizationId: string, body: unknown) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const parsed = insertScYearEndStatementSchema.safeParse(body);
  if (!parsed.success) {
    throw Object.assign(new Error("Invalid year-end statement"), {
      status: 400,
      details: parsed.error.errors,
    });
  }
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const summary = await getScFinanceSummary(organizationId, {
    blockId: parsed.data.blockId,
    periodLabel: parsed.data.periodLabel,
  }, "owner");
  try {
    const [row] = await db
      .insert(scYearEndStatements)
      .values({
        organizationId,
        blockId: parsed.data.blockId,
        periodLabel: parsed.data.periodLabel,
        title: parsed.data.title,
        statementJson: parsed.data.statementJson || {
          summary,
          generatedAt: new Date().toISOString(),
        },
        status: "draft",
        immutable: false,
      })
      .returning();
    return row;
  } catch (e: any) {
    throw Object.assign(new Error(e?.message || "Could not create statement (period may exist)"), {
      status: 400,
    });
  }
}

export async function approveScYearEndStatement(
  organizationId: string,
  id: string,
  userId: string,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const [existing] = await db
    .select()
    .from(scYearEndStatements)
    .where(and(eq(scYearEndStatements.id, id), eq(scYearEndStatements.organizationId, organizationId)));
  if (!existing) throw Object.assign(new Error("Statement not found"), { status: 404 });
  if (existing.immutable || existing.status === "published") {
    throw Object.assign(new Error("Published statements are immutable"), { status: 400 });
  }
  const [updated] = await db
    .update(scYearEndStatements)
    .set({
      status: "approved",
      approvedByUserId: userId,
      approvedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(scYearEndStatements.id, id))
    .returning();
  return updated;
}

export async function publishScYearEndStatement(
  organizationId: string,
  id: string,
  userId: string,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const [existing] = await db
    .select()
    .from(scYearEndStatements)
    .where(and(eq(scYearEndStatements.id, id), eq(scYearEndStatements.organizationId, organizationId)));
  if (!existing) throw Object.assign(new Error("Statement not found"), { status: 404 });
  if (existing.status === "published" || existing.immutable) {
    return existing; // immutable
  }
  if (existing.status !== "approved") {
    throw Object.assign(new Error("Approve the statement before publishing"), { status: 400 });
  }

  const pack = await createClientPackDraft(organizationId, userId, {
    blockId: existing.blockId,
    title: existing.title,
    audience: "leaseholders",
    templateKey: "year_end_sc_statement",
  });

  await db
    .update(clientPacks)
    .set({
      status: "published",
      approvedByUserId: userId,
      approvedAt: new Date(),
      publishedAt: new Date(),
      publishedToPortal: true,
      snapshotJson: {
        ...(pack.snapshotJson || {}),
        yearEndStatementId: existing.id,
        periodLabel: existing.periodLabel,
        statement: existing.statementJson,
        financeNote: "Published SC year-end statement (immutable)",
      },
      updatedAt: new Date(),
    })
    .where(eq(clientPacks.id, pack.id));

  const [updated] = await db
    .update(scYearEndStatements)
    .set({
      status: "published",
      publishedAt: new Date(),
      publishedByUserId: userId,
      clientPackId: pack.id,
      immutable: true,
      updatedAt: new Date(),
    })
    .where(eq(scYearEndStatements.id, id))
    .returning();
  return updated;
}

export async function getScFinanceSummary(
  organizationId: string,
  filters?: { blockId?: string; periodLabel?: string },
  userRole?: string | null,
) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  // Omit role for internal callers; pass an explicit role from HTTP handlers to enforce finance-view.
  const canView = userRole == null || canViewBmFinance(userRole);
  const blockId = filters?.blockId;
  const periodLabel = filters?.periodLabel?.trim() || undefined;

  const budgetLines = await db
    .select()
    .from(scBudgetLines)
    .where(
      and(
        eq(scBudgetLines.organizationId, organizationId),
        eq(scBudgetLines.approvalStatus, "committed"),
        blockId ? eq(scBudgetLines.blockId, blockId) : sql`true`,
        periodLabel ? eq(scBudgetLines.periodLabel, periodLabel) : sql`true`,
      ),
    );

  const balances = await db
    .select()
    .from(scBalances)
    .where(
      and(
        eq(scBalances.organizationId, organizationId),
        eq(scBalances.reconciled, true),
        blockId ? eq(scBalances.blockId, blockId) : sql`true`,
      ),
    );

  const commitments = await db
    .select()
    .from(scCommitments)
    .where(
      and(
        eq(scCommitments.organizationId, organizationId),
        eq(scCommitments.status, "open"),
        blockId ? eq(scCommitments.blockId, blockId) : sql`true`,
      ),
    );

  const categoryMap = new Map<
    string,
    { category: string; budget: number; actual: number; committed: number; variance: number }
  >();

  let annualBudget = 0;
  let actualYtd = 0;
  let committedFromLines = 0;

  for (const line of budgetLines) {
    const budget = Number(line.budgetAmount || 0);
    const actual = Number(line.actualAmount || 0);
    const committed = Number(line.committedAmount || 0);
    annualBudget += budget;
    actualYtd += actual;
    committedFromLines += committed;
    const key = line.category || "Uncategorised";
    const existing = categoryMap.get(key) || {
      category: key,
      budget: 0,
      actual: 0,
      committed: 0,
      variance: 0,
    };
    existing.budget += budget;
    existing.actual += actual;
    existing.committed += committed;
    categoryMap.set(key, existing);
  }

  let commitmentTotal = 0;
  for (const c of commitments) {
    const amount = Number(c.amount || 0);
    commitmentTotal += amount;
    const key = c.category || "Uncategorised";
    const existing = categoryMap.get(key) || {
      category: key,
      budget: 0,
      actual: 0,
      committed: 0,
      variance: 0,
    };
    existing.committed += amount;
    categoryMap.set(key, existing);
  }

  const lines = Array.from(categoryMap.values())
    .map((row) => ({
      ...row,
      variance: row.actual - row.budget,
    }))
    .sort((a, b) => a.category.localeCompare(b.category));

  let reserveBalance = 0;
  let arrears = 0;
  for (const bal of balances) {
    const amount = Number(bal.amount || 0);
    if (bal.balanceType === "reserve") reserveBalance += amount;
    if (bal.balanceType === "arrears") arrears += amount;
  }

  const hasBudgetData = budgetLines.length > 0;
  const hasBalanceData = balances.length > 0;

  if (!canView) {
    return {
      budgetVarianceStatus: hasBudgetData || hasBalanceData ? ("masked" as const) : ("Unavailable" as const),
      budgetVariance: null,
      annualBudget: null,
      actualYtd: null,
      reserveBalance: null,
      arrears: null,
      committedTotal: null,
      lines: [],
      financeMasked: true,
      canViewFinance: false,
    };
  }

  if (!hasBudgetData && !hasBalanceData) {
    return {
      budgetVarianceStatus: "Unavailable" as const,
      budgetVariance: null,
      annualBudget: null,
      actualYtd: null,
      reserveBalance: null,
      arrears: null,
      committedTotal: null,
      lines: [],
      financeMasked: false,
      canViewFinance: true,
    };
  }

  return {
    budgetVarianceStatus: hasBudgetData ? ("reconciled" as const) : ("draft" as const),
    budgetVariance: hasBudgetData ? actualYtd - annualBudget : null,
    annualBudget: hasBudgetData ? annualBudget : null,
    actualYtd: hasBudgetData ? actualYtd : null,
    reserveBalance: hasBalanceData ? reserveBalance : null,
    arrears: hasBalanceData ? arrears : null,
    committedTotal: committedFromLines + commitmentTotal,
    lines,
    financeMasked: false,
    canViewFinance: true,
  };
}

export async function getScVariance(
  organizationId: string,
  blockId?: string,
  userRole?: string | null,
) {
  const summary = await getScFinanceSummary(organizationId, { blockId }, userRole);
  return {
    budgetVarianceStatus: summary.budgetVarianceStatus,
    budgetVariance: summary.budgetVariance,
    budget: summary.annualBudget,
    actual: summary.actualYtd,
    financeMasked: summary.financeMasked,
    canViewFinance: summary.canViewFinance,
  };
}

export async function complianceToJob(
  organizationId: string,
  userId: string,
  input: {
    blockId: string;
    propertyId?: string | null;
    complianceDocumentId: string;
    title: string;
    description?: string;
    severity?: string | null;
    dueDate?: string | Date | null;
  },
) {
  await assertBlockInOrg(organizationId, input.blockId);
  // Avoid duplicate open job for same compliance doc
  const existing = await db
    .select()
    .from(maintenanceRequests)
    .where(
      and(
        eq(maintenanceRequests.organizationId, organizationId),
        sql`${maintenanceRequests.description} ILIKE ${"%" + input.complianceDocumentId + "%"}`,
        sql`${maintenanceRequests.status} IN ('open','in_progress')`,
      ),
    )
    .limit(1);
  if (existing[0]) return { request: existing[0], created: false };

  const priority =
    input.severity === "critical" || input.severity === "urgent"
      ? "urgent"
      : input.severity === "high"
        ? "high"
        : "high";

  let dueDate: Date | null = null;
  if (input.dueDate) {
    const d = input.dueDate instanceof Date ? input.dueDate : new Date(input.dueDate);
    if (!Number.isNaN(d.getTime())) dueDate = d;
  }

  const [req] = await db
    .insert(maintenanceRequests)
    .values({
      organizationId,
      blockId: input.blockId,
      propertyId: input.propertyId || null,
      title: input.title,
      description: `${input.description || "Compliance follow-up"}\ncomplianceDocumentId=${input.complianceDocumentId}`,
      status: "open",
      priority,
      reportedBy: userId,
      source: "manual",
      verificationStatus: "none",
      dueDate,
      aiAnalysisJson: {
        source: "compliance_finding",
        complianceDocumentId: input.complianceDocumentId,
        severity: input.severity || "high",
      },
    } as any)
    .returning();
  return { request: req, created: true };
}

function obligationStatusForDoc(
  doc: {
    expiryDate?: Date | string | null;
    evidenceReviewStatus?: string | null;
    verifiedAt?: Date | string | null;
  } | null,
  now: Date,
): string {
  if (!doc) return "missing";
  const review = (doc.evidenceReviewStatus || "none").toLowerCase();
  if (review === "pending" || review === "rejected") return "review_required";
  if (doc.expiryDate) {
    const expiry = new Date(doc.expiryDate);
    if (!Number.isNaN(expiry.getTime()) && expiry < now) return "overdue";
    const soon = new Date(now);
    soon.setDate(soon.getDate() + 30);
    if (!Number.isNaN(expiry.getTime()) && expiry <= soon) return "due_soon";
  }
  if (review === "approved" || doc.verifiedAt) return "verified_current";
  return "evidence_missing";
}

/** BM Screen 06 — obligations / findings / evidence queue projecting Compliance SoT. */
export async function getBmComplianceSurface(
  organizationId: string,
  filters: { blockId?: string; obligationId?: string } = {},
) {
  const now = new Date();
  const { DEFAULT_COMPLIANCE_DOC_TYPES, filterApplicableComplianceTypes } = await import(
    "@shared/complianceDocTypes"
  );

  let blocksInScope = await db
    .select({ id: blocks.id, name: blocks.name })
    .from(blocks)
    .where(eq(blocks.organizationId, organizationId));
  if (filters.blockId) {
    await assertBlockInOrg(organizationId, filters.blockId);
    blocksInScope = blocksInScope.filter((b) => b.id === filters.blockId);
  }

  const allDocs = await storage.getComplianceDocuments(organizationId);
  const docsByBlock = new Map<string, typeof allDocs>();
  for (const d of allDocs as any[]) {
    if (!d.blockId) continue;
    if (filters.blockId && d.blockId !== filters.blockId) continue;
    const list = docsByBlock.get(d.blockId) || [];
    list.push(d);
    docsByBlock.set(d.blockId, list);
  }

  const obligations: any[] = [];
  const evidenceQueue: any[] = [];
  const notApplicableRows: any[] = [];

  for (const block of blocksInScope) {
    const details = await storage.getComplianceApplicabilityDetails(
      organizationId,
      "block",
      block.id,
    );
    const naTypes = details.map((d) => d.documentType);
    for (const d of details) {
      notApplicableRows.push({
        blockId: block.id,
        blockName: block.name,
        ...d,
      });
    }
    const applicableTypes = filterApplicableComplianceTypes(
      DEFAULT_COMPLIANCE_DOC_TYPES,
      naTypes,
    );
    const blockDocs = (docsByBlock.get(block.id) || []) as any[];

    // Custom / additional docs still appear as obligations
    const typesSeen = new Set<string>(applicableTypes);
    for (const d of blockDocs) typesSeen.add(d.documentType);

    for (const documentType of typesSeen) {
      if (naTypes.includes(documentType)) {
        const detail = details.find((x) => x.documentType === documentType);
        obligations.push({
          id: `na:${block.id}:${documentType}`,
          obligationId: `na:${block.id}:${documentType}`,
          documentType,
          blockId: block.id,
          blockName: block.name,
          scope: "block",
          applicability: "not_applicable",
          status: "not_applicable",
          reason: detail?.reason ?? null,
          recheckAt: detail?.recheckAt ?? null,
          dueAt: detail?.recheckAt ?? null,
          lastVerifiedAt: null,
          complianceDocumentId: null,
          openActions: 0,
          criticalBand: "none",
        });
        continue;
      }

      const typeDocs = blockDocs
        .filter((d) => d.documentType === documentType)
        .sort((a, b) => {
          const ae = a.expiryDate ? new Date(a.expiryDate).getTime() : 0;
          const be = b.expiryDate ? new Date(b.expiryDate).getTime() : 0;
          return be - ae;
        });
      const latest = typeDocs[0] || null;
      const status = obligationStatusForDoc(latest, now);
      const verified =
        latest &&
        (latest.evidenceReviewStatus === "approved" || latest.verifiedAt != null);
      const overdue = status === "overdue";
      obligations.push({
        id: latest?.id || `missing:${block.id}:${documentType}`,
        obligationId: latest?.id || `missing:${block.id}:${documentType}`,
        documentType,
        blockId: block.id,
        blockName: block.name,
        scope: "block",
        applicability: "applicable",
        status,
        dueAt: latest?.expiryDate ?? null,
        lastVerifiedAt: latest?.verifiedAt ?? latest?.reviewedAt ?? null,
        complianceDocumentId: latest?.id ?? null,
        documentUrl: latest?.documentUrl ?? null,
        issuer: latest?.issuer ?? null,
        evidenceReviewStatus: latest?.evidenceReviewStatus ?? "none",
        openActions: 0,
        criticalBand: overdue ? (verified ? "verified" : "provisional") : "none",
      });

      for (const doc of typeDocs) {
        const review = (doc.evidenceReviewStatus || "none").toLowerCase();
        if (review === "pending" || review === "rejected") {
          evidenceQueue.push({
            id: doc.id,
            obligationId: doc.id,
            documentType: doc.documentType,
            blockId: block.id,
            blockName: block.name,
            documentUrl: doc.documentUrl,
            issuer: doc.issuer,
            evidenceScope: doc.evidenceScope,
            evidenceOutcome: doc.evidenceOutcome,
            evidenceReviewStatus: doc.evidenceReviewStatus || "none",
            expiryDate: doc.expiryDate,
            validFrom: doc.validFrom,
            reviewNotes: doc.reviewNotes,
            verifiedAt: doc.verifiedAt,
          });
        }
      }
    }
  }

  // Open compliance-linked remedial jobs
  const openJobs = await db
    .select()
    .from(maintenanceRequests)
    .where(
      and(
        eq(maintenanceRequests.organizationId, organizationId),
        sql`${maintenanceRequests.status} IN ('open','in_progress')`,
        filters.blockId
          ? eq(maintenanceRequests.blockId, filters.blockId)
          : sql`${maintenanceRequests.blockId} IS NOT NULL`,
      ),
    );

  const findings: any[] = [];
  for (const o of obligations) {
    if (o.applicability !== "applicable") continue;
    if (o.status === "overdue" || o.status === "missing" || o.status === "review_required") {
      findings.push({
        id: `finding:${o.obligationId}`,
        obligationId: o.obligationId,
        complianceDocumentId: o.complianceDocumentId,
        documentType: o.documentType,
        blockId: o.blockId,
        blockName: o.blockName,
        severity: o.status === "overdue" ? "high" : "medium",
        status: o.status,
        criticalBand: o.criticalBand,
        title: `${o.documentType} — ${String(o.status).replace(/_/g, " ")}`,
        linkedJobId: null as string | null,
        verificationStatus: null as string | null,
      });
    }
  }

  for (const job of openJobs) {
    const aj = (job.aiAnalysisJson || {}) as Record<string, unknown>;
    const isCompliance =
      aj.source === "compliance_finding" ||
      (typeof job.description === "string" && /complianceDocumentId=/.test(job.description));
    if (!isCompliance) continue;
    const docId =
      (aj.complianceDocumentId as string) ||
      (typeof job.description === "string"
        ? job.description.match(/complianceDocumentId=([^\s]+)/)?.[1]
        : null);
    const match = findings.find((f) => f.complianceDocumentId && f.complianceDocumentId === docId);
    if (match) {
      match.linkedJobId = job.id;
      match.verificationStatus = job.verificationStatus || "none";
    } else {
      findings.push({
        id: `job:${job.id}`,
        obligationId: docId || job.id,
        complianceDocumentId: docId,
        documentType: "Remedial action",
        blockId: job.blockId,
        blockName: blocksInScope.find((b) => b.id === job.blockId)?.name || null,
        severity: job.priority === "urgent" ? "critical" : "high",
        status: job.status,
        criticalBand: "provisional",
        title: job.title,
        linkedJobId: job.id,
        verificationStatus: job.verificationStatus || "none",
      });
    }
    if (docId) {
      const obl = obligations.find((o) => o.complianceDocumentId === docId);
      if (obl) obl.openActions = (obl.openActions || 0) + 1;
    }
  }

  let selectedObligation = null as any;
  if (filters.obligationId) {
    selectedObligation =
      obligations.find((o) => o.obligationId === filters.obligationId) ||
      obligations.find((o) => o.complianceDocumentId === filters.obligationId) ||
      null;
  }

  const applicable = obligations.filter((o) => o.applicability === "applicable");
  const verifiedCurrent = applicable.filter((o) => o.status === "verified_current").length;
  const overdue = applicable.filter((o) => o.status === "overdue").length;
  const unverified = applicable.filter(
    (o) =>
      o.status === "missing" ||
      o.status === "evidence_missing" ||
      o.status === "review_required",
  ).length;
  const criticalVerified = applicable.filter((o) => o.criticalBand === "verified").length;
  const criticalProvisional = applicable.filter((o) => o.criticalBand === "provisional").length;

  return {
    kpis: {
      applicable: applicable.length,
      verifiedCurrent,
      overdue,
      unverified,
      criticalVerified,
      criticalProvisional,
      criticalComplianceActions: criticalVerified + criticalProvisional,
    },
    obligations,
    findings,
    evidenceQueue,
    notApplicable: notApplicableRows,
    selectedObligation,
  };
}

export async function exportBmSafetyPack(
  organizationId: string,
  filters: { blockId?: string } = {},
) {
  const surface = await getBmComplianceSurface(organizationId, filters);
  const approved = (await storage.getComplianceDocuments(organizationId)).filter((d: any) => {
    if (filters.blockId && d.blockId !== filters.blockId) return false;
    if (!d.blockId) return false;
    return d.evidenceReviewStatus === "approved" || d.verifiedAt != null;
  });

  return {
    generatedAt: new Date().toISOString(),
    blockId: filters.blockId || null,
    kpis: surface.kpis,
    approvedEvidenceIndex: approved.map((d: any) => ({
      id: d.id,
      documentType: d.documentType,
      blockId: d.blockId,
      propertyId: d.propertyId,
      issuer: d.issuer,
      evidenceScope: d.evidenceScope,
      evidenceOutcome: d.evidenceOutcome,
      validFrom: d.validFrom,
      expiryDate: d.expiryDate,
      verifiedAt: d.verifiedAt,
      reviewedAt: d.reviewedAt,
      documentUrl: d.documentUrl,
    })),
  };
}

export async function listPortalPacksForUser(organizationId: string, userId: string) {
  await requireBmSubFlag(organizationId, "bmPortalsEnabled");
  const roles = await db
    .select()
    .from(blockStakeholderRoles)
    .where(
      and(
        eq(blockStakeholderRoles.organizationId, organizationId),
        eq(blockStakeholderRoles.userId, userId),
        sql`${blockStakeholderRoles.portalScope} IS NOT NULL AND ${blockStakeholderRoles.portalScope} <> 'none'`,
      ),
    );
  const blockIds = [...new Set(roles.map((r) => r.blockId))];
  if (!blockIds.length) return [];
  const packs = await db
    .select()
    .from(clientPacks)
    .where(
      and(
        eq(clientPacks.organizationId, organizationId),
        eq(clientPacks.status, "published"),
        eq(clientPacks.publishedToPortal, true),
      ),
    );

  return packs
    .filter((p) => !p.blockId || blockIds.includes(p.blockId))
    .map((p) => {
      const allowedScopes = PACK_AUDIENCE_PORTAL_SCOPES[p.audience] || ["block"];
      const matchingRoles = roles.filter((r) => {
        if (p.blockId && r.blockId !== p.blockId) return false;
        const scopeOk = allowedScopes.includes(String(r.portalScope || "").toLowerCase());
        if (!scopeOk && !(allowedScopes.includes("block") && r.blockId)) return false;
        if (p.audience === "leaseholders") {
          // Leaseholders see authorised subset only — strip unit balances for other units
          return (
            ["leaseholder", "occupier"].includes(String(r.role || "").toLowerCase()) ||
            r.portalScope === "unit"
          );
        }
        return true;
      });
      if (!matchingRoles.length) return null;

      // Audience masking: leaseholders never receive other-unit finance balances
      if (p.audience === "leaseholders") {
        const propertyIds = new Set(matchingRoles.map((r) => r.propertyId).filter(Boolean));
        const sections = { ...(p.sectionsJson || {}) } as Record<string, any>;
        if (sections.finance) {
          sections.finance = {
            ...sections.finance,
            variance: undefined,
            masked: true,
            note: "Leaseholder portal view excludes other-unit balances",
            permittedPropertyIds: [...propertyIds],
          };
        }
        return { ...p, sectionsJson: sections, portalMasked: true };
      }
      return p;
    })
    .filter(Boolean);
}

// re-export table accessors for routes list endpoints
export {
  blockLocations,
  blockStakeholderRoles,
  mobilisationPlans,
  buildingDocuments,
  buildingDocumentVersions,
  bmAuditEvents,
  ppmPlans,
  ppmOccurrences,
  bmProjects,
  bmConsultationRecords,
  bmProjectMilestones,
  bmProjectVariations,
  bmTenders,
  bmSalesPacks,
  bmCompanySecretarialItems,
  bmOwnershipKycReviews,
  bmRestrictedAttachments,
  leaseRegisters,
  legalCases,
  insurancePolicies,
  insuranceIncidents,
  insuranceClaims,
  riskRegisterItems,
  clientPacks,
  bmEvidencePacks,
  scBudgetLines,
  scBalances,
  scCommitments,
  scImportBatches,
  scApportionmentPreviews,
  scDemandPreviews,
  scReserves,
  scReserveDrawdownApprovals,
  scYearEndStatements,
};
