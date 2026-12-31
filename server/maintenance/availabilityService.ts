import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import {
  teamMemberAvailability,
  teamMemberUnavailability,
  teamMembers,
  teams,
  workOrders,
  type TeamMemberAvailability,
  type TeamMemberUnavailability,
} from "@shared/schema";
import {
  isMemberAvailableAt,
  isValidAvailabilitySlot,
  type AvailabilitySlot,
} from "./availabilityLogic";

const OPEN_WO_STATUSES = ["pending_acceptance", "assigned", "in_progress", "waiting_parts"];

export async function getTeamMemberInOrg(teamMemberId: string, organizationId: string) {
  const [row] = await db
    .select({
      member: teamMembers,
      team: teams,
    })
    .from(teamMembers)
    .innerJoin(teams, eq(teamMembers.teamId, teams.id))
    .where(and(eq(teamMembers.id, teamMemberId), eq(teams.organizationId, organizationId)))
    .limit(1);
  return row || null;
}

export async function listAvailabilityForMember(teamMemberId: string): Promise<TeamMemberAvailability[]> {
  return db
    .select()
    .from(teamMemberAvailability)
    .where(eq(teamMemberAvailability.teamMemberId, teamMemberId));
}

export async function listUnavailabilityForMember(teamMemberId: string): Promise<TeamMemberUnavailability[]> {
  return db
    .select()
    .from(teamMemberUnavailability)
    .where(eq(teamMemberUnavailability.teamMemberId, teamMemberId));
}

export async function replaceMemberAvailability(input: {
  organizationId: string;
  teamMemberId: string;
  slots: Array<{ weekday: number; startTime: string; endTime: string; isAvailable: boolean }>;
}): Promise<TeamMemberAvailability[]> {
  for (const slot of input.slots) {
    if (!isValidAvailabilitySlot(slot)) {
      throw Object.assign(new Error("Invalid availability slot"), { status: 400 });
    }
  }
  await db.delete(teamMemberAvailability).where(eq(teamMemberAvailability.teamMemberId, input.teamMemberId));
  if (!input.slots.length) return [];
  return db
    .insert(teamMemberAvailability)
    .values(
      input.slots.map((slot) => ({
        organizationId: input.organizationId,
        teamMemberId: input.teamMemberId,
        weekday: slot.weekday,
        startTime: slot.startTime,
        endTime: slot.endTime,
        isAvailable: slot.isAvailable,
      })),
    )
    .returning();
}

export async function addUnavailability(input: {
  organizationId: string;
  teamMemberId: string;
  startsAt: Date;
  endsAt: Date;
  fullDay?: boolean;
  reason?: string | null;
  kind?: string;
  weekday?: number | null;
}): Promise<TeamMemberUnavailability> {
  if (!(input.startsAt instanceof Date) || Number.isNaN(input.startsAt.getTime())) {
    throw Object.assign(new Error("startsAt is required"), { status: 400 });
  }
  if (!(input.endsAt instanceof Date) || Number.isNaN(input.endsAt.getTime())) {
    throw Object.assign(new Error("endsAt is required"), { status: 400 });
  }
  if (input.endsAt <= input.startsAt) {
    throw Object.assign(new Error("endsAt must be after startsAt"), { status: 400 });
  }
  const [row] = await db
    .insert(teamMemberUnavailability)
    .values({
      organizationId: input.organizationId,
      teamMemberId: input.teamMemberId,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      fullDay: !!input.fullDay,
      reason: input.reason || null,
      kind: input.kind === "recurring" ? "recurring" : "temporary",
      weekday: input.weekday ?? null,
    })
    .returning();
  return row;
}

export async function deleteUnavailability(id: string, organizationId: string): Promise<boolean> {
  const deleted = await db
    .delete(teamMemberUnavailability)
    .where(and(eq(teamMemberUnavailability.id, id), eq(teamMemberUnavailability.organizationId, organizationId)))
    .returning();
  return deleted.length > 0;
}

export async function listOrgTeamAvailability(organizationId: string) {
  const orgTeams = await storage.getTeamsByOrganization(organizationId);
  const result = [];
  for (const team of orgTeams) {
    const members = await storage.getTeamMembers(team.id);
    const memberRows = [];
    for (const member of members) {
      const slots = await listAvailabilityForMember(member.id);
      const blocks = await listUnavailabilityForMember(member.id);
      memberRows.push({
        member,
        availability: slots,
        unavailability: blocks,
      });
    }
    result.push({ team, members: memberRows });
  }
  return result;
}

async function certificatesExpiredForMember(member: { userId?: string | null; contactId?: string | null }): Promise<boolean> {
  const now = new Date();
  if (member.userId) {
    const docs = await storage.getUserDocuments(member.userId);
    if (docs.some((doc) => doc.expiryDate && new Date(doc.expiryDate) < now)) return true;
  }
  if (member.contactId) {
    const contact = await storage.getContact(member.contactId);
    if (contact?.insuranceExpiryDate && new Date(contact.insuranceExpiryDate) < now) return true;
  }
  return false;
}

export async function countOpenWorkOrders(assignedToId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(workOrders)
    .where(
      and(
        eq(workOrders.assignedToId, assignedToId),
        inArray(workOrders.status, OPEN_WO_STATUSES as any),
      ),
    );
  return Number(row?.count || 0);
}

export async function lastAssignedAt(assignedToId: string): Promise<Date | null> {
  const [row] = await db
    .select({ updatedAt: workOrders.updatedAt })
    .from(workOrders)
    .where(eq(workOrders.assignedToId, assignedToId))
    .orderBy(desc(workOrders.updatedAt))
    .limit(1);
  return row?.updatedAt || null;
}

export async function evaluateMemberAvailability(teamMemberId: string, now = new Date()) {
  const [member] = await db.select().from(teamMembers).where(eq(teamMembers.id, teamMemberId)).limit(1);
  if (!member) return { available: false, reason: "member_not_found" };
  const slots = (await listAvailabilityForMember(teamMemberId)).map(
    (slot): AvailabilitySlot => ({
      weekday: slot.weekday,
      startTime: slot.startTime,
      endTime: slot.endTime,
      isAvailable: slot.isAvailable,
    }),
  );
  const unavailability = await listUnavailabilityForMember(teamMemberId);
  const certificatesExpired = await certificatesExpiredForMember(member);
  return isMemberAvailableAt({ slots, unavailability, now, certificatesExpired });
}

export async function memberSkills(member: { userId?: string | null; contactId?: string | null }): Promise<string[]> {
  if (member.userId) {
    const user = await storage.getUser(member.userId);
    return Array.isArray(user?.skills) ? user!.skills! : [];
  }
  if (member.contactId) {
    const contact = await storage.getContact(member.contactId);
    if (Array.isArray(contact?.skills)) {
      return contact!.skills!.map((value) => String(value || "").trim()).filter(Boolean);
    }
    return Array.isArray(contact?.competencies) ? contact!.competencies! : [];
  }
  return [];
}

export { OPEN_WO_STATUSES };
