/**
 * Shared by the roles that see only part of the company (tenants and contractors). Everything under
 * /api is closed to them unless their list names it, so a new staff route is private without anyone
 * having to remember it. Add a line only when one of their screens needs the route, with a check when
 * it names a record.
 */
import type { RequestHandler } from "express";
import type { User } from "@shared/schema";
import { inspectionAccess } from "./recordAccess";
import { storage } from "./storage";

export type Places = { propertyIds: Set<string>; blockIds: Set<string> };

export type Check = (user: User, id: string, req: any) => Promise<boolean>;
export type Trim = (body: any, user: User) => any;
export type Rule = { methods: string; path: RegExp; check?: Check; trim?: Trim };

export const pick = (record: any, fields: readonly string[]) =>
  record && Object.fromEntries(fields.filter((field) => field in record).map((field) => [field, record[field]]));

export const ORGANISATION = [
  "id", "name", "countryCode", "preferredCurrency", "logoUrl", "trademarkUrl",
  "brandingName", "brandingEmail", "brandingPhone", "brandingAddress", "brandingWebsite",
  "brandingPrimaryColor", "brandingReportPalette", "brandingPaletteMeta",
  "tenantPortalCommunityEnabled", "tenantPortalComparisonEnabled", "tenantPortalChatbotEnabled",
  "tenantPortalMaintenanceEnabled", "checkInApprovalPeriodDays", "rentalsEnabled", "tenanciesEnabled",
  "complianceEnabled", "maintenanceEnabled", "hmoComplianceEnabled", "communicationsEnabled",
  "communicationsEmergencyGuidance", "ivyEnabled", "blockManagementEnabled", "bmInventoryEnabled", "createdAt", "updatedAt",
];
export const PROPERTY = [
  "id", "organizationId", "blockId", "name", "address", "propertyType", "imageUrl", "sqft", "bedrooms",
  "kitchens", "bathrooms", "livingRooms", "floorPlanUrl", "floorPlanMimeType", "hmoClassification",
  "blockArchived", "createdAt", "updatedAt",
];
export const BLOCK = ["id", "organizationId", "name", "address", "imageUrl", "createdAt", "updatedAt"];
export const PERSON = ["id", "firstName", "lastName", "profileImageUrl", "role"];

export const organisation: Trim = (body) => pick(body, ORGANISATION);
export const person: Trim = (body) => pick(body, PERSON);
export const list = (fields: readonly string[]): Trim => (body) =>
  Array.isArray(body)
    ? body.map((row) => pick(row, fields))
    : { ...body, items: (body?.items ?? []).map((row: any) => pick(row, fields)) };
const inspectionDetail: Trim = (body, user) => {
  const inspector = pick(body.inspector, body.inspector?.id === user.id ? [...PERSON, "email", "phone"] : PERSON);
  return { ...body, property: pick(body.property, PROPERTY), block: pick(body.block, BLOCK), clerk: inspector, inspector };
};
/** Chats show names; nobody's email address is needed to talk to them. */
export const withoutEmails: Trim = (body) =>
  JSON.parse(JSON.stringify(body ?? null, (key, value) => (key === "email" ? undefined : value)));

/** True when every place named is among these. Naming none is fine. */
export const hasPlace = (own: Places, named: { propertyId?: unknown; blockId?: unknown }) =>
  (!named.propertyId || own.propertyIds.has(named.propertyId as string)) &&
  (!named.blockId || own.blockIds.has(named.blockId as string));

export const mayInspect = async (user: User, id: unknown, need: "view" | "perform") =>
  (await inspectionAccess(user, String(id), need)).ok;
const viewsInspection: Check = (user, id) => mayInspect(user, id, "view");
const performsInspection: Check = (user, id) => mayInspect(user, id, "perform");
/** A place must be named and be theirs; an inspection named alongside must be one they carry out. */
export const ownPlaceIn = (
  part: "body" | "query",
  placesOf: (user: User) => Promise<Places>,
): Check => async (user, _id, req) => {
  const { propertyId, blockId, inspectionId } = req[part] ?? {};
  if (!propertyId && !blockId) return false;
  if (inspectionId && !(await mayInspect(user, inspectionId, "perform"))) return false;
  return hasPlace(await placesOf(user), { propertyId, blockId });
};
const inspectionInBody: Check = async (user, _id, req) => {
  const { inspectionId } = req.body ?? {};
  return !inspectionId || mayInspect(user, inspectionId, "perform");
};

const ID = "([\\w-]+)";
const at = (path: string) => new RegExp(`^${path.replace(/\/:id/, `/${ID}`).replace(/\/:\w+/g, "/[\\w-]+")}/?$`);
export const under = (path: string) => new RegExp(`^${path}(/|$)`);
export const allow = (methods: string, path: string | RegExp, check?: Check, trim?: Trim): Rule => ({
  methods,
  path: typeof path === "string" ? at(path) : path,
  check,
  trim,
});
export const ANY = "GET POST PUT PATCH DELETE";

/** Signing in and out, and pages open to everyone (partners and admins have their own sign-in). */
export const SIGN_IN_RULES: Rule[] = [
  allow("GET", "/auth/user", undefined, (body) =>
    body?.organization ? { ...body, organization: organisation(body.organization, body) } : body,
  ),
  allow("GET", "/user"),
  allow(ANY, under("/auth")),
  allow("POST", /^\/(login|logout|register|forgot-password|reset-password|tenant\/login)$/),
  allow(ANY, under("/(admin|public|partner|partner-programme|webhooks|ivy/emails/off)")),
  allow("GET", /^\/(health|geolocation|config\/google-maps-key|pricing\/config|billing\/(catalog|bundles))$/),
  allow("POST", "/billing/analytics"),
];

/** Records these handlers look up from who is signed in, and company name, branding and switches. */
export const OWN_RECORD_RULES: Rule[] = [
  allow(ANY, under("/notifications")),
  allow(ANY, under("/user-documents")),
  allow(ANY, under("/messaging"), undefined, withoutEmails),
  allow("GET", "/entitlement"),
  allow("GET", "/organizations/:id", undefined, organisation),
  allow("GET", "/organizations/:id/trademarks"),
  allow("GET", "/billing/v2/subscription", undefined, (body) => ({
    subscription: pick(body?.subscription, ["planCode", "status"]),
    companyModuleAccess: body?.companyModuleAccess,
  })),
];

/** Inspections they carry out, or (tenants) were sent to review and sign. */
export const INSPECTION_RULES: Rule[] = [
  allow("GET", "/inspections/my"),
  allow("GET", "/inspections/:id", viewsInspection, inspectionDetail),
  allow("PATCH", "/inspections/:id", performsInspection),
  allow("PATCH", "/inspections/:id/status", performsInspection),
  allow("POST PATCH", "/inspections/:id/tenant-(?:sign|comments|approve|dispute)", viewsInspection),
  allow(
    "GET",
    "/inspections/:id/(?:entries|responses|pdf|gallery|gallery/destinations|check-in-reference|completion-checklist|ai-analyses)",
    viewsInspection,
  ),
  allow("POST", "/inspections/:id/(?:responses|copy-from-checkin|section-instances/remove|ai-notes/confirm)", performsInspection),
  allow("DELETE", "/inspections/:id/section-instances", performsInspection),
  allow("POST DELETE", "/inspections/:id/gallery/:image", performsInspection),
  allow("PUT", "/inspections/:id/completion-checklist/items/:item", performsInspection),
  allow("PATCH DELETE", "/inspection-responses/:id", async (user, id) => {
    const response = await storage.getInspectionResponse(id);
    return Boolean(response) && mayInspect(user, response!.inspectionId, "perform");
  }),
  allow(ANY, under("/inspection-entries")), // each handler checks the entry's inspection
  allow("POST", "/ai/analyze-inspection/:id", performsInspection),
  allow("GET", "/ai/analyze-inspection/:id/status", viewsInspection),
  allow("POST", /^\/(ai-analyses|ai\/(inspect-field|suggest-condition|suggest-asset-from-photo))$/, inspectionInBody),
  allow("POST", /^\/audio\/transcribe(-base64)?$/),
];

export const UPLOAD_RULES: Rule[] = [
  allow("GET PUT", under("/objects/content")),
  allow("POST PUT", /^\/objects\/(upload|upload-direct|upload-file|upload-audio-base64|set-acl)$/),
  allow("POST", "/upload/generate-upload-url"),
];

/** For one role: the first rule that matches decides. Mounted on /api ahead of every route. */
export const roleGate = (role: string, rules: Rule[]): RequestHandler => async (req: any, res, next) => {
  const user: User | undefined = req.user;
  if (user?.role !== role || req.session?.adminUser) return next();
  try {
    const method = req.method === "HEAD" ? "GET" : req.method;
    let id = "";
    const rule = rules.find((candidate) => {
      if (!candidate.methods.split(" ").includes(method)) return false;
      const match = candidate.path.exec(req.path);
      if (match) id = match[1] ?? "";
      return Boolean(match);
    });
    if (!rule || (rule.check && !(await rule.check(user, id, req)))) {
      return res.status(403).json({ message: "Access denied" });
    }
    if (rule.trim) {
      const send = res.json.bind(res);
      res.json = ((body: any) => {
        res.json = send;
        if (res.statusCode >= 400 || !body || typeof body !== "object") return send(body);
        Promise.resolve()
          .then(() => rule.trim!(body, user))
          .then(send)
          .catch(next);
        return res;
      }) as typeof res.json;
    }
    next();
  } catch (error) {
    next(error);
  }
};
