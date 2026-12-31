import type { Express } from "express";
import { storage } from "../storage";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { teamMembers } from "@shared/schema";
import {
  addUnavailability,
  deleteUnavailability,
  getTeamMemberInOrg,
  listAvailabilityForMember,
  listOrgTeamAvailability,
  listUnavailabilityForMember,
  replaceMemberAvailability,
} from "./availabilityService";

const ADMIN_ROLES = ["owner", "admin", "clerk", "maintenance_admin"];

async function loadActor(req: any) {
  return storage.getUser(req.user.id);
}

function canAdminAvailability(role: string | null | undefined) {
  return ADMIN_ROLES.includes(String(role || ""));
}

async function canEditMember(user: any, memberRow: { member: { userId: string | null; contactId: string | null } }) {
  if (canAdminAvailability(user.role)) return true;
  if (memberRow.member.userId && memberRow.member.userId === user.id) return true;
  if (memberRow.member.contactId) {
    const contact = await storage.getContact(memberRow.member.contactId);
    if (contact?.linkedUserId === user.id) return true;
  }
  return false;
}

export function registerTeamAvailabilityRoutes(app: Express, isAuthenticated: any) {
  app.get("/api/me/team-availability", isAuthenticated, async (req: any, res) => {
    try {
      const user = await loadActor(req);
      if (!user?.organizationId) return res.status(400).json({ message: "User must belong to an organization" });
      const memberships = await db.select().from(teamMembers).where(eq(teamMembers.userId, user.id));
      const rows = [];
      for (const member of memberships) {
        rows.push({
          member,
          availability: await listAvailabilityForMember(member.id),
          unavailability: await listUnavailabilityForMember(member.id),
        });
      }
      res.json(rows);
    } catch (error) {
      console.error("Error fetching own availability:", error);
      res.status(500).json({ message: "Failed to fetch availability" });
    }
  });

  app.get("/api/team-availability", isAuthenticated, async (req: any, res) => {
    try {
      const user = await loadActor(req);
      if (!user?.organizationId) return res.status(400).json({ message: "User must belong to an organization" });
      if (!canAdminAvailability(user.role)) return res.status(403).json({ message: "Access denied" });
      const rows = await listOrgTeamAvailability(user.organizationId);
      res.json(rows);
    } catch (error) {
      console.error("Error listing team availability:", error);
      res.status(500).json({ message: "Failed to list team availability" });
    }
  });

  app.get("/api/teams/:teamId/members/:memberId/availability", isAuthenticated, async (req: any, res) => {
    try {
      const user = await loadActor(req);
      if (!user?.organizationId) return res.status(400).json({ message: "User must belong to an organization" });
      const found = await getTeamMemberInOrg(req.params.memberId, user.organizationId);
      if (!found || found.member.teamId !== req.params.teamId) {
        return res.status(404).json({ message: "Team member not found" });
      }
      if (!(await canEditMember(user, found)) && !canAdminAvailability(user.role)) {
        return res.status(403).json({ message: "Access denied" });
      }
      const availability = await listAvailabilityForMember(found.member.id);
      const unavailability = await listUnavailabilityForMember(found.member.id);
      res.json({ memberId: found.member.id, availability, unavailability });
    } catch (error) {
      console.error("Error fetching member availability:", error);
      res.status(500).json({ message: "Failed to fetch availability" });
    }
  });

  app.put("/api/teams/:teamId/members/:memberId/availability", isAuthenticated, async (req: any, res) => {
    try {
      const user = await loadActor(req);
      if (!user?.organizationId) return res.status(400).json({ message: "User must belong to an organization" });
      const found = await getTeamMemberInOrg(req.params.memberId, user.organizationId);
      if (!found || found.member.teamId !== req.params.teamId) {
        return res.status(404).json({ message: "Team member not found" });
      }
      if (!(await canEditMember(user, found))) {
        return res.status(403).json({ message: "Access denied" });
      }
      const slots = Array.isArray(req.body?.slots) ? req.body.slots : [];
      const saved = await replaceMemberAvailability({
        organizationId: user.organizationId,
        teamMemberId: found.member.id,
        slots: slots.map((slot: any) => ({
          weekday: Number(slot.weekday),
          startTime: String(slot.startTime || ""),
          endTime: String(slot.endTime || ""),
          isAvailable: slot.isAvailable !== false,
        })),
      });
      res.json({ availability: saved });
    } catch (error: any) {
      const status = error?.status || 500;
      if (status >= 500) console.error("Error saving member availability:", error);
      res.status(status).json({ message: error?.message || "Failed to save availability" });
    }
  });

  app.post("/api/teams/:teamId/members/:memberId/unavailability", isAuthenticated, async (req: any, res) => {
    try {
      const user = await loadActor(req);
      if (!user?.organizationId) return res.status(400).json({ message: "User must belong to an organization" });
      const found = await getTeamMemberInOrg(req.params.memberId, user.organizationId);
      if (!found || found.member.teamId !== req.params.teamId) {
        return res.status(404).json({ message: "Team member not found" });
      }
      if (!(await canEditMember(user, found))) {
        return res.status(403).json({ message: "Access denied" });
      }
      const row = await addUnavailability({
        organizationId: user.organizationId,
        teamMemberId: found.member.id,
        startsAt: new Date(req.body?.startsAt),
        endsAt: new Date(req.body?.endsAt),
        fullDay: !!req.body?.fullDay,
        reason: typeof req.body?.reason === "string" ? req.body.reason : null,
        kind: req.body?.kind,
        weekday: req.body?.weekday == null ? null : Number(req.body.weekday),
      });
      res.status(201).json(row);
    } catch (error: any) {
      const status = error?.status || 500;
      if (status >= 500) console.error("Error saving unavailability:", error);
      res.status(status).json({ message: error?.message || "Failed to save unavailability" });
    }
  });

  app.delete("/api/teams/:teamId/members/:memberId/unavailability/:id", isAuthenticated, async (req: any, res) => {
    try {
      const user = await loadActor(req);
      if (!user?.organizationId) return res.status(400).json({ message: "User must belong to an organization" });
      const found = await getTeamMemberInOrg(req.params.memberId, user.organizationId);
      if (!found || found.member.teamId !== req.params.teamId) {
        return res.status(404).json({ message: "Team member not found" });
      }
      if (!(await canEditMember(user, found))) {
        return res.status(403).json({ message: "Access denied" });
      }
      const ok = await deleteUnavailability(req.params.id, user.organizationId);
      if (!ok) return res.status(404).json({ message: "Unavailability not found" });
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting unavailability:", error);
      res.status(500).json({ message: "Failed to delete unavailability" });
    }
  });
}
