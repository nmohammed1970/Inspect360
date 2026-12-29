/** What a signed-in tenant can reach; see accessRules for how the list works. */
import { and, eq } from "drizzle-orm";
import { inspections, properties, tenantAssignments, type User } from "@shared/schema";
import {
  ANY, BLOCK, INSPECTION_RULES, OWN_RECORD_RULES, PERSON, PROPERTY, SIGN_IN_RULES, UPLOAD_RULES,
  allow, hasPlace, list, mayInspect, ownPlaceIn, person, pick, roleGate, under,
  type Check, type Places, type Rule, type Trim,
} from "./accessRules";
import { db } from "./db";
import { storage } from "./storage";

/** Homes the tenant lives in, plus anywhere they were asked to inspect. */
export async function tenantPlaces({ id: tenantId }: Pick<User, "id">): Promise<Places> {
  const [homes, visits] = await Promise.all([
    db
      .select({ propertyId: properties.id, blockId: properties.blockId })
      .from(tenantAssignments)
      .innerJoin(properties, eq(tenantAssignments.propertyId, properties.id))
      .where(and(eq(tenantAssignments.tenantId, tenantId), eq(tenantAssignments.isActive, true))),
    db
      .select({ propertyId: inspections.propertyId, blockId: inspections.blockId })
      .from(inspections)
      .where(eq(inspections.inspectorId, tenantId)),
  ]);
  const places: Places = { propertyIds: new Set(), blockIds: new Set() };
  for (const { propertyId, blockId } of [...homes, ...visits]) {
    if (propertyId) places.propertyIds.add(propertyId);
    if (blockId) places.blockIds.add(blockId);
  }
  return places;
}

/** True when every place named is one of the tenant's own. Naming none is fine. */
export async function isTenantPlace(
  tenantId: string,
  named: { propertyId?: unknown; blockId?: unknown; tenancyId?: unknown },
): Promise<boolean> {
  const { tenancyId } = named;
  if ((named.propertyId || named.blockId) && !hasPlace(await tenantPlaces({ id: tenantId }), named)) return false;
  if (tenancyId) {
    const [own] = await db
      .select({ id: tenantAssignments.id })
      .from(tenantAssignments)
      .where(and(eq(tenantAssignments.id, String(tenancyId)), eq(tenantAssignments.tenantId, tenantId)));
    if (!own) return false;
  }
  return true;
}

const ASSET = [
  "id", "organizationId", "propertyId", "blockId", "name", "category", "description", "location",
  "serialNumber", "modelNumber", "condition", "cleanliness", "photos", "inspectionId", "inspectionEntryId",
  "createdAt", "updatedAt",
];
const asset = (row: any) => pick(row, ASSET);
const ownBlocks: Trim = async (body, user) => {
  const { blockIds } = await tenantPlaces(user);
  const mine = (rows: any[] = []) => rows.filter((row) => blockIds.has(row.id)).map((row) => pick(row, BLOCK));
  if (Array.isArray(body)) return mine(body);
  const items = mine(body?.items);
  return { items, total: items.length, page: 1, pageSize: body?.pageSize };
};
const housemates: Trim = (body) =>
  (body ?? []).map((row: any) => ({ ...pick(row, PERSON), assignment: pick(row.assignment, ["isActive"]) }));

const ownProperty: Check = (user, propertyId) => isTenantPlace(user.id, { propertyId });
const ownBlock: Check = (user, blockId) => isTenantPlace(user.id, { blockId });

/** Paths are matched without the /api in front. */
const RULES: Rule[] = [
  ...SIGN_IN_RULES,
  ...OWN_RECORD_RULES,
  ...INSPECTION_RULES,
  ...UPLOAD_RULES,

  // Their own area: these handlers look up the tenant's records from who is signed in.
  allow(ANY, under("/tenant")),
  allow(ANY, under("/tenant-portal/community")),
  allow(ANY, under("/communications/tenant")),
  allow(ANY, under("/chat/conversations")),
  allow("GET", "/comparison-reports/:id/pdf"),

  // Their home.
  allow("GET", "/properties", undefined, list(PROPERTY)),
  allow("GET", "/properties/:id", ownProperty, (body) => pick(body, PROPERTY)),
  allow("GET", "/properties/:id/tenants", ownProperty, housemates),
  allow("GET", "/properties/:id/inventory", ownProperty),
  allow("GET", "/properties/:id/most-recent-checkin", async (user, propertyId) => {
    if (!(await ownProperty(user, propertyId, null))) return false;
    const checkIn = await storage.getMostRecentCheckInInspection(propertyId);
    if (!checkIn || (await mayInspect(user, checkIn.id, "view"))) return true;
    // Someone doing the check-out compares it with the check-in, whoever's it was.
    const [visit] = await db
      .select({ id: inspections.id })
      .from(inspections)
      .where(and(eq(inspections.inspectorId, user.id), eq(inspections.propertyId, propertyId)))
      .limit(1);
    return Boolean(visit);
  }),
  allow("GET", "/blocks", undefined, ownBlocks),
  allow("GET", "/blocks/:id", ownBlock, (body) => pick(body, BLOCK)),
  allow(
    "GET",
    "/users/:id",
    async (user, id) => id === user.id || (await storage.getUser(id))?.role !== "tenant",
    person,
  ),

  // Reporting a repair at their own home.
  allow("POST", "/maintenance", ownPlaceIn("body", tenantPlaces)),
  allow("POST", "/maintenance/quick", ownPlaceIn("body", tenantPlaces)),
  allow("POST", "/maintenance/analyze-image"),

  allow("GET", "/asset-inventory", async (user, id, req) => {
    // Paged lists ignore the home in the address and cover the whole company.
    return req.query.page === undefined && ownPlaceIn("query", tenantPlaces)(user, id, req);
  }, (body) => body.map(asset)),
  allow("POST", "/asset-inventory/quick", ownPlaceIn("body", tenantPlaces), asset),
  allow("PATCH", "/asset-inventory/:id/quick", async (user, id) => {
    const item = await storage.getAssetInventory(id);
    if (!item || (!item.propertyId && !item.blockId)) return false;
    return isTenantPlace(user.id, item);
  }, asset),
];

export const tenantGate = roleGate("tenant", RULES);
