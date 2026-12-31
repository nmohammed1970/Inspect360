import express, { type Express, type Request, type Response } from "express";
import { getWhatsAppPlatformConfig } from "./config";
import {
  verifyMetaSignature256,
  verifySubscribeChallenge,
} from "./webhookSignature";
import { processWhatsAppWebhookPayload } from "./webhookService";

function getVerifyToken(): string {
  return (process.env.META_WEBHOOK_VERIFY_TOKEN || "").trim();
}

export function registerWhatsAppWebhookRoutes(app: Express) {
  app.get("/api/webhooks/whatsapp", (req: Request, res: Response) => {
    const result = verifySubscribeChallenge({
      mode: typeof req.query["hub.mode"] === "string" ? req.query["hub.mode"] : undefined,
      verifyToken:
        typeof req.query["hub.verify_token"] === "string"
          ? req.query["hub.verify_token"]
          : undefined,
      challenge:
        typeof req.query["hub.challenge"] === "string"
          ? req.query["hub.challenge"]
          : undefined,
      expectedToken: getVerifyToken(),
    });

    if (!result.ok) {
      return res.sendStatus(403);
    }
    res.status(200).type("text/plain").send(result.challenge);
  });

  app.post(
    "/api/webhooks/whatsapp",
    express.raw({ type: "application/json" }),
    async (req: Request, res: Response) => {
      const { appSecret } = getWhatsAppPlatformConfig();
      const raw = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(
            typeof req.body === "string"
              ? req.body
              : JSON.stringify(req.body ?? {}),
          );

      const signatureOk = verifyMetaSignature256(
        raw,
        req.headers["x-hub-signature-256"],
        appSecret,
      );
      if (!signatureOk) {
        return res.sendStatus(403);
      }

      let payload: unknown = {};
      try {
        payload = JSON.parse(raw.toString("utf8"));
      } catch {
        // Verified but unreadable JSON — still 200 so Meta does not storm retries.
        console.warn("[WhatsApp webhook] Invalid JSON after signature verify");
        return res.sendStatus(200);
      }

      try {
        await processWhatsAppWebhookPayload(payload);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error("[WhatsApp webhook] Processing error:", message);
      }

      return res.sendStatus(200);
    },
  );
}
