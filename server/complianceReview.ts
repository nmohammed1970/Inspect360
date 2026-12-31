import type { ComplianceDocument, User } from "@shared/schema";
import { parseCertificateExpiryDate } from "@shared/workOrderCertificates";
import { storage } from "./storage";

export class ReviewError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The people who can open, approve and look after certificates. */
export async function compliancePeople(organizationId: string): Promise<User[]> {
  const users = await storage.getUsersByOrganization(organizationId);
  return users.filter((user) => user.isActive !== false && (user.role === "owner" || user.role === "compliance"));
}

/** A second person approves a certificate, unless nobody else in the company could. */
export async function assertCanApprove(doc: ComplianceDocument, userId: string) {
  const people = await compliancePeople(doc.organizationId);
  if (!people.some((person) => person.id === userId)) {
    throw new ReviewError(403, "Only an owner or compliance user can approve certificates.");
  }
  if (doc.uploadedBy === userId && people.length > 1) {
    throw new ReviewError(403, "You uploaded this certificate, so someone else needs to approve it.");
  }
}

export async function assertResponsible(organizationId: string, userId: string | null | undefined) {
  if (!userId) return;
  if (!(await compliancePeople(organizationId)).some((person) => person.id === userId)) {
    throw new ReviewError(400, "Choose an active owner or compliance user from your company.");
  }
}

const REVIEW_FIELDS = ["status", "evidenceReviewStatus", "reviewedAt", "reviewedBy", "verifiedAt", "reviewNotes"] as const;

/** What an ordinary edit may change. A new file or expiry date has not been checked, so it is reviewed again. */
export function editOf(doc: ComplianceDocument, changes: Record<string, any>, editorId: string) {
  const edit = { ...changes };
  for (const field of REVIEW_FIELDS) delete edit[field];
  const newFile = Boolean(edit.documentUrl) && edit.documentUrl !== doc.documentUrl;
  const day = (value: unknown) => parseCertificateExpiryDate(value instanceof Date ? value.toISOString() : value);
  const newExpiry = "expiryDate" in edit && day(edit.expiryDate) !== day(doc.expiryDate);
  if (newFile) edit.uploadedBy = editorId;
  if (newFile || newExpiry) {
    Object.assign(edit, { evidenceReviewStatus: "pending", reviewedAt: null, reviewedBy: null, verifiedAt: null });
  }
  return edit;
}
