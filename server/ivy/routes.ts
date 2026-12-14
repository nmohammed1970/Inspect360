import type { Express, Request, Response, NextFunction } from "express";
import OpenAI from "openai";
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

let openaiClient: OpenAI | null = null;

function getOpenAI(): OpenAI {
  if (openaiClient) return openaiClient;
  const apiKey =
    process.env.AI_INTEGRATIONS_OPENAI_API_KEY || process.env.OPENAI_API_KEY;
  const baseURL = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  if (!apiKey) {
    throw new Error("OpenAI API key not configured");
  }
  openaiClient = new OpenAI({
    apiKey,
    baseURL: baseURL || undefined,
  });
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
        const { message, history = [], pageLabel, contextType, contextId, location, pageKey } =
          req.body || {};
        if (!message?.trim()) return res.status(400).json({ message: "Message is required" });
        const page = {
          pageLabel: pageLabel ? String(pageLabel) : null,
          contextType: contextType ? String(contextType) : null,
          contextId: contextId ? String(contextId) : null,
          location: location ? String(location) : null,
          pageKey: pageKey ? String(pageKey) : null,
        };
        let openai: OpenAI | null = null;
        try {
          openai = getOpenAI();
        } catch (err: any) {
          console.warn("[ivy] OpenAI unavailable for chat:", err?.message || err);
          openai = null;
        }
        const result = await runIvyAsk({
          organizationId: user.organizationId,
          userId: user.id,
          message: String(message),
          conversationId: req.body?.conversationId,
          history,
          openai,
          page,
          viewerRole: user.role,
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
        } = req.body || {};
        if (!message?.trim()) return res.status(400).json({ message: "Message is required" });
        const page = {
          pageLabel: pageLabel ? String(pageLabel) : null,
          contextType: contextType ? String(contextType) : null,
          contextId: contextId ? String(contextId) : null,
          location: location ? String(location) : null,
          pageKey: pageKey ? String(pageKey) : null,
        };
        let openai: OpenAI | null = null;
        try {
          openai = getOpenAI();
        } catch (err: any) {
          console.warn("[ivy] OpenAI unavailable for query:", err?.message || err);
          openai = null;
        }
        const result = await runIvyAsk({
          organizationId: req.ivyUser.organizationId,
          userId: req.ivyUser.id,
          message: String(message),
          conversationId,
          history,
          openai,
          page,
          viewerRole: req.ivyUser.role,
        });
        res.json(result);
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Query failed" });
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
        .where(eq(ivyConversations.organizationId, req.ivyUser.organizationId))
        .orderBy(desc(ivyConversations.updatedAt))
        .limit(50);
      res.json(rows.filter((c) => c.userId === req.ivyUser.id));
    },
  );

  app.get(
    "/api/ivy/conversations/:id/messages",
    isAuthenticated,
    requireRole(...ivyRoles),
    requireIvyUser,
    async (req: any, res) => {
      const messages = await listConversationMessages(
        String(req.params.id),
        req.ivyUser.organizationId,
      );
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
      const heyConfigured = false;
      const smsConfigured = false;
      res.json({
        employeeDirected: true,
        autoSend: false,
        providers: {
          email: {
            configured: !!process.env.COMMUNICATIONS_EMAIL_API_KEY,
            webhookSecret: !!process.env.COMMUNICATIONS_EMAIL_WEBHOOK_SECRET,
            outbound: process.env.COMMUNICATIONS_EMAIL_API_KEY
              ? "configured"
              : "stub_queue_until_verified",
          },
          whatsapp: {
            configured: !!process.env.COMMUNICATIONS_WHATSAPP_TOKEN,
            webhookSecret: !!process.env.COMMUNICATIONS_WHATSAPP_WEBHOOK_SECRET,
            outbound: process.env.COMMUNICATIONS_WHATSAPP_TOKEN
              ? "template_only_when_configured"
              : "stub_queue_until_verified",
          },
          sms: { configured: smsConfigured, outbound: "hard_blocked_until_contract" },
          heyteam: { configured: heyConfigured, outbound: "hard_blocked_until_contract" },
        },
        heyteam: {
          connected: heyConfigured,
          note: "HeyTeam/SMS not connected — connect when API contract verified.",
        },
        sms: {
          connected: smsConfigured,
          note: "SMS outbound hard-blocked until verified contract.",
        },
        summary: "HeyTeam/SMS not connected — connect when API contract verified.",
        note: "Inbound verify + triage pipeline active; silent auto-send remains disabled (Employee-directed).",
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
        res.status(500).json({ message: e.message || "Update failed" });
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
      res.json({ current, simulated, diff: policyDiff(current, simulated) });
    },
  );

  app.post(
    "/api/ivy/automation/pause",
    isAuthenticated,
    requireRole("owner"),
    requireIvyUser,
    async (req: any, res) => {
      const paused = !!req.body?.paused;
      const policy = await setAutomationPaused(req.ivyUser.organizationId, req.ivyUser.id, paused);
      res.json(policy);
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
}
