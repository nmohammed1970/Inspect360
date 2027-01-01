import type { Express, Request, Response, NextFunction } from "express";
import OpenAI from "openai";
import { wrapOpenAIClient } from "../aiModels";
import { z } from "zod";
import { and, eq, desc, gte, sql } from "drizzle-orm";
import { db } from "../db";
import { ivyJobs, ivyConversations, ivyAuditEvents } from "@shared/ivySchema";
import { storage } from "../storage";
import { isAuthenticated, requireRole } from "../auth";
import { runIvyAsk, listConversationMessages, ensureConversation } from "./chatService";
import {
  getCurrentPolicy,
  isIvyEnabledForOrg,
  policyDiff,
  setAutomationPaused,
  simulatePolicyHolidayCover,
  updatePolicy,
} from "./policyService";
import {
  confirmProposal,
  listProposals,
  previewCueProposal,
  previewInstructProposal,
} from "./proposalService";
import {
  exportBriefingCsv,
  exportBriefingMarkdown,
  generateBriefing,
  getLatestBriefing,
  type BriefingFilters,
} from "./briefingService";
import { runMonitorScan } from "./monitorService";
import {
  acknowledgeAlert,
  dismissAlert,
  getAlertHistory,
  listMonitorAlerts,
  snoozeAlert,
} from "./alertService";
import { buildHandover, getPropertyPulse } from "./pulseService";
import { listDecisions, resolveDecision } from "./decisionService";
import { buildIvyReport } from "./reportsService";
import {
  advanceStage,
  createOperationalCase,
  ensureDefaultWorkflows,
  findCaseForEntity,
  getCaseFlow,
  listCases,
} from "./workflowService";
import { listCuesForContext } from "./cueService";
import { listActionDefinitions, listActionTypes } from "./actions/registry";
import { acknowledgeEmergencyEscalation } from "./emergencyEscalationService";
import {
  publishComplianceRule,
  registerComplianceObligation,
  submitComplianceEvidence,
  verifyComplianceEvidence,
} from "./complianceService";
import {
  createRentReminderSuppression,
  createSharedAssetCase,
} from "./portfolioCoordinationService";

let openaiClient: OpenAI | null = null;

function getOpenAI(): OpenAI {
  if (openaiClient) return openaiClient;
  const apiKey =
    process.env.AI_INTEGRATIONS_OPENAI_API_KEY || process.env.OPENAI_API_KEY;
  const baseURL = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  if (!apiKey) {
    throw new Error("OpenAI API key not configured");
  }
  openaiClient = wrapOpenAIClient(new OpenAI({
    apiKey,
    baseURL: baseURL || undefined,
  }));
  return openaiClient;
}

async function requireIvyUser(req: any, res: Response, next: NextFunction) {
  try {
    const user = await storage.getUser(req.user.id);
    if (!user?.organizationId) {
      return res.status(400).json({ message: "User must belong to an organisation" });
    }
    const enabled = await isIvyEnabledForOrg(user.organizationId);
    if (!enabled) {
      return res.status(403).json({ message: "IVY is not enabled for this organisation" });
    }
    req.ivyUser = user;
    next();
  } catch (e: any) {
    res.status(500).json({ message: e.message || "IVY auth failed" });
  }
}

const ivyRoles = ["owner", "clerk", "compliance", "maintenance_admin"] as const;

export function registerIvyRoutes(app: Express) {
  ensureDefaultWorkflows().catch((e) => console.warn("[ivy] workflow seed:", e?.message));

  app.post(
    "/api/ivy/emergencies/:id/acknowledge",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const escalation = await acknowledgeEmergencyEscalation({
          organizationId: req.ivyUser.organizationId,
          escalationId: req.params.id,
          userId: req.ivyUser.id,
        });
        res.json(escalation);
      } catch (error: any) {
        res.status(error?.status || 500).json({
          message: error?.message || "Emergency acknowledgement failed",
        });
      }
    },
  );

  app.get(
    "/api/ivy/status",
    isAuthenticated,
    requireRole(...ivyRoles),
    async (req: any, res) => {
      try {
        const user = await storage.getUser(req.user.id);
        if (!user?.organizationId) return res.json({ enabled: false });
        const enabled = await isIvyEnabledForOrg(user.organizationId);
        const policy = enabled ? await getCurrentPolicy(user.organizationId) : null;
        res.json({ enabled, policy });
      } catch (e: any) {
        res.status(500).json({ message: e.message || "Failed" });
      }
    },
  );

  // Backward-compatible FAB chat
  app.post(
    "/api/ivy/chat",
    isAuthenticated,
    requireRole(...ivyRoles),
    async (req: any, res) => {
      try {
        const user = await storage.getUser(req.user.id);
        if (!user?.organizationId) {
          return res.status(400).json({ message: "User must belong to an organization" });
        }
        // Allow chat even if ivyEnabled is false for legacy FAB, but prefer enabled orgs
        const { message, history = [], pageLabel, contextType, contextId, location, pageKey, imageUrl, finding } =
          req.body || {};
        if (!message?.trim() && !imageUrl) return res.status(400).json({ message: "Message is required" });
        const page = {
          pageLabel: pageLabel ? String(pageLabel) : null,
          contextType: contextType ? String(contextType) : null,
          contextId: contextId ? String(contextId) : null,
          location: location ? String(location) : null,
          pageKey: pageKey ? String(pageKey) : null,
        };
        const { handleOperatorIvyMaintenanceChat } = await import("./handleOperatorIvyMaintenanceChat");
        const maintenanceTurn = await handleOperatorIvyMaintenanceChat({
          organizationId: user.organizationId,
          userId: user.id,
          role: user.role,
          conversationId: req.body?.conversationId,
          message: String(message || ""),
          imageUrl: imageUrl ? String(imageUrl) : null,
          contextType: page.contextType,
          contextId: page.contextId,
        });
        if (maintenanceTurn.handled) {
          return res.json({
            response: maintenanceTurn.response,
            sources: maintenanceTurn.sources || [],
            conversationId: maintenanceTurn.conversationId,
            snapshotAt: null,
            summary: null,
            gaps: [],
            maintenanceIntake: maintenanceTurn.maintenanceIntake || null,
          });
        }
        let openai: OpenAI | null = null;
        try {
          openai = getOpenAI();
        } catch (err: any) {
          console.warn("[ivy] OpenAI unavailable for chat:", err?.message || err);
          openai = null;
        }
        const { parseFindingAskInput } = await import("./findingAsk");
        const result = await runIvyAsk({
          organizationId: user.organizationId,
          userId: user.id,
          message: String(message),
          conversationId: req.body?.conversationId,
          history,
          openai,
          page,
          viewerRole: user.role,
          finding: parseFindingAskInput(finding),
        });
        res.json({
          response: result.response,
          sources: result.sources,
          conversationId: result.conversationId,
          snapshotAt: result.snapshotAt,
          summary: result.summary,
          gaps: result.gaps,
          askPlan: (result as any).askPlan || null,
          ambiguous: (result as any).ambiguous || null,
          maintenanceIntake: null,
        });
      } catch (e: any) {
        console.error("[ivy] chat failed", e);
        res.status(500).json({ message: "Failed to process chat message" });
      }
    },
  );

  app.post(
    "/api/ivy/query",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const {
          message,
          conversationId,
          history = [],
          pageLabel,
          contextType,
          contextId,
          location,
          pageKey,
          imageUrl,
          finding,
        } = req.body || {};
        if (!message?.trim() && !imageUrl) return res.status(400).json({ message: "Message is required" });
        const page = {
          pageLabel: pageLabel ? String(pageLabel) : null,
          contextType: contextType ? String(contextType) : null,
          contextId: contextId ? String(contextId) : null,
          location: location ? String(location) : null,
          pageKey: pageKey ? String(pageKey) : null,
        };
        const { handleOperatorIvyMaintenanceChat } = await import("./handleOperatorIvyMaintenanceChat");
        const maintenanceTurn = await handleOperatorIvyMaintenanceChat({
          organizationId: req.ivyUser.organizationId,
          userId: req.ivyUser.id,
          role: req.ivyUser.role,
          conversationId,
          message: String(message || ""),
          imageUrl: imageUrl ? String(imageUrl) : null,
          contextType: page.contextType,
          contextId: page.contextId,
        });
        if (maintenanceTurn.handled) {
          return res.json({
            conversationId: maintenanceTurn.conversationId,
            response: maintenanceTurn.response,
            sources: maintenanceTurn.sources || [],
            snapshotAt: null,
            summary: null,
            gaps: [],
            refused: false,
            refuseReason: null,
            maintenanceIntake: maintenanceTurn.maintenanceIntake || null,
          });
        }
        let openai: OpenAI | null = null;
        try {
          openai = getOpenAI();
        } catch (err: any) {
          console.warn("[ivy] OpenAI unavailable for query:", err?.message || err);
          openai = null;
        }
        const { parseFindingAskInput } = await import("./findingAsk");
        const result = await runIvyAsk({
          organizationId: req.ivyUser.organizationId,
          userId: req.ivyUser.id,
          message: String(message),
          conversationId,
          history,
          openai,
          page,
          viewerRole: req.ivyUser.role,
          finding: parseFindingAskInput(finding),
        });
        res.json({ ...result, maintenanceIntake: null });
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Query failed" });
      }
    },
  );

  app.get(
    "/api/ivy/inspection-create-options",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const { listIvyInspectionCreateOptions } = await import("./inspectionActHelpers");
        const options = await listIvyInspectionCreateOptions(req.ivyUser.organizationId);
        res.json(options);
      } catch (e: any) {
        console.error("[ivy] inspection create options failed", e);
        res.status(500).json({ message: "Failed to load inspection options" });
      }
    },
  );

  app.get(
    "/api/ivy/maintenance-properties",
    isAuthenticated,
    requireRole(...ivyRoles),
    async (req: any, res) => {
      try {
        const user = await storage.getUser(req.user.id);
        if (!user?.organizationId) {
          return res.status(400).json({ message: "User must belong to an organization" });
        }
        const { listOperatorMaintenanceProperties } = await import("./handleOperatorIvyMaintenanceChat");
        const properties = await listOperatorMaintenanceProperties(user.organizationId);
        res.json(properties);
      } catch (e: any) {
        console.error("[ivy] maintenance properties failed", e);
        res.status(500).json({ message: "Failed to load properties" });
      }
    },
  );

  app.get(
    "/api/ivy/conversations",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      const rows = await db
        .select()
        .from(ivyConversations)
        .where(
          and(
            eq(ivyConversations.organizationId, req.ivyUser.organizationId),
            eq(ivyConversations.userId, req.ivyUser.id),
          ),
        )
        .orderBy(desc(ivyConversations.updatedAt))
        .limit(50);
      res.json(rows);
    },
  );

  app.get(
    "/api/ivy/conversations/:id/messages",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      const messages = await listConversationMessages({
        conversationId: String(req.params.id),
        organizationId: req.ivyUser.organizationId,
        userId: req.ivyUser.id,
      });
      if (!messages) return res.status(404).json({ message: "Conversation not found" });
      res.json(messages);
    },
  );

  app.post(
    "/api/ivy/proposals/preview",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const instruction = String(req.body?.instruction || "").trim();
        if (!instruction) return res.status(400).json({ message: "instruction required" });
        const result = await previewInstructProposal({
          organizationId: req.ivyUser.organizationId,
          userId: req.ivyUser.id,
          instruction,
          contextType: req.body?.contextType,
          contextId: req.body?.contextId,
          hintParams: req.body?.hintParams,
        });
        res.json(result);
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Preview failed" });
      }
    },
  );

  app.post(
    "/api/ivy/proposals/cue",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const result = await previewCueProposal({
          organizationId: req.ivyUser.organizationId,
          userId: req.ivyUser.id,
          cue: {
            actionType: req.body?.actionType,
            params: req.body?.params || {},
            title: req.body?.title,
          },
        });
        res.json(result);
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Cue preview failed" });
      }
    },
  );

  app.get(
    "/api/ivy/cues",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const contextType = String(req.query.contextType || "workspace");
        const contextId = req.query.contextId ? String(req.query.contextId) : null;
        const cues = await listCuesForContext({
          organizationId: req.ivyUser.organizationId,
          userId: req.ivyUser.id,
          contextType,
          contextId,
        });
        res.json({ cues });
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Cues failed" });
      }
    },
  );

  app.get(
    "/api/ivy/actions",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (_req: any, res) => {
      res.json({
        actions: listActionDefinitions().map((a) => ({
          type: a.type,
          label: a.label,
          description: a.description,
          risk: a.risk,
          roles: a.roles || [],
        })),
        types: listActionTypes(),
      });
    },
  );

  // What IVY has done (newest first), in plain sentences.
  app.get(
    "/api/ivy/activity",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const { getIvyActivityFeed, safeTimeZone } = await import("./activityService");
        const policy = await getCurrentPolicy(req.ivyUser.organizationId);
        const before = req.query.before ? new Date(String(req.query.before)) : null;
        res.json(
          await getIvyActivityFeed(req.ivyUser.organizationId, {
            before,
            area: req.query.area ? String(req.query.area) : null,
            actor: req.query.actor === "ivy" || req.query.actor === "person" ? req.query.actor : null,
            record: req.query.record ? String(req.query.record).slice(0, 120) : null,
            timeZone: safeTimeZone(req.query.tz, policy.briefingTimezone),
          }),
        );
      } catch (e: any) {
        console.error("[ivy] activity feed failed", e);
        res.status(500).json({ message: "Could not load IVY's activity" });
      }
    },
  );

  // What IVY is doing right now, what is waiting, and her schedule.
  app.get(
    "/api/ivy/activity/now",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const { getIvyActivityNow, safeTimeZone } = await import("./activityService");
        const policy = await getCurrentPolicy(req.ivyUser.organizationId);
        res.json(
          await getIvyActivityNow(
            req.ivyUser.organizationId,
            safeTimeZone(req.query.tz, policy.briefingTimezone),
          ),
        );
      } catch (e: any) {
        console.error("[ivy] activity status failed", e);
        res.status(500).json({ message: "Could not load what IVY is doing" });
      }
    },
  );

  app.get(
    "/api/ivy/audit",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      const rows = await db
        .select()
        .from(ivyAuditEvents)
        .where(eq(ivyAuditEvents.organizationId, req.ivyUser.organizationId))
        .orderBy(desc(ivyAuditEvents.createdAt))
        .limit(Math.min(Number(req.query.limit) || 200, 1000));
      res.json(rows);
    },
  );

  app.get(
    "/api/ivy/audit.csv",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      const rows = await db
        .select()
        .from(ivyAuditEvents)
        .where(eq(ivyAuditEvents.organizationId, req.ivyUser.organizationId))
        .orderBy(desc(ivyAuditEvents.createdAt))
        .limit(2000);
      const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const lines = [
        "createdAt,action,actorType,actorId,entityType,entityId,rationale",
        ...rows.map(
          (r) =>
            [
              esc(r.createdAt?.toISOString?.() || r.createdAt),
              esc(r.action),
              esc(r.actorType),
              esc(r.actorId),
              esc(r.entityType),
              esc(r.entityId),
              esc(r.rationale),
            ].join(","),
        ),
      ];
      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", "attachment; filename=ivy-audit.csv");
      res.send(lines.join("\n"));
    },
  );

  app.get(
    "/api/ivy/proposals",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      res.json(await listProposals(req.ivyUser.organizationId, req.query.status as string | undefined));
    },
  );

  app.post(
    "/api/ivy/proposals/:id/confirm",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const result = await confirmProposal({
          organizationId: req.ivyUser.organizationId,
          userId: req.ivyUser.id,
          proposalId: String(req.params.id),
        });
        res.json(result);
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Confirm failed" });
      }
    },
  );

  app.get(
    "/api/ivy/jobs",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      if (req.query.stuck === "1") {
        const { listStuckActJobs } = await import("./jobWorker");
        return res.json(await listStuckActJobs(req.ivyUser.organizationId));
      }
      const rows = await db
        .select()
        .from(ivyJobs)
        .where(eq(ivyJobs.organizationId, req.ivyUser.organizationId))
        .orderBy(desc(ivyJobs.createdAt))
        .limit(100);
      res.json(rows);
    },
  );

  app.get(
    "/api/ivy/jobs/dead-letter",
    isAuthenticated,
    requireRole("owner"),
    requireIvyUser,
    async (req: any, res) => {
      const rows = await db
        .select()
        .from(ivyJobs)
        .where(
          and(
            eq(ivyJobs.organizationId, req.ivyUser.organizationId),
            eq(ivyJobs.status, "dead_letter"),
          ),
        )
        .orderBy(desc(ivyJobs.updatedAt))
        .limit(100);
      res.json(rows);
    },
  );

  app.post(
    "/api/ivy/jobs/:id/retry",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const { retryIvyJob } = await import("./jobWorker");
        const row = await retryIvyJob({
          organizationId: req.ivyUser.organizationId,
          jobId: String(req.params.id),
          userId: req.ivyUser.id,
        });
        res.json(row);
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Retry failed" });
      }
    },
  );

  app.get(
    "/api/ivy/monitor/alerts",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        // Optional rescan when ?scan=1 (default for legacy clients without filters)
        const shouldScan =
          String(req.query.scan || "") === "1" ||
          (!req.query.status && !req.query.listOnly);
        if (shouldScan) {
          const result = await runMonitorScan(req.ivyUser.organizationId, req.ivyUser.id);
          const durable = await listMonitorAlerts(req.ivyUser.organizationId, {
            status: req.query.status ? String(req.query.status) : undefined,
            severity: req.query.severity ? String(req.query.severity) : undefined,
            category: req.query.category ? String(req.query.category) : undefined,
            propertyId: req.query.propertyId ? String(req.query.propertyId) : undefined,
            blockId: req.query.blockId ? String(req.query.blockId) : undefined,
            q: req.query.q ? String(req.query.q) : undefined,
          });
          return res.json({ ...result, durableAlerts: durable, alerts: result.alerts });
        }
        const durable = await listMonitorAlerts(req.ivyUser.organizationId, {
          status: req.query.status ? String(req.query.status) : undefined,
          severity: req.query.severity ? String(req.query.severity) : undefined,
          category: req.query.category ? String(req.query.category) : undefined,
          propertyId: req.query.propertyId ? String(req.query.propertyId) : undefined,
          blockId: req.query.blockId ? String(req.query.blockId) : undefined,
          assigneeUserId: req.query.assigneeUserId ? String(req.query.assigneeUserId) : undefined,
          q: req.query.q ? String(req.query.q) : undefined,
          includeHistory: String(req.query.includeHistory || "") === "1",
        });
        res.json({
          alerts: durable.map((a) => ({
            id: a.id,
            category: a.category,
            title: a.title,
            detail: a.detail,
            href: a.href,
            recordType: a.recordType,
            recordId: a.recordId,
            severity: a.severity,
            status: a.status,
            windowKey: a.windowKey,
          })),
          durableAlerts: durable,
        });
      } catch (e: any) {
        res.status(500).json({ message: e.message || "Monitor failed" });
      }
    },
  );

  app.post(
    "/api/ivy/monitor/scan",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const result = await runMonitorScan(req.ivyUser.organizationId, req.ivyUser.id);
        res.json(result);
      } catch (e: any) {
        res.status(500).json({ message: e.message || "Monitor scan failed" });
      }
    },
  );

  app.post(
    "/api/ivy/monitor/alerts/:id/acknowledge",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const row = await acknowledgeAlert({
          organizationId: req.ivyUser.organizationId,
          alertId: String(req.params.id),
          userId: req.ivyUser.id,
        });
        res.json(row);
      } catch (e: any) {
        res.status(400).json({ message: e.message || "Acknowledge failed" });
      }
    },
  );

  app.post(
    "/api/ivy/monitor/alerts/:id/snooze",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const untilRaw = req.body?.until || req.body?.snoozedUntil;
        const hours = Number(req.body?.hours || 24);
        const until = untilRaw
          ? new Date(String(untilRaw))
          : new Date(Date.now() + Math.max(1, hours) * 60 * 60 * 1000);
        const row = await snoozeAlert({
          organizationId: req.ivyUser.organizationId,
          alertId: String(req.params.id),
          userId: req.ivyUser.id,
          until,
        });
        res.json(row);
      } catch (e: any) {
        res.status(400).json({ message: e.message || "Snooze failed" });
      }
    },
  );

  app.post(
    "/api/ivy/monitor/alerts/:id/dismiss",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const row = await dismissAlert({
          organizationId: req.ivyUser.organizationId,
          alertId: String(req.params.id),
          userId: req.ivyUser.id,
          reason: String(req.body?.reason || ""),
        });
        res.json(row);
      } catch (e: any) {
        res.status(400).json({ message: e.message || "Dismiss failed" });
      }
    },
  );

  app.get(
    "/api/ivy/monitor/alerts/history",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      res.json(await getAlertHistory(req.ivyUser.organizationId, Number(req.query.limit) || 50));
    },
  );

  app.get(
    "/api/ivy/recommendations",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const { buildRecommendationCards } = await import("./recommendationService");
        res.json({ recommendations: await buildRecommendationCards(req.ivyUser.organizationId) });
      } catch (e: any) {
        res.status(500).json({ message: e.message || "Recommendations failed" });
      }
    },
  );

  app.post(
    "/api/ivy/recommendations/:id/promote",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const { promoteRecommendationToProposal } = await import("./recommendationService");
        const result = await promoteRecommendationToProposal({
          organizationId: req.ivyUser.organizationId,
          userId: req.ivyUser.id,
          recommendationId: String(req.params.id),
        });
        res.json(result);
      } catch (e: any) {
        res.status(400).json({ message: e.message || "Promote failed" });
      }
    },
  );

  app.get(
    "/api/ivy/attention",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const { getIvyAttention } = await import("./attentionService");
        const payload = await getIvyAttention(req.ivyUser.organizationId, {
          viewerRole: req.ivyUser.role,
          viewerUserId: req.ivyUser.id,
          page: {
            pageKey: typeof req.query.pageKey === "string" ? req.query.pageKey : null,
            contextType: typeof req.query.contextType === "string" ? req.query.contextType : null,
            contextId: typeof req.query.contextId === "string" ? req.query.contextId : null,
            propertyId: typeof req.query.propertyId === "string" ? req.query.propertyId : null,
            path: typeof req.query.path === "string" ? req.query.path : null,
          },
        });
        res.json(payload);
      } catch (e: any) {
        res.status(500).json({ message: e.message || "Attention failed" });
      }
    },
  );

  app.get(
    "/api/ivy/briefing",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      const latest = await getLatestBriefing(req.ivyUser.organizationId);
      res.json(latest);
    },
  );

  app.get(
    "/api/ivy/briefing/export",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      const latest = await getLatestBriefing(req.ivyUser.organizationId);
      if (!latest) return res.status(404).json({ message: "No briefing" });
      const format = String(req.query.format || "md").toLowerCase();
      if (format === "csv") {
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", 'attachment; filename="ivy-briefing.csv"');
        return res.send(exportBriefingCsv(latest));
      }
      res.setHeader("Content-Type", "text/markdown; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="ivy-briefing.md"');
      res.send(exportBriefingMarkdown(latest));
    },
  );

  app.post(
    "/api/ivy/briefing",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      let openai: OpenAI | null = null;
      try {
        openai = getOpenAI();
      } catch (err: any) {
        console.warn("[ivy] OpenAI unavailable for briefing:", err?.message || err);
        openai = null;
      }
      const filters: BriefingFilters = {
        range: req.body?.range || req.query?.range,
        from: req.body?.from || req.query?.from,
        to: req.body?.to || req.query?.to,
        propertyId: req.body?.propertyId || req.query?.propertyId,
        blockId: req.body?.blockId || req.query?.blockId,
        assigneeUserId: req.body?.assigneeUserId || req.query?.assigneeUserId,
        severity: req.body?.severity || req.query?.severity,
        portfolioId: req.body?.portfolioId || req.query?.portfolioId,
      };
      const row = await generateBriefing({
        organizationId: req.ivyUser.organizationId,
        openai,
        filters,
        viewerRole: req.ivyUser.role,
      });
      res.json(row);
    },
  );

  app.get(
    "/api/ivy/decisions",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      res.json(
        await listDecisions(req.ivyUser.organizationId, {
          status: req.query.status ? String(req.query.status) : undefined,
          decisionType: req.query.decisionType ? String(req.query.decisionType) : undefined,
          severity: req.query.severity ? String(req.query.severity) : undefined,
          caseId: req.query.caseId ? String(req.query.caseId) : undefined,
          approverUserId: req.query.approverUserId
            ? String(req.query.approverUserId)
            : undefined,
          q: req.query.q ? String(req.query.q) : undefined,
        }),
      );
    },
  );

  app.post(
    "/api/ivy/decisions/bulk",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const { bulkResolveLowRisk } = await import("./decisionService");
        const ids = Array.isArray(req.body?.decisionIds) ? req.body.decisionIds.map(String) : [];
        const action = req.body?.action === "reject" ? "reject" : "approve";
        const reason = String(req.body?.reason || "").trim();
        if (!reason) return res.status(400).json({ message: "reason required" });
        if (!ids.length) return res.status(400).json({ message: "decisionIds required" });
        res.json(
          await bulkResolveLowRisk({
            organizationId: req.ivyUser.organizationId,
            userId: req.ivyUser.id,
            decisionIds: ids,
            action,
            reason,
          }),
        );
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Bulk resolve failed" });
      }
    },
  );

  app.get(
    "/api/ivy/outbox/stats",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const { getOutboxStats, listOutboxDeadLetters } = await import("./outboxService");
        const stats = await getOutboxStats(req.ivyUser.organizationId);
        const dead =
          req.query.includeDead === "1"
            ? await listOutboxDeadLetters(req.ivyUser.organizationId)
            : undefined;
        res.json({ stats, dead });
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Outbox stats failed" });
      }
    },
  );

  app.get(
    "/api/ivy/channels/status",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (_req: any, res) => {
      // Inspect360 tenant messaging uses the communications inbox (app/portal).
      // Optional providers: email (Resend / COMMUNICATIONS_*), SMS (TextMagic), WhatsApp.
      const emailConfigured = !!(
        process.env.COMMUNICATIONS_EMAIL_API_KEY || process.env.RESEND_API_KEY
      );
      const whatsappConfigured = !!process.env.COMMUNICATIONS_WHATSAPP_TOKEN;
      const smsFlag = (process.env.TEXTMAGIC_ENABLED || "").toLowerCase();
      const smsConfigured =
        smsFlag !== "false" &&
        smsFlag !== "0" &&
        smsFlag !== "no" &&
        !!(process.env.TEXTMAGIC_USERNAME && process.env.TEXTMAGIC_API_KEY);

      res.json({
        employeeDirected: true,
        autoSend: false,
        providers: {
          app: {
            configured: true,
            outbound: "communications_inbox",
            note: "Tenant-visible replies post to Inspect360 communications cases",
          },
          email: {
            configured: emailConfigured,
            webhookSecret: !!process.env.COMMUNICATIONS_EMAIL_WEBHOOK_SECRET,
            outbound: emailConfigured ? "configured" : "optional_not_configured",
          },
          whatsapp: {
            configured: whatsappConfigured,
            webhookSecret: !!process.env.COMMUNICATIONS_WHATSAPP_WEBHOOK_SECRET,
            outbound: whatsappConfigured
              ? "template_only_when_configured"
              : "optional_not_configured",
          },
          sms: {
            configured: smsConfigured,
            outbound: smsConfigured ? "textmagic" : "optional_not_configured",
          },
        },
        tenantMessaging: {
          connected: true,
          channel: "app",
          note: "Message tenant drafts a communications case reply (Decision Centre approval required).",
        },
        sms: {
          connected: smsConfigured,
          note: smsConfigured
            ? "TextMagic SMS available for templated events."
            : "SMS optional — set TEXTMAGIC_USERNAME / TEXTMAGIC_API_KEY to enable.",
        },
        summary:
          "Tenant messaging uses Inspect360 communications. Silent auto-send stays off (Employee-directed).",
        note: "Inbound verify + triage pipeline active; outbound tenant messages require Decision Centre approval.",
      });
    },
  );

  app.get(
    "/api/ivy/usage/today",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const start = new Date();
        start.setUTCHours(0, 0, 0, 0);
        const [row] = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(ivyAuditEvents)
          .where(
            and(
              eq(ivyAuditEvents.organizationId, req.ivyUser.organizationId),
              eq(ivyAuditEvents.action, "ivy.ask"),
              gte(ivyAuditEvents.createdAt, start),
            ),
          );
        res.json({
          asksToday: Number(row?.count || 0),
          dayStartUtc: start.toISOString(),
        });
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Usage failed" });
      }
    },
  );

  app.get(
    "/api/ivy/dashboard-cache/stats",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (_req: any, res) => {
      const cache = (globalThis as any).__ivyDashboardStatsCache as
        | Map<string, { at: number; payload: unknown; hitCount?: number }>
        | undefined;
      const entries = cache ? [...cache.entries()] : [];
      res.json({
        size: entries.length,
        ttlMs: 30_000,
        target: "p95 under 2s for cached HIT reads",
        entries: entries.slice(0, 20).map(([key, v]) => ({
          key,
          ageMs: Date.now() - v.at,
          fresh: Date.now() - v.at < 30_000,
        })),
      });
    },
  );

  app.post(
    "/api/ivy/decisions/:id/resolve",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const action = String(req.body?.action || "");
        if (!["approve", "reject", "request_info", "refer"].includes(action)) {
          return res.status(400).json({ message: "Invalid action" });
        }
        const updated = await resolveDecision({
          organizationId: req.ivyUser.organizationId,
          userId: req.ivyUser.id,
          decisionId: String(req.params.id),
          action: action as any,
          reason: req.body?.reason,
        });
        res.json(updated);
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Resolve failed" });
      }
    },
  );

  app.post(
    "/api/ivy/compliance/rules",
    isAuthenticated,
    requireRole("owner"),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const body = z
          .object({
            jurisdiction: z.string().trim().min(1).max(64),
            obligationType: z.string().trim().min(1).max(128),
            propertyType: z.string().max(64).optional(),
            tenureType: z.string().max(64).optional(),
            version: z.number().int().positive(),
            effectiveFrom: z.coerce.date(),
            effectiveTo: z.coerce.date().optional(),
            renewalLeadDays: z.number().int().min(0).max(3650),
            validityDays: z.number().int().positive().max(36500).optional(),
            rules: z.record(z.unknown()).optional(),
          })
          .parse(req.body || {});
        const rule = await publishComplianceRule({
          organizationId: req.ivyUser.organizationId,
          approvedByUserId: req.ivyUser.id,
          ...body,
          effectiveFrom: body.effectiveFrom.toISOString().slice(0, 10),
          effectiveTo: body.effectiveTo?.toISOString().slice(0, 10),
        });
        res.status(201).json(rule);
      } catch (e: any) {
        res
          .status(e instanceof z.ZodError ? 400 : e.status || 500)
          .json({ message: e.message || "Compliance rule publication failed" });
      }
    },
  );

  app.post(
    "/api/ivy/compliance/obligations",
    isAuthenticated,
    requireRole("owner", "compliance"),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const body = z
          .object({
            obligationType: z.string().trim().min(1).max(128),
            propertyId: z.string().min(1).optional(),
            blockId: z.string().min(1).optional(),
            complianceDocumentId: z.string().min(1).optional(),
            jurisdiction: z.string().trim().min(1).max(64),
            propertyType: z.string().max(64).optional(),
            tenureType: z.string().max(64).optional(),
            dueAt: z.coerce.date().optional(),
            ownerUserId: z.string().min(1).optional(),
          })
          .parse(req.body || {});
        const obligation = await registerComplianceObligation({
          organizationId: req.ivyUser.organizationId,
          ...body,
        });
        res.status(201).json(obligation);
      } catch (e: any) {
        res
          .status(e instanceof z.ZodError ? 400 : e.status || 500)
          .json({ message: e.message || "Compliance obligation registration failed" });
      }
    },
  );

  app.post(
    "/api/ivy/compliance/obligations/:id/evidence",
    isAuthenticated,
    requireRole("owner", "compliance"),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const body = z
          .object({
            evidenceType: z.string().trim().min(1).max(64),
            evidenceRef: z.string().trim().min(1).max(512),
            complianceDocumentId: z.string().min(1).optional(),
            validFrom: z.coerce.date().optional(),
            validUntil: z.coerce.date().optional(),
          })
          .parse(req.body || {});
        const evidence = await submitComplianceEvidence({
          organizationId: req.ivyUser.organizationId,
          obligationId: String(req.params.id),
          submittedByUserId: req.ivyUser.id,
          ...body,
        });
        res.status(201).json(evidence);
      } catch (e: any) {
        res
          .status(e instanceof z.ZodError ? 400 : e.status || 500)
          .json({ message: e.message || "Compliance evidence submission failed" });
      }
    },
  );

  app.post(
    "/api/ivy/compliance/obligations/:id/evidence/:evidenceId/verify",
    isAuthenticated,
    requireRole("owner", "compliance"),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const body = z
          .object({
            outcome: z.enum(["verified", "not_applicable", "rejected"]),
            reason: z.string().trim().max(1000).optional(),
          })
          .refine(
            (value) => value.outcome !== "rejected" || Boolean(value.reason),
            { message: "A reason is required when rejecting evidence" },
          )
          .parse(req.body || {});
        const result = await verifyComplianceEvidence({
          organizationId: req.ivyUser.organizationId,
          obligationId: String(req.params.id),
          evidenceId: String(req.params.evidenceId),
          verifierUserId: req.ivyUser.id,
          ...body,
        });
        res.json(result);
      } catch (e: any) {
        res
          .status(e instanceof z.ZodError ? 400 : e.status || 500)
          .json({ message: e.message || "Compliance evidence verification failed" });
      }
    },
  );

  app.post(
    "/api/ivy/shared-asset-cases",
    isAuthenticated,
    requireRole("owner", "maintenance_admin"),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const body = z
          .object({
            blockId: z.string().min(1),
            sourcePropertyId: z.string().min(1),
            assetScope: z.enum(["property", "block"]),
            title: z.string().trim().min(1).max(512),
            summary: z.string().trim().min(1).max(5000),
            severity: z.enum(["low", "medium", "high", "urgent", "safety"]).optional(),
            sourceType: z.string().trim().min(1).max(64),
            sourceId: z.string().min(1),
          })
          .parse(req.body || {});
        const result = await createSharedAssetCase({
          organizationId: req.ivyUser.organizationId,
          ...body,
        });
        res.status(201).json(result);
      } catch (e: any) {
        res
          .status(e instanceof z.ZodError ? 400 : e.status || 500)
          .json({ message: e.message || "Shared asset case creation failed" });
      }
    },
  );

  app.post(
    "/api/ivy/rent-periods/:id/reminder-suppressions",
    isAuthenticated,
    requireRole("owner", "clerk", "maintenance_admin"),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const body = z
          .object({
            tenantAssignmentId: z.string().min(1),
            kind: z.enum(["dispute", "payment_arrangement"]),
            reason: z.string().trim().min(1).max(2000),
            sourceRef: z.string().trim().max(255).optional(),
            activeUntil: z.coerce.date().optional(),
          })
          .parse(req.body || {});
        const row = await createRentReminderSuppression({
          organizationId: req.ivyUser.organizationId,
          rentPeriodId: String(req.params.id),
          createdByUserId: req.ivyUser.id,
          ...body,
        });
        res.status(201).json(row);
      } catch (e: any) {
        res
          .status(e instanceof z.ZodError ? 400 : e.status || 500)
          .json({ message: e.message || "Rent reminder suppression failed" });
      }
    },
  );

  app.get(
    "/api/ivy/policies/current",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      res.json(await getCurrentPolicy(req.ivyUser.organizationId));
    },
  );

  app.put(
    "/api/ivy/policies",
    isAuthenticated,
    requireRole("owner"),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const updated = await updatePolicy(req.ivyUser.organizationId, req.ivyUser.id, req.body || {});
        res.json(updated);
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Update failed" });
      }
    },
  );

  app.post(
    "/api/ivy/policies/simulate",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      const current = await getCurrentPolicy(req.ivyUser.organizationId);
      const simulated = { ...current, ...(req.body || {}), id: "simulated", version: current.version + 1 };
      const holidaySimulation = await simulatePolicyHolidayCover(
        req.ivyUser.organizationId,
        req.body || {},
      );
      res.json({
        current,
        simulated,
        diff: policyDiff(current, simulated),
        holidaySimulation,
      });
    },
  );

  app.post(
    "/api/ivy/automation/pause",
    isAuthenticated,
    requireRole("owner"),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const paused = !!req.body?.paused;
        const policy = await setAutomationPaused(
          req.ivyUser.organizationId,
          req.ivyUser.id,
          paused,
        );
        res.json(policy);
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Pause update failed" });
      }
    },
  );

  app.get(
    "/api/ivy/properties/:propertyId/pulse",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        res.json(
          await getPropertyPulse(req.ivyUser.organizationId, String(req.params.propertyId), {
            viewerRole: req.ivyUser.role,
          }),
        );
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Pulse failed" });
      }
    },
  );

  app.get(
    "/api/ivy/properties/:propertyId/handover",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const opts = {
          from: req.query.from ? new Date(String(req.query.from)) : undefined,
          to: req.query.to ? new Date(String(req.query.to)) : undefined,
          ownerUserId: req.query.ownerUserId ? String(req.query.ownerUserId) : undefined,
        };
        res.json(
          await buildHandover(req.ivyUser.organizationId, String(req.params.propertyId), opts),
        );
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Handover failed" });
      }
    },
  );

  app.get(
    "/api/ivy/properties/:propertyId/handover.csv",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const { handoverToCsv } = await import("./pulseService");
        const handover = await buildHandover(
          req.ivyUser.organizationId,
          String(req.params.propertyId),
        );
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename=ivy-handover-${req.params.propertyId}.csv`,
        );
        res.send(handoverToCsv(handover));
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Handover CSV failed" });
      }
    },
  );

  app.get(
    "/api/ivy/properties/:propertyId/handover.pdf",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const { handoverToHtml } = await import("./pulseService");
        const handover = await buildHandover(
          req.ivyUser.organizationId,
          String(req.params.propertyId),
        );
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.send(handoverToHtml(handover));
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Handover PDF failed" });
      }
    },
  );

  app.get(
    "/api/ivy/watch",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const { getPortfolioWatch } = await import("./watchService");
        res.json(await getPortfolioWatch(req.ivyUser.organizationId));
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Watch failed" });
      }
    },
  );

  app.get(
    "/api/ivy/cases",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      res.json(await listCases(req.ivyUser.organizationId));
    },
  );

  app.post(
    "/api/ivy/cases",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const row = await createOperationalCase({
          organizationId: req.ivyUser.organizationId,
          userId: req.ivyUser.id,
          caseType: String(req.body?.caseType || "maintenance"),
          title: String(req.body?.title || "IVY case"),
          summary: req.body?.summary,
          severity: req.body?.severity,
          propertyId: req.body?.propertyId,
          linkedMaintenanceId: req.body?.linkedMaintenanceId,
          linkedInspectionId: req.body?.linkedInspectionId,
        });
        res.json(row);
      } catch (e: any) {
        res.status(500).json({ message: e.message || "Create case failed" });
      }
    },
  );

  app.get(
    "/api/ivy/cases/by-entity",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const row = await findCaseForEntity({
          organizationId: req.ivyUser.organizationId,
          maintenanceId: req.query.maintenanceId ? String(req.query.maintenanceId) : undefined,
          inspectionId: req.query.inspectionId ? String(req.query.inspectionId) : undefined,
          complianceId: req.query.complianceId ? String(req.query.complianceId) : undefined,
          workOrderId: req.query.workOrderId ? String(req.query.workOrderId) : undefined,
          communicationCaseId: req.query.communicationCaseId
            ? String(req.query.communicationCaseId)
            : undefined,
        });
        res.json({ case: row });
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Lookup failed" });
      }
    },
  );

  app.get(
    "/api/ivy/cases/:id/flow",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        res.json(await getCaseFlow(req.ivyUser.organizationId, String(req.params.id)));
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Flow failed" });
      }
    },
  );

  app.post(
    "/api/ivy/cases/:id/stages/:stageKey",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        res.json(
          await advanceStage({
            organizationId: req.ivyUser.organizationId,
            caseId: String(req.params.id),
            stageKey: String(req.params.stageKey),
            status: String(req.body?.status || "completed"),
            userId: req.ivyUser.id,
          }),
        );
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Advance failed" });
      }
    },
  );

  app.get(
    "/api/ivy/reports",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      const to = req.query.to ? new Date(String(req.query.to)) : new Date();
      const from = req.query.from
        ? new Date(String(req.query.from))
        : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
      const report = await buildIvyReport({
        organizationId: req.ivyUser.organizationId,
        from,
        to,
        userId: req.ivyUser.id,
      });
      res.json(report);
    },
  );

  app.get(
    "/api/ivy/reports.csv",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      const to = req.query.to ? new Date(String(req.query.to)) : new Date();
      const from = req.query.from
        ? new Date(String(req.query.from))
        : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
      const report = await buildIvyReport({
        organizationId: req.ivyUser.organizationId,
        from,
        to,
        userId: req.ivyUser.id,
      });
      const lines = [
        "metric,label,numerator,denominator,definition",
        ...report.metrics.map(
          (m) =>
            `${m.key},"${m.label}",${m.numerator},${m.denominator},"${(m.definition || "").replace(/"/g, '""')}"`,
        ),
      ];
      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", "attachment; filename=ivy-report.csv");
      res.send(lines.join("\n"));
    },
  );

  app.get(
    "/api/ivy/reports/board.md",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      const { buildBoardMarkdown } = await import("./reportsService");
      const to = req.query.to ? new Date(String(req.query.to)) : new Date();
      const from = req.query.from
        ? new Date(String(req.query.from))
        : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
      const report = await buildIvyReport({
        organizationId: req.ivyUser.organizationId,
        from,
        to,
        userId: req.ivyUser.id,
      });
      res.setHeader("Content-Type", "text/markdown; charset=utf-8");
      res.setHeader("Content-Disposition", "attachment; filename=ivy-board-report.md");
      res.send(buildBoardMarkdown(report));
    },
  );

  app.get(
    "/api/ivy/reports/board.pdf",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      const { buildBoardHtml } = await import("./reportsService");
      const to = req.query.to ? new Date(String(req.query.to)) : new Date();
      const from = req.query.from
        ? new Date(String(req.query.from))
        : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
      const report = await buildIvyReport({
        organizationId: req.ivyUser.organizationId,
        from,
        to,
        userId: req.ivyUser.id,
      });
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.send(buildBoardHtml(report));
    },
  );

  app.post(
    "/api/ivy/retention/purge-stub",
    isAuthenticated,
    requireRole("owner"),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const policy = await getCurrentPolicy(req.ivyUser.organizationId);
        const days = Number(
          req.body?.retentionDays ??
            (policy.rulesJson as any)?.retentionDays ??
            365,
        );
        const { runRetentionPurgeStub } = await import("./reportsService");
        res.json(await runRetentionPurgeStub(req.ivyUser.organizationId, days));
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Retention stub failed" });
      }
    },
  );

  app.post(
    "/api/ivy/org/enable",
    isAuthenticated,
    requireRole("owner"),
    async (req: any, res) => {
      const user = await storage.getUser(req.user.id);
      if (!user?.organizationId) return res.status(400).json({ message: "No organisation" });
      const { organizations } = await import("@shared/schema");
      await db
        .update(organizations)
        .set({ ivyEnabled: !!req.body?.enabled, updatedAt: new Date() })
        .where(eq(organizations.id, user.organizationId));
      if (req.body?.enabled) await getCurrentPolicy(user.organizationId);
      res.json({ enabled: !!req.body?.enabled });
    },
  );

  // --- IVY email digests (opt-in; org flag default off) ---
  const emailTestRate = new Map<string, number>();

  app.get(
    "/api/ivy/emails",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const { getOrCreateEmailSettings } = await import("./emailDigestService");
        const { resolveMonitorRules } = await import("./policyRules");
        const settings = await getOrCreateEmailSettings({
          organizationId: req.ivyUser.organizationId,
          userId: req.ivyUser.id,
        });
        const policy = await getCurrentPolicy(req.ivyUser.organizationId);
        const rules = resolveMonitorRules(policy.rulesJson as Record<string, unknown>);
        res.json({ ...settings, orgEmailDigestsEnabled: rules.emailDigestsEnabled });
      } catch (e: any) {
        res.status(500).json({ message: e.message || "Email settings failed" });
      }
    },
  );

  app.put(
    "/api/ivy/emails",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const { updateEmailSettings } = await import("./emailDigestService");
        const body = req.body || {};
        const row = await updateEmailSettings({
          organizationId: req.ivyUser.organizationId,
          userId: req.ivyUser.id,
          patch: {
            morningEnabled:
              body.morningEnabled != null ? !!body.morningEnabled : undefined,
            morningHour:
              body.morningHour != null ? Number(body.morningHour) : undefined,
            morningMinute:
              body.morningMinute != null ? Number(body.morningMinute) : undefined,
            daysMask: body.daysMask != null ? Number(body.daysMask) : undefined,
            urgentEnabled:
              body.urgentEnabled != null ? !!body.urgentEnabled : undefined,
            offeredAt:
              body.offeredAt === null
                ? null
                : body.markOffered
                  ? new Date()
                  : undefined,
            timezone:
              typeof body.timezone === "string" ? body.timezone : undefined,
          },
        });
        res.json(row);
      } catch (e: any) {
        res.status(400).json({ message: e.message || "Update email settings failed" });
      }
    },
  );

  app.post(
    "/api/ivy/emails/test",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      try {
        const key = `${req.ivyUser.organizationId}:${req.ivyUser.id}`;
        const last = emailTestRate.get(key) || 0;
        if (Date.now() - last < 60_000) {
          return res.status(429).json({ message: "Test email limited to once per minute" });
        }
        emailTestRate.set(key, Date.now());
        const { sendTestDigest } = await import("./emailDigestService");
        res.json(
          await sendTestDigest({
            organizationId: req.ivyUser.organizationId,
            userId: req.ivyUser.id,
          }),
        );
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Test email failed" });
      }
    },
  );

  // Confirm-first turn-off page (mail scanners only GET).
  app.get("/api/ivy/emails/off", async (req, res) => {
    const token = String(req.query.token || "");
    const { verifyIvyEmailOffToken } = await import("./emailOffToken");
    const payload = verifyIvyEmailOffToken(token);
    if (!payload) {
      return res
        .status(400)
        .type("html")
        .send("<html><body><p>Invalid or expired link.</p></body></html>");
    }
    const safeToken = encodeURIComponent(token);
    res.type("html").send(`<!DOCTYPE html><html><head><meta charset="utf-8"/><title>Turn off IVY emails</title></head>
<body style="font-family:system-ui;padding:32px;max-width:480px">
  <h1>Turn off IVY emails?</h1>
  <p>Confirm to stop morning and urgent digests for your account.</p>
  <form method="POST" action="/api/ivy/emails/off?token=${safeToken}">
    <button type="submit" style="padding:10px 16px;background:#00D5CC;border:0;border-radius:6px;font-weight:600;cursor:pointer">Confirm turn off</button>
  </form>
</body></html>`);
  });

  app.post("/api/ivy/emails/off", async (req, res) => {
    try {
      const token = String(req.body?.token || req.query?.token || "");
      const { disableEmailsFromToken } = await import("./emailDigestService");
      await disableEmailsFromToken(token);
      res
        .type("html")
        .send(
          "<html><body><p>IVY emails are turned off for your account.</p></body></html>",
        );
    } catch (e: any) {
      res
        .status(e.status || 400)
        .type("html")
        .send(`<html><body><p>${String(e.message || "Failed").replace(/</g, "")}</p></body></html>`);
    }
  });
}
