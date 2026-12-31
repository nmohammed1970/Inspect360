import { createHash } from "node:crypto";

/**
 * The id for a record captured offline. The same capture always gets the same id, so sending it
 * again after a lost reply finds the first one instead of adding a second.
 */
export function offlineRecordId(userId: string, offlineId: unknown): string | undefined {
  if (typeof offlineId !== "string" || !offlineId) return undefined;
  const h = createHash("sha256").update(`${userId}:${offlineId}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}
