import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import { assetInventory, maintenanceRequests } from "@shared/schema";
import {
  blockLocations,
  blockStakeholderRoles,
  buildingDocuments,
  buildingDocumentVersions,
  bmConsultationRecords,
  bmProjects,
  bmTenders,
  clientPacks,
  insuranceClaims,
  insuranceIncidents,
  insurancePolicies,
  leaseRegisters,
  legalCases,
  mobilisationItems,
  mobilisationPlans,
  mobilisationTemplates,
  ppmOccurrences,
  ppmPlans,
  riskRegisterItems,
  scBalances,
  scBudgetLines,
  scImportBatches,
  insertBlockLocationSchema,
  insertBmProjectSchema,
  insertBuildingDocumentSchema,
  insertClientPackSchema,
  insertInsurancePolicySchema,
  insertLegalCaseSchema,
  insertMobilisationPlanSchema,
  insertPpmPlanSchema,
  insertRiskItemSchema,
  insertScBudgetLineSchema,
  insertStakeholderRoleSchema,
} from "@shared/blockManagementSchema";
import { DEFAULT_MOBILISATION_WORKSTREAMS, addRecurrence, newQrToken } from "./defaults";

export { newQrToken };

export async function assertBlockInOrg(organizationId: string, blockId: string) {
  const block = await storage.getBlock(blockId);
  if (!block || block.organizationId !== organizationId) {
    throw Object.assign(new Error("Block not found"), { status: 404 });
  }
  return block;
}

export async function requireBmSubFlag(
  organizationId: string,
  flag: "bmPpmEnabled" | "bmS20Enabled" | "bmFinanceImportEnabled" | "bmPortalsEnabled",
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
export async function listLocations(organizationId: string, blockId: string) {
  await assertBlockInOrg(organizationId, blockId);
  return db
    .select()
    .from(blockLocations)
    .where(and(eq(blockLocations.organizationId, organizationId), eq(blockLocations.blockId, blockId)))
    .orderBy(blockLocations.sortOrder, blockLocations.name);
}

export async function createLocation(organizationId: string, body: unknown) {
  const parsed = insertBlockLocationSchema.safeParse(body);
  if (!parsed.success) throw Object.assign(new Error("Invalid location"), { status: 400, details: parsed.error.errors });
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const [row] = await db
    .insert(blockLocations)
    .values({ ...parsed.data, organizationId })
    .returning();
  return row;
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

/** Stakeholders */
export async function listStakeholders(organizationId: string, blockId: string) {
  await assertBlockInOrg(organizationId, blockId);
  return db
    .select()
    .from(blockStakeholderRoles)
    .where(
      and(
        eq(blockStakeholderRoles.organizationId, organizationId),
        eq(blockStakeholderRoles.blockId, blockId),
      ),
    )
    .orderBy(desc(blockStakeholderRoles.effectiveFrom));
}

export async function createStakeholder(organizationId: string, body: unknown) {
  const parsed = insertStakeholderRoleSchema.safeParse(body);
  if (!parsed.success) throw Object.assign(new Error("Invalid stakeholder"), { status: 400, details: parsed.error.errors });
  if (!parsed.data.contactId && !parsed.data.userId) {
    throw Object.assign(new Error("contactId or userId required"), { status: 400 });
  }
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const [row] = await db
    .insert(blockStakeholderRoles)
    .values({ ...parsed.data, organizationId })
    .returning();
  return row;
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

export async function createMobilisationPlan(organizationId: string, body: unknown) {
  const parsed = insertMobilisationPlanSchema.safeParse(body);
  if (!parsed.success) throw Object.assign(new Error("Invalid plan"), { status: 400, details: parsed.error.errors });
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const template = parsed.data.templateId
    ? (
        await db
          .select()
          .from(mobilisationTemplates)
          .where(eq(mobilisationTemplates.id, parsed.data.templateId))
          .limit(1)
      )[0]
    : await ensureDefaultTemplate(organizationId);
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
  const required = items.filter((i) => i.required && i.status !== "not_applicable");
  const complete = required.filter((i) => i.status === "complete");
  const criticalMissing = items.filter(
    (i) => i.required && i.severity === "critical" && i.status !== "complete" && i.status !== "not_applicable",
  );
  return {
    ...plan,
    items,
    readinessPercent: required.length ? Math.round((complete.length / required.length) * 100) : 0,
    criticalBlockers: criticalMissing.length,
  };
}

export async function patchMobilisationItem(
  organizationId: string,
  itemId: string,
  patch: Partial<{
    status: string;
    responsibleUserId: string | null;
    dueAt: Date | null;
    comments: string | null;
    complianceDocumentId: string | null;
    inspectionId: string | null;
    maintenanceRequestId: string | null;
    hubCaseId: string | null;
    buildingDocumentId: string | null;
  }>,
) {
  const [existing] = await db
    .select()
    .from(mobilisationItems)
    .where(and(eq(mobilisationItems.id, itemId), eq(mobilisationItems.organizationId, organizationId)));
  if (!existing) throw Object.assign(new Error("Item not found"), { status: 404 });
  const [row] = await db
    .update(mobilisationItems)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(mobilisationItems.id, itemId))
    .returning();
  return row;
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
  } | null,
) {
  const detail = await getMobilisationPlan(organizationId, planId);
  if (detail.criticalBlockers > 0 && !exception) {
    throw Object.assign(
      new Error(
        `Complete the ${detail.criticalBlockers} critical item${detail.criticalBlockers === 1 ? "" : "s"} still marked missing, then approve again.`,
      ),
      { status: 400, code: "CRITICAL_ITEMS_PENDING" },
    );
  }
  if (detail.operationalActivatedAt) {
    return detail; // idempotent
  }
  const status = exception ? "approved_with_exceptions" : "approved";
  const [plan] = await db
    .update(mobilisationPlans)
    .set({
      status,
      approvedAt: new Date(),
      approvedByUserId: userId,
      operationalActivatedAt: new Date(),
      exceptionJson: exception
        ? { ...exception, approverUserId: userId }
        : null,
      updatedAt: new Date(),
    })
    .where(eq(mobilisationPlans.id, planId))
    .returning();

  const block = await storage.getBlock(plan.blockId);
  if (block && !block.managementStart) {
    await storage.updateBlock(plan.blockId, { managementStart: new Date(), status: "active" } as any);
  }
  return getMobilisationPlan(organizationId, planId);
}

/** Documents */
export async function createBuildingDocument(organizationId: string, userId: string, body: unknown) {
  const parsed = insertBuildingDocumentSchema.safeParse(body);
  if (!parsed.success) throw Object.assign(new Error("Invalid document"), { status: 400, details: parsed.error.errors });
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const [doc] = await db
    .insert(buildingDocuments)
    .values({
      organizationId,
      blockId: parsed.data.blockId,
      propertyId: parsed.data.propertyId,
      assetId: parsed.data.assetId,
      locationId: parsed.data.locationId,
      title: parsed.data.title,
      category: parsed.data.category || "general",
      classification: parsed.data.classification || "internal",
      ownerUserId: userId,
      complianceDocumentId: parsed.data.complianceDocumentId,
      goldenThreadApplicable: parsed.data.goldenThreadApplicable || false,
      status: "draft",
    })
    .returning();
  const [version] = await db
    .insert(buildingDocumentVersions)
    .values({
      organizationId,
      documentId: doc.id,
      versionNumber: 1,
      fileUrl: parsed.data.fileUrl,
      uploadedByUserId: userId,
    })
    .returning();
  const [updated] = await db
    .update(buildingDocuments)
    .set({ currentVersionId: version.id, updatedAt: new Date() })
    .where(eq(buildingDocuments.id, doc.id))
    .returning();
  return { ...updated, version };
}

export async function supersedeBuildingDocument(
  organizationId: string,
  documentId: string,
  userId: string,
  fileUrl: string,
  changeReason?: string,
) {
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
  const nextNum = (versions[0]?.versionNumber || 0) + 1;
  const [version] = await db
    .insert(buildingDocumentVersions)
    .values({
      organizationId,
      documentId,
      versionNumber: nextNum,
      fileUrl,
      changeReason,
      uploadedByUserId: userId,
      previousVersionId: doc.currentVersionId,
    })
    .returning();
  await db
    .update(buildingDocuments)
    .set({
      currentVersionId: version.id,
      status: "draft",
      updatedAt: new Date(),
    })
    .where(eq(buildingDocuments.id, documentId));
  if (doc.currentVersionId) {
    // prior approved remains historically via versions; mark logical doc as draft until re-approved
  }
  return version;
}

export async function approveBuildingDocument(organizationId: string, documentId: string, userId: string) {
  const [doc] = await db
    .select()
    .from(buildingDocuments)
    .where(and(eq(buildingDocuments.id, documentId), eq(buildingDocuments.organizationId, organizationId)));
  if (!doc?.currentVersionId) throw Object.assign(new Error("Document not found"), { status: 404 });
  await db
    .update(buildingDocumentVersions)
    .set({ approvedByUserId: userId, approvedAt: new Date(), effectiveAt: new Date() })
    .where(eq(buildingDocumentVersions.id, doc.currentVersionId));
  const [updated] = await db
    .update(buildingDocuments)
    .set({ status: "approved", updatedAt: new Date() })
    .where(eq(buildingDocuments.id, documentId))
    .returning();
  return updated;
}

/** PPM */
export async function createPpmPlan(organizationId: string, body: unknown) {
  await requireBmSubFlag(organizationId, "bmPpmEnabled");
  const parsed = insertPpmPlanSchema.safeParse(body);
  if (!parsed.success) throw Object.assign(new Error("Invalid PPM plan"), { status: 400, details: parsed.error.errors });
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const [plan] = await db
    .insert(ppmPlans)
    .values({
      organizationId,
      ...parsed.data,
      evidenceChecklistJson: parsed.data.evidenceChecklistJson || [],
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
    /* unique occurrence already exists */
  }
  return plan;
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
      if (occ.maintenanceRequestId) continue;
      if (!plan.ownerUserId) continue;
      const [req] = await db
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
          source: "routine",
          dueDate: occ.scheduledWindowEnd || addRecurrence(occ.scheduledWindowStart, "weekly"),
        } as any)
        .returning();
      await db
        .update(ppmOccurrences)
        .set({
          status: "emitted",
          maintenanceRequestId: req.id,
          emittedAt: new Date(),
        })
        .where(eq(ppmOccurrences.id, occ.id));
      // schedule next occurrence idempotently
      const nextStart = addRecurrence(occ.scheduledWindowStart, plan.recurrence);
      try {
        await db.insert(ppmOccurrences).values({
          organizationId,
          planId: plan.id,
          scheduledWindowStart: nextStart,
          status: "pending",
        });
      } catch {
        /* already exists */
      }
      emitted.push({ occurrenceId: occ.id, maintenanceRequestId: req.id });
    }
  }
  return { emitted };
}

/** Projects / S20 */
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

export async function awardProject(organizationId: string, projectId: string, userId: string) {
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
    if (consult.deadlineAt && new Date(consult.deadlineAt) < new Date() && consult.applicabilityDecision === "required") {
      throw Object.assign(new Error("Consultation deadline expired — flagged, not auto-approved"), { status: 400 });
    }
  }
  const [updated] = await db
    .update(bmProjects)
    .set({ stage: "awarded", updatedAt: new Date(), awardBlockedReason: null })
    .where(eq(bmProjects.id, projectId))
    .returning();
  return updated;
}

/** Legal / Insurance */
export async function createLegalCase(organizationId: string, body: unknown) {
  const parsed = insertLegalCaseSchema.safeParse(body);
  if (!parsed.success) throw Object.assign(new Error("Invalid legal case"), { status: 400, details: parsed.error.errors });
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const [row] = await db.insert(legalCases).values({ organizationId, ...parsed.data }).returning();
  return row;
}

export async function createInsurancePolicy(organizationId: string, body: unknown) {
  const parsed = insertInsurancePolicySchema.safeParse(body);
  if (!parsed.success) throw Object.assign(new Error("Invalid policy"), { status: 400, details: parsed.error.errors });
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const [row] = await db.insert(insurancePolicies).values({ organizationId, ...parsed.data }).returning();
  return row;
}

export async function createRiskItem(organizationId: string, body: unknown) {
  const parsed = insertRiskItemSchema.safeParse(body);
  if (!parsed.success) throw Object.assign(new Error("Invalid risk item"), { status: 400, details: parsed.error.errors });
  await assertBlockInOrg(organizationId, parsed.data.blockId);
  const [row] = await db.insert(riskRegisterItems).values({ organizationId, ...parsed.data }).returning();
  return row;
}

/** Client packs */
export async function createClientPackDraft(organizationId: string, userId: string, body: unknown) {
  const parsed = insertClientPackSchema.safeParse(body);
  if (!parsed.success) throw Object.assign(new Error("Invalid pack"), { status: 400, details: parsed.error.errors });
  if (parsed.data.blockId) await assertBlockInOrg(organizationId, parsed.data.blockId);

  const blocksWithStats = parsed.data.blockId
    ? [await storage.getBlockWithStats(parsed.data.blockId)]
    : await storage.getBlocksWithStats(organizationId);

  const snapshot = {
    generatedAt: new Date().toISOString(),
    blockCount: blocksWithStats.filter(Boolean).length,
    blocks: (blocksWithStats.filter(Boolean) as any[]).map((b) => ({
      id: b.id,
      name: b.name,
      complianceRate: b.stats?.complianceRate ?? null,
      overdueInspections: b.stats?.overdueInspections ?? 0,
      openMaintenance: b.openMaintenance ?? null,
    })),
    financeNote: "Budget variance unavailable until Stage 3 reconciled import",
  };

  const [pack] = await db
    .insert(clientPacks)
    .values({
      organizationId,
      blockId: parsed.data.blockId,
      title: parsed.data.title,
      audience: parsed.data.audience || "directors",
      periodStart: parsed.data.periodStart,
      periodEnd: parsed.data.periodEnd,
      templateKey: parsed.data.templateKey || "monthly_board",
      ownerUserId: userId,
      status: "draft",
      snapshotJson: snapshot,
    })
    .returning();
  return pack;
}

export async function publishClientPack(organizationId: string, packId: string, userId: string) {
  await requireBmSubFlag(organizationId, "bmPortalsEnabled");
  const [pack] = await db
    .select()
    .from(clientPacks)
    .where(and(eq(clientPacks.id, packId), eq(clientPacks.organizationId, organizationId)));
  if (!pack) throw Object.assign(new Error("Pack not found"), { status: 404 });
  if (pack.status !== "approved" && pack.status !== "review") {
    // allow approve+publish in one step from review/draft after explicit approve
  }
  if (pack.status === "published") return pack; // immutable
  const [updated] = await db
    .update(clientPacks)
    .set({
      status: "published",
      approvedByUserId: pack.approvedByUserId || userId,
      approvedAt: pack.approvedAt || new Date(),
      publishedAt: new Date(),
      publishedToPortal: true,
      updatedAt: new Date(),
    })
    .where(eq(clientPacks.id, packId))
    .returning();
  return updated;
}

/** SC finance — never writes rent tables */
export async function importScBudgetLines(organizationId: string, lines: unknown[]) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const [batch] = await db
    .insert(scImportBatches)
    .values({
      organizationId,
      sourceSystem: "api_json",
      status: "staged",
      asOf: new Date(),
      totalsJson: { count: lines.length },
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

  if (errors.length && inserted.length === 0) {
    await db
      .update(scImportBatches)
      .set({ status: "quarantined", errorJson: { errors } })
      .where(eq(scImportBatches.id, batch.id));
  }

  return { batchId: batch.id, inserted: inserted.length, errors };
}

export async function commitScBatch(organizationId: string, batchId: string, userId: string) {
  await requireBmSubFlag(organizationId, "bmFinanceImportEnabled");
  const [batch] = await db
    .select()
    .from(scImportBatches)
    .where(and(eq(scImportBatches.id, batchId), eq(scImportBatches.organizationId, organizationId)));
  if (!batch) throw Object.assign(new Error("Batch not found"), { status: 404 });
  if (batch.status === "committed") return batch;
  if (batch.status === "quarantined") {
    throw Object.assign(new Error("Quarantined batch cannot commit"), { status: 400 });
  }
  await db
    .update(scBudgetLines)
    .set({ approvalStatus: "committed" })
    .where(eq(scBudgetLines.batchId, batchId));
  const [updated] = await db
    .update(scImportBatches)
    .set({ status: "committed", committedAt: new Date(), committedByUserId: userId })
    .where(eq(scImportBatches.id, batchId))
    .returning();
  return updated;
}

export async function getScVariance(organizationId: string, blockId?: string) {
  const lines = await db
    .select()
    .from(scBudgetLines)
    .where(
      and(
        eq(scBudgetLines.organizationId, organizationId),
        eq(scBudgetLines.approvalStatus, "committed"),
        blockId ? eq(scBudgetLines.blockId, blockId) : sql`true`,
      ),
    );
  let budget = 0;
  let actual = 0;
  for (const line of lines) {
    budget += Number(line.budgetAmount || 0);
    actual += Number(line.actualAmount || 0);
  }
  if (!lines.length) {
    return { budgetVarianceStatus: "Unavailable" as const, budgetVariance: null, budget: null, actual: null };
  }
  return {
    budgetVarianceStatus: "reconciled" as const,
    budgetVariance: actual - budget,
    budget,
    actual,
  };
}

export async function complianceToJob(
  organizationId: string,
  userId: string,
  input: { blockId: string; propertyId?: string | null; complianceDocumentId: string; title: string; description?: string },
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

  const [req] = await db
    .insert(maintenanceRequests)
    .values({
      organizationId,
      blockId: input.blockId,
      propertyId: input.propertyId || null,
      title: input.title,
      description: `${input.description || "Compliance follow-up"}\ncomplianceDocumentId=${input.complianceDocumentId}`,
      status: "open",
      priority: "high",
      reportedBy: userId,
      source: "manual",
    } as any)
    .returning();
  return { request: req, created: true };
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
  return packs.filter((p) => !p.blockId || blockIds.includes(p.blockId));
}

// re-export table accessors for routes list endpoints
export {
  blockLocations,
  blockStakeholderRoles,
  mobilisationPlans,
  buildingDocuments,
  buildingDocumentVersions,
  ppmPlans,
  ppmOccurrences,
  bmProjects,
  bmConsultationRecords,
  bmTenders,
  leaseRegisters,
  legalCases,
  insurancePolicies,
  insuranceIncidents,
  insuranceClaims,
  riskRegisterItems,
  clientPacks,
  scBudgetLines,
  scBalances,
  scImportBatches,
};
