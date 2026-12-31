import type { Express, Response } from "express";
import { requireRole } from "../auth";
import { storage } from "../storage";
import { whatsappConnectBodySchema } from "@shared/schema";
import {
  connectWhatsAppForOrg,
  disconnectWhatsAppConnection,
  listConnectionsForOrg,
  recordConnectError,
  refreshWhatsAppConnection,
} from "./connectionService";
import { WhatsAppGraphError } from "./graphClient";
import { registerWhatsAppWebhookRoutes } from "./webhookRoutes";

type Guard = (req: any, res: any, next: any) => void;

async function orgId(req: any, res: Response): Promise<string | null> {
  const user = await storage.getUser(req.user.id);
  if (!user?.organizationId) {
    res.status(403).json({ message: "Organisation required" });
    return null;
  }
  return user.organizationId;
}

function handleWhatsAppError(res: Response, error: unknown, fallback: string) {
  if (error instanceof WhatsAppGraphError) {
    return res
      .status(error.status >= 400 && error.status < 600 ? error.status : 502)
      .json({
        message: error.message,
      });
  }
  const message = error instanceof Error ? error.message : fallback;
  console.error(`[WhatsApp] ${fallback}:`, message);
  return res.status(500).json({ message: fallback });
}

export function registerWhatsAppRoutes(app: Express, isAuthenticated: Guard) {
  registerWhatsAppWebhookRoutes(app);

  app.get(
    "/api/whatsapp/connections",
    isAuthenticated,
    requireRole("owner", "clerk"),
    async (req: any, res) => {
      try {
        const organizationId = await orgId(req, res);
        if (!organizationId) return;
        const payload = await listConnectionsForOrg(organizationId);
        res.json(payload);
      } catch (error) {
        handleWhatsAppError(res, error, "Failed to load WhatsApp connections");
      }
    },
  );

  app.post(
    "/api/whatsapp/connect",
    isAuthenticated,
    requireRole("owner"),
    async (req: any, res) => {
      const organizationId = await orgId(req, res);
      if (!organizationId) return;

      const parsed = whatsappConnectBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Invalid connect payload",
          errors: parsed.error.flatten(),
        });
      }

      try {
        const connection = await connectWhatsAppForOrg({
          organizationId,
          code: parsed.data.code,
          wabaId: parsed.data.wabaId,
          phoneNumberId: parsed.data.phoneNumberId,
        });
        res.json(connection);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Failed to connect WhatsApp";
        try {
          await recordConnectError({
            organizationId,
            phoneNumberId: parsed.data.phoneNumberId,
            message,
          });
        } catch {
          /* ignore */
        }
        handleWhatsAppError(res, error, "Failed to connect WhatsApp");
      }
    },
  );

  app.post(
    "/api/whatsapp/connections/:id/disconnect",
    isAuthenticated,
    requireRole("owner"),
    async (req: any, res) => {
      try {
        const organizationId = await orgId(req, res);
        if (!organizationId) return;
        const connection = await disconnectWhatsAppConnection(
          organizationId,
          String(req.params.id),
        );
        res.json(connection);
      } catch (error) {
        handleWhatsAppError(res, error, "Failed to disconnect WhatsApp");
      }
    },
  );

  app.post(
    "/api/whatsapp/connections/:id/refresh-status",
    isAuthenticated,
    requireRole("owner", "clerk"),
    async (req: any, res) => {
      try {
        const organizationId = await orgId(req, res);
        if (!organizationId) return;
        const connection = await refreshWhatsAppConnection(
          organizationId,
          String(req.params.id),
        );
        res.json(connection);
      } catch (error) {
        handleWhatsAppError(res, error, "Failed to refresh WhatsApp status");
      }
    },
  );
}
