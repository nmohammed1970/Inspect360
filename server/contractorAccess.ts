/** What a signed-in contractor can reach; see accessRules for how the list works. */
import { and, eq, exists, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import {
  contacts, inspections, maintenanceRequests, properties, teamMembers, tenantAssignments, users,
  workOrderAssignmentAttempts as offers, workOrders, type User,
} from "@shared/schema";
import {
  ANY, BLOCK, INSPECTION_RULES, OWN_RECORD_RULES, PERSON, PROPERTY, SIGN_IN_RULES, UPLOAD_RULES,
  allow, hasPlace, ownPlaceIn, pick, roleGate, under,
  type Check, type Places, type Rule, type Trim,
} from "./accessRules";
import { db } from "./db";
import { storage } from "./storage";
import { contactIdsForUser } from "./workOrderAccess";

type Person = Pick<User, "id" | "email" | "organizationId">;

/** Everything a contractor's jobs and inspections give them a reason to see. */
export type ContractorScope = Places & {
  workOrderIds: Set<string>;
  requestIds: Set<string>;
  inspectionIds: Set<string>;
  /** Places with work still to do, where they may need to reach the tenant. */
  current: Places;
};

const newPlaces = (): Places => ({ propertyIds: new Set(), blockIds: new Set() });

async function contactIdsOf(user: Person): Promise<string[]> {
  const found = await db
    .select()
    .from(contacts)
    .where(and(
      eq(contacts.organizationId, user.organizationId!),
      or(eq(contacts.linkedUserId, user.id), sql`lower(trim(${contacts.email})) = ${user.email?.trim().toLowerCase() || null}`),
    ));
  return contactIdsForUser(user.id, user.email, found);
}

/** Jobs given to them, offered to them, or left open for a team they are on; and their inspections. */
export async function contractorScope(user: Person): Promise<ContractorScope> {
  const scope: ContractorScope = {
    ...newPlaces(), workOrderIds: new Set(), requestIds: new Set(), inspectionIds: new Set(), current: newPlaces(),
  };
  const organizationId = user.organizationId;
  if (!organizationId) return scope;

  const contactIds = await contactIdsOf(user);
  const me = [user.id, ...contactIds];
  const memberships = await db
    .select({ id: teamMembers.id, teamId: teamMembers.teamId })
    .from(teamMembers)
    .where(or(eq(teamMembers.userId, user.id), inArray(teamMembers.contactId, contactIds)));
  const offered = db
    .select({ one: sql`1` })
    .from(offers)
    .where(and(
      eq(offers.workOrderId, workOrders.id),
      eq(offers.status, "offered"),
      or(isNull(offers.respondBy), gt(offers.respondBy, new Date())),
      inArray(offers.teamMemberId, memberships.map((m) => m.id)),
    ));

  const [jobs, requests, visits] = await Promise.all([
    db
      .select({
        id: workOrders.id,
        requestId: workOrders.maintenanceRequestId,
        open: sql<boolean>`${workOrders.status} not in ('completed', 'rejected')`,
      })
      .from(workOrders)
      .where(and(
        eq(workOrders.organizationId, organizationId),
        or(
          inArray(workOrders.assignedToId, me),
          inArray(workOrders.contractorId, contactIds),
          and(
            isNull(workOrders.assignedToId),
            isNull(workOrders.contractorId),
            or(
              exists(offered),
              // Offers go out one by one while a job is pending; after that a team job is anyone's on the team.
              and(ne(workOrders.status, "pending_acceptance"), inArray(workOrders.teamId, memberships.map((m) => m.teamId))),
            ),
          ),
        ),
      )),
    db
      .select({ id: maintenanceRequests.id })
      .from(maintenanceRequests)
      .where(and(
        eq(maintenanceRequests.organizationId, organizationId),
        or(eq(maintenanceRequests.reportedBy, user.id), inArray(maintenanceRequests.assignedTo, me)),
      )),
    db
      .select({
        id: inspections.id, propertyId: inspections.propertyId, blockId: inspections.blockId, status: inspections.status,
        homeBlockId: properties.blockId,
      })
      .from(inspections)
      .leftJoin(properties, eq(properties.id, inspections.propertyId))
      .where(and(eq(inspections.organizationId, organizationId), eq(inspections.inspectorId, user.id))),
  ]);

  const openRequestIds = new Set(jobs.filter((job) => job.open).map((job) => job.requestId));
  for (const job of jobs) scope.workOrderIds.add(job.id);
  for (const id of [...jobs.map((job) => job.requestId), ...requests.map((request) => request.id)]) scope.requestIds.add(id);

  const requestPlaces = await db
    .select({ id: maintenanceRequests.id, propertyId: maintenanceRequests.propertyId, blockId: maintenanceRequests.blockId, homeBlockId: properties.blockId })
    .from(maintenanceRequests)
    .leftJoin(properties, eq(properties.id, maintenanceRequests.propertyId))
    .where(inArray(maintenanceRequests.id, [...scope.requestIds]));

  const add = (place: { propertyId: string | null; blockId: string | null; homeBlockId: string | null }, isCurrent: boolean) => {
    for (const places of isCurrent ? [scope, scope.current] : [scope]) {
      if (place.propertyId) places.propertyIds.add(place.propertyId);
      for (const blockId of [place.blockId, place.homeBlockId]) if (blockId) places.blockIds.add(blockId);
    }
  };
  for (const request of requestPlaces) add(request, openRequestIds.has(request.id));
  for (const visit of visits) {
    scope.inspectionIds.add(visit.id);
    add(visit, visit.status !== "completed" && visit.status !== "reviewed");
  }
  return scope;
}

/** Tenants of the homes they have work to do in. */
export async function contractorTenantIds(user: Person): Promise<Set<string>> {
  const { current } = await contractorScope(user);
  const rows = await db
    .select({ id: tenantAssignments.tenantId })
    .from(tenantAssignments)
    .where(and(eq(tenantAssignments.isActive, true), inArray(tenantAssignments.propertyId, [...current.propertyIds])));
  return new Set(rows.map((row) => row.id));
}

const ownProperty: Check = async (user, propertyId) => hasPlace(await contractorScope(user), { propertyId });
const ownBlock: Check = async (user, blockId) => hasPlace(await contractorScope(user), { blockId });
const ownJob: Check = async (user, id) => (await contractorScope(user)).workOrderIds.has(id);
const ownRequest: Check = async (user, id) => (await contractorScope(user)).requestIds.has(id);
/** The record is theirs, and is not being moved to a place that isn't. */
const staysTheirs = (own: Check): Check => async (user, id, req) =>
  (await own(user, id, req)) && hasPlace(await contractorScope(user), req.body ?? {});
const ownAsset: Check = async (user, id) => {
  const item = await storage.getAssetInventory(id);
  return Boolean(item?.propertyId || item?.blockId) && hasPlace(await contractorScope(user), item!);
};
/** Inspecting a home includes comparing it with its last check-in. */
const inspectsProperty: Check = async (user, propertyId) => {
  const [visit] = await db
    .select({ id: inspections.id })
    .from(inspections)
    .where(and(eq(inspections.inspectorId, user.id), eq(inspections.propertyId, propertyId)))
    .limit(1);
  return Boolean(visit);
};

/** Keeps the rows that are theirs. Paged lists are already narrowed where they are read. */
const onlyOwn = (isTheirs: (row: any, scope: ContractorScope) => boolean, fields?: readonly string[]): Trim => async (body, user) => {
  const scope = await contractorScope(user);
  const keep = (rows: any[]) =>
    rows.filter((row) => isTheirs(row, scope)).map((row) => (fields ? pick(row, fields) : row));
  return Array.isArray(body) ? keep(body) : { ...body, items: keep(body.items ?? []) };
};
/** Name and phone, to arrange a visit. The phone goes once the work there is finished. */
const tenantsToVisit: Trim = async (body, user) => {
  const reachable = await contractorTenantIds(user);
  return body
    .filter((row: any) => row.assignment?.isActive !== false)
    .map((row: any) => ({
      ...pick(row, reachable.has(row.id) ? [...PERSON, "phone"] : PERSON),
      assignment: pick(row.assignment, ["isActive"]),
    }));
};
const CONTACT = [
  "id", "organizationId", "type", "firstName", "lastName", "email", "phone", "countryCode", "companyName", "jobTitle",
  "address", "city", "state", "postalCode", "country", "website", "profileImageUrl", "linkedUserId",
];

const RULES: Rule[] = [
  ...SIGN_IN_RULES,
  ...OWN_RECORD_RULES,
  ...INSPECTION_RULES,
  ...UPLOAD_RULES,
  allow(ANY, under("/feedback")), // each handler checks who sent it
  allow("GET", /^\/marketplace\/(modules|my-modules)$/),

  // Their jobs. Who else was offered a job is for managers.
  allow("GET", "/work-orders", undefined, onlyOwn((job, scope) => scope.workOrderIds.has(job.id))),
  allow("GET POST PATCH PUT DELETE", /^\/work-orders\/([\w-]+)(?!\/offers)(\/|$)/, ownJob),
  allow("POST", "/work-logs", async (user, _id, req) => ownJob(user, String(req.body?.workOrderId), req)),
  allow("GET", /^\/maintenance-finance\/(pending-count|tracking)$/), // counts their jobs only
  allow("GET", "/maintenance/price-book-items"),
  allow(ANY, under("/block-management/inventory")), // checks each job and role itself

  // The repairs behind them, and any they reported.
  allow("GET", "/maintenance", undefined, onlyOwn((request, scope) => scope.requestIds.has(request.id))),
  allow("POST", /^\/maintenance(\/quick)?$/, ownPlaceIn("body", contractorScope)),
  allow("POST", "/maintenance/analyze-image"),
  allow("GET", "/maintenance/:id", ownRequest),
  allow("PATCH", "/maintenance/:id", staysTheirs(ownRequest)),
  allow("GET POST", "/maintenance/:id/messages", ownRequest),
  allow("GET", "/maintenance/:id/tags", ownRequest),
  allow("POST DELETE", "/maintenance/:id/tags/:tag", ownRequest),
  allow("GET", "/repair-types"),
  allow("GET", "/tags"),

  // Where the work is.
  allow("GET", "/properties", undefined, onlyOwn((home, scope) => scope.propertyIds.has(home.id), PROPERTY)),
  allow("GET", "/properties/:id", ownProperty, (body) => pick(body, PROPERTY)),
  allow("GET", "/properties/:id/(?:inventory|rooms|stats)", ownProperty),
  allow("GET", "/properties/:id/tenants", ownProperty, tenantsToVisit),
  allow("GET", "/properties/:id/maintenance", ownProperty, onlyOwn((request, scope) => scope.requestIds.has(request.id))),
  allow("GET", "/properties/:id/inspections", ownProperty, onlyOwn((visit, scope) => scope.inspectionIds.has(visit.id))),
  allow("GET", "/properties/:id/most-recent-checkin", inspectsProperty),
  allow("GET", "/blocks", undefined, onlyOwn((block, scope) => scope.blockIds.has(block.id), BLOCK)),
  allow("GET", "/blocks/:id", ownBlock, (body) => pick(body, BLOCK)),
  allow("GET", "/asset-inventory", undefined, onlyOwn((item, scope) => Boolean(item.propertyId || item.blockId) && hasPlace(scope, item))),
  allow("POST", /^\/asset-inventory(\/quick)?$/, ownPlaceIn("body", contractorScope)),
  allow("GET DELETE", "/asset-inventory/:id", ownAsset),
  allow("PATCH", "/asset-inventory/:id", staysTheirs(ownAsset)),
  allow("PATCH", "/asset-inventory/:id/quick", ownAsset),
  allow("GET", "/asset-inventory/:id/tags", ownAsset),
  allow("POST DELETE", "/asset-inventory/:id/tags/:tag", ownAsset),

  // People: themselves, names of company staff, and tenants they are visiting.
  allow("GET", "/tenants/active", undefined, async (body, user) => {
    const reachable = await contractorTenantIds(user);
    return body.filter((row: any) => reachable.has(row.id)).map((row: any) => pick(row, ["id", "firstName", "lastName", "name"]));
  }),
  allow(
    "GET",
    "/users/:id",
    async (user, id) => {
      const role = id === user.id ? null : (await storage.getUser(id))?.role;
      if (role === "tenant") return (await contractorTenantIds(user)).has(id);
      return role !== "contractor";
    },
    (body, user) => (body.id === user.id ? body : pick(body, PERSON)),
  ),
  allow("GET", "/users/:id/documents", async (user, id) => id === user.id),
  allow("GET", "/contacts/:id", async (user, id) => (await contactIdsOf(user)).includes(id), (body) => pick(body, CONTACT)),
];

export const contractorGate = roleGate("contractor", RULES);
