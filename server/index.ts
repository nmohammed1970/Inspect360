import "dotenv/config";
import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { serveStatic, log } from "./static";
import { registerHealthRoutes } from "./health";
import { securityHeaders } from "./securityHeaders";
import { CHECK_SETTINGS_FLAG, checkSettings, settingsReportLines } from "./settingsCheck";

const settings = checkSettings();
for (const line of settingsReportLines(settings)) console.log(`[settings] ${line}`);
if (process.argv.includes(CHECK_SETTINGS_FLAG)) {
  // A release asks this before it replaces the running server, so a missing setting stops the release instead.
  process.exit(settings.ok ? 0 : 1);
}
if (!settings.ok && process.env.NODE_ENV === "production") {
  console.error("[settings] The live site is running with essential settings missing. See the lines above.");
}

const app = express();

// Required behind Caddy (or any reverse proxy) so secure cookies and
// req.protocol / X-Forwarded-Proto behave correctly over HTTPS.
if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

app.use(securityHeaders);

let openRequests = 0;
app.use((_req: Request, res: Response, next: NextFunction) => {
  openRequests += 1;
  res.once("close", () => {
    openRequests -= 1;
  });
  next();
});

registerHealthRoutes(app);

// CORS middleware - Allow requests from Expo dev server and mobile apps
app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;

  const envOrigins = (process.env.CORS_ORIGINS || "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  if (process.env.BASE_URL) {
    envOrigins.push(process.env.BASE_URL.replace(/\/$/, ""));
  }

  // Allow requests from Expo dev server (localhost:8081) and other common dev origins
  const allowedOrigins = [
    "http://localhost:8081",
    "http://localhost:19006",
    "http://localhost:19000",
    "http://localhost:5005",
    "http://localhost:5000",
    "https://portal.inspect360.ai",
    ...envOrigins,
  ];

  // In development, allow any localhost origin, local network IPs, or requests without origin (mobile apps)
  const isDevelopment = process.env.NODE_ENV === "development";
  const isLocalhost = origin?.includes("localhost") || origin?.includes("127.0.0.1");
  const isLocalNetwork = isDevelopment && origin && /^http:\/\/192\.168\.\d+\.\d+/.test(origin);
  const isAllowed = isDevelopment
    ? isLocalhost || isLocalNetwork || !origin
    : !origin || allowedOrigins.includes(origin);

  if (isAllowed) {
    res.setHeader("Access-Control-Allow-Origin", origin || "*");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With, Cache-Control, Pragma, Expires");
    res.setHeader("Access-Control-Expose-Headers", "Set-Cookie, ETag");
  }

  // Handle preflight requests
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }

  next();
});

/** Paths that must keep the raw request body for signature verification. */
function isRawBodyWebhookPath(req: { originalUrl?: string; url?: string; path?: string }): boolean {
  const pathOnly = String(req.originalUrl || req.url || req.path || "").split("?")[0];
  return (
    pathOnly === "/api/billing/webhook" ||
    pathOnly === "/api/webhooks/stripe" || // legacy Stripe dashboard URL
    pathOnly === "/api/webhooks/reapit" ||
    pathOnly === "/api/webhooks/whatsapp"
  );
}

// Use JSON parser for all routes except signed webhooks (need raw body) and multipart.
// Increase limit for transcribe-base64 (base64 audio can be ~35MB for 25MB audio).
app.use((req, res, next) => {
  const contentType = String(req.headers["content-type"] || "");
  if (contentType.includes("multipart/form-data")) {
    return next();
  }
  if (isRawBodyWebhookPath(req)) {
    // Route-level express.raw() will parse the body for signature verify.
    return next();
  }
  if (req.path === "/api/audio/transcribe-base64" || req.path === "/api/objects/upload-audio-base64") {
    return express.json({ limit: "35mb" })(req, res, next);
  }
  return express.json()(req, res, next);
});
app.use((req, res, next) => {
  const contentType = String(req.headers["content-type"] || "");
  if (contentType.includes("multipart/form-data") || isRawBodyWebhookPath(req)) {
    return next();
  }
  return express.urlencoded({ extended: false })(req, res, next);
});

const SENSITIVE_LOG_KEYS = new Set([
  "apikey",
  "api_key",
  "password",
  "hashedpassword",
  "token",
  "accesstoken",
  "refreshtoken",
  "secret",
  "authorization",
  "clientsecret",
  "stripesecretkey",
]);

function redactForLog(value: unknown, depth = 0): unknown {
  if (value == null || depth > 4) return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactForLog(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_LOG_KEYS.has(key.toLowerCase())) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = redactForLog(nested, depth + 1);
      }
    }
    return out;
  }
  return value;
}

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(redactForLog(capturedJsonResponse))}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  try {
    const startTime = Date.now();
    console.log("🚀 Starting server...");

    const routesStartTime = Date.now();
    const server = await registerRoutes(app);
    const { registerAdminPasswordResetRoutes } = await import("./adminPasswordResetRoutes");
    registerAdminPasswordResetRoutes(app);
    const routesTime = Date.now() - routesStartTime;
    console.log(`✅ Routes registered successfully (took ${routesTime}ms)`);

    app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
      const status = err.status || err.statusCode || 500;
      const message = err.message || "Internal Server Error";

      res.status(status).json({ message });
      throw err;
    });

    // importantly only setup vite in development and after
    // setting up all the other routes so the catch-all route
    // doesn't interfere with the other routes
    const viteStartTime = Date.now();
    if (app.get("env") === "development") {
      // Dynamic import keeps vite out of the production Docker image
      const { setupVite } = await import("./vite");
      await setupVite(app, server);
      console.log(`✅ Vite setup completed (took ${Date.now() - viteStartTime}ms)`);
    } else {
      serveStatic(app);
      console.log(`✅ Static files served (took ${Date.now() - viteStartTime}ms)`);
    }

    // ALWAYS serve the app on the port specified in the environment variable PORT
    // Other ports are firewalled. Default to 5000 if not specified.
    // this serves both the API and the client.
    // It is the only port that is not firewalled.
    const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 5005;
    // Use 0.0.0.0 to allow access from other devices on the same network (e.g., mobile phones)
    const host = process.env.HOST || "0.0.0.0";

    // Monthly credit expiry / plan renewal scheduler.
    // Admin-managed billing: OFF by default. Opt in with ENABLE_MONTHLY_RESET_SCHEDULER=true
    // only if you still want subscription-style monthly quota reset + expiry.
    if (process.env.ENABLE_MONTHLY_RESET_SCHEDULER === "true") {
      try {
        // Use setInterval to check for subscriptions that need reset daily
        // This is more reliable than cron in serverless environments
        const checkInterval = 24 * 60 * 60 * 1000; // 24 hours
        const { monthlyResetService } = await import("./monthlyResetService");
        
        // Run immediately on startup to catch any missed resets
        setImmediate(async () => {
          try {
            console.log("[Scheduler] Running initial monthly reset check...");
            const result = await monthlyResetService.processMonthlyResets();
            console.log(`[Scheduler] Initial check complete: ${result.processed} processed, ${result.errors} errors`);
          } catch (error) {
            console.error("[Scheduler] Error in initial monthly reset check:", error);
          }
        });

        // Schedule daily checks
        setInterval(async () => {
          try {
            console.log("[Scheduler] Running scheduled monthly reset check...");
            const result = await monthlyResetService.processMonthlyResets();
            console.log(`[Scheduler] Scheduled check complete: ${result.processed} processed, ${result.errors} errors`);
          } catch (error) {
            console.error("[Scheduler] Error in scheduled monthly reset check:", error);
          }
        }, checkInterval);

        console.log("✅ Monthly reset scheduler initialized (runs daily)");
      } catch (error) {
        console.error("❌ Failed to initialize monthly reset scheduler:", error);
        // Don't fail server startup if scheduler fails
      }
    } else {
      console.log(
        "ℹ️ Monthly reset / credit expiry scheduler is OFF (admin-managed credits). Set ENABLE_MONTHLY_RESET_SCHEDULER=true only for legacy subscription renewals."
      );
    }

    try {
      const noticeInterval = 60 * 60 * 1000;
      const { processExpiryNotifications } = await import("./entitlementNotificationService");
      setImmediate(async () => {
        try {
          console.log("[EntitlementNotice] Running initial scan...");
          await processExpiryNotifications();
        } catch (error) {
          console.error("[EntitlementNotice] Initial scan failed:", error);
        }
      });
      setInterval(async () => {
        try {
          console.log("[EntitlementNotice] Running scheduled scan...");
          await processExpiryNotifications();
        } catch (error) {
          console.error("[EntitlementNotice] Scheduled scan failed:", error);
        }
      }, noticeInterval);
      console.log("✅ Expiry notification scheduler initialized (runs hourly)");
    } catch (error) {
      console.error("❌ Failed to initialize expiry notification scheduler:", error);
    }

    try {
      const rentInterval = 60 * 60 * 1000;
      const { processRentFinanceJobs } = await import("./propertyFinanceService");
      const { processRentLedgerJobs } = await import("./rent/jobs");
      setImmediate(async () => {
        try {
          console.log("[RentFinance] Running initial scan...");
          await processRentFinanceJobs();
          const ledger = await processRentLedgerJobs();
          console.log("[RentLedger] Initial:", ledger);
        } catch (error) {
          console.error("[RentFinance] Initial scan failed:", error);
        }
      });
      setInterval(async () => {
        try {
          console.log("[RentFinance] Running scheduled scan...");
          await processRentFinanceJobs();
          const ledger = await processRentLedgerJobs();
          console.log("[RentLedger] Scheduled:", ledger);
        } catch (error) {
          console.error("[RentFinance] Scheduled scan failed:", error);
        }
      }, rentInterval);
      console.log("✅ Rent finance scheduler initialized (legacy periods + ledger, hourly)");
    } catch (error) {
      console.error("❌ Failed to initialize rent finance scheduler:", error);
    }

    try {
      const billingReadonlyInterval = 60 * 60 * 1000;
      const { applyPaymentFailureReadOnly } = await import("./billing/stripeWebhookService");
      setImmediate(async () => {
        try {
          const n = await applyPaymentFailureReadOnly();
          if (n > 0) console.log(`[BillingV2] Applied read-only to ${n} org(s)`);
        } catch (error) {
          console.error("[BillingV2] Initial read-only scan failed:", error);
        }
      });
      setInterval(async () => {
        try {
          const n = await applyPaymentFailureReadOnly();
          if (n > 0) console.log(`[BillingV2] Applied read-only to ${n} org(s)`);
        } catch (error) {
          console.error("[BillingV2] Scheduled read-only scan failed:", error);
        }
      }, billingReadonlyInterval);
      console.log("✅ Billing V2 payment-failure read-only scheduler initialized (hourly)");
    } catch (error) {
      console.error("❌ Failed to initialize billing V2 read-only scheduler:", error);
    }

    try {
      const managedInterval = 60 * 60 * 1000;
      const runManagedJobs = async () => {
        const managed = await import("./billing/managedUnitService");
        await managed.runManagedUnitJobs();
      };
      setImmediate(() => {
        runManagedJobs().catch((error) =>
          console.error("[BillingV2] Initial managed-unit jobs failed:", error),
        );
      });
      setInterval(() => {
        runManagedJobs().catch((error) =>
          console.error("[BillingV2] Scheduled managed-unit jobs failed:", error),
        );
      }, managedInterval);
      console.log("✅ Managed-unit billing scheduler initialized (hourly)");
    } catch (error) {
      console.error("❌ Failed to initialize managed-unit billing scheduler:", error);
    }

    try {
      const { startReapitWorker } = await import("./reapit/worker");
      startReapitWorker();
    } catch (error) {
      console.error("❌ Failed to initialize Reapit worker:", error);
    }

    // HMO Compliance: daily renewals, weekly source watcher, impact queue drain
    try {
      const hmoDayMs = 24 * 60 * 60 * 1000;
      const hmoWeekMs = 7 * hmoDayMs;
      const hmoImpactMs = 15 * 60 * 1000;
      const { processAllRenewalAlerts } = await import("./hmo/renewalAlerts");
      const { runScheduledSourceWatcher } = await import("./hmo/sourceWatcher");
      const { processQueuedRuleImpactRuns } = await import("./hmo/impactWorker");
      const { processHmoInspectionRemindersForOrg } = await import("./hmo/inspectionReminders");
      const { db } = await import("./db");
      const { hmoPropertyProfiles } = await import("@shared/schema");

      async function runHmoInspectionRemindersAllOrgs() {
        const orgs = await db
          .selectDistinct({ organizationId: hmoPropertyProfiles.organizationId })
          .from(hmoPropertyProfiles);
        for (const row of orgs) {
          await processHmoInspectionRemindersForOrg(row.organizationId);
        }
      }

      setImmediate(async () => {
        try {
          await processAllRenewalAlerts();
        } catch (error) {
          console.error("[HMO] Initial renewal alert scan failed:", error);
        }
        try {
          await processQueuedRuleImpactRuns(10);
        } catch (error) {
          console.error("[HMO] Initial impact worker failed:", error);
        }
        try {
          await runHmoInspectionRemindersAllOrgs();
        } catch (error) {
          console.error("[HMO] Initial inspection reminders failed:", error);
        }
      });

      setInterval(async () => {
        try {
          await processAllRenewalAlerts();
        } catch (error) {
          console.error("[HMO] Scheduled renewal alerts failed:", error);
        }
        try {
          await runHmoInspectionRemindersAllOrgs();
        } catch (error) {
          console.error("[HMO] Scheduled inspection reminders failed:", error);
        }
      }, hmoDayMs);

      setInterval(async () => {
        try {
          await runScheduledSourceWatcher(null);
        } catch (error) {
          console.error("[HMO] Weekly source watcher failed:", error);
        }
      }, hmoWeekMs);

      setInterval(async () => {
        try {
          await processQueuedRuleImpactRuns(20);
        } catch (error) {
          console.error("[HMO] Impact worker failed:", error);
        }
      }, hmoImpactMs);

      console.log("✅ HMO schedulers initialized (renewals daily, sources weekly, impact every 15m)");
    } catch (error) {
      console.error("❌ Failed to initialize HMO schedulers:", error);
    }

    // External Inventory: hourly checks for organisations that have it turned on.
    try {
      const { startInventoryWorker } = await import("./stock/worker");
      startInventoryWorker();
    } catch (error) {
      console.error("Failed to start the External Inventory check:", error);
    }

    try {
      const documentExpiryMs = 24 * 60 * 60 * 1000;
      const { processExpiredTeamDocumentEmails } = await import("./teamDocumentExpiry");
      const runDocumentExpiryEmails = () =>
        processExpiredTeamDocumentEmails().catch((error) => {
          console.error("[team-documents] Expiry email scan failed:", error);
        });
      setImmediate(runDocumentExpiryEmails);
      setInterval(runDocumentExpiryEmails, documentExpiryMs);
      console.log("✅ Team document expiry emails scheduled (daily)");
    } catch (error) {
      console.error("❌ Failed to schedule team document expiry emails:", error);
    }

    try {
      const { startCertificateReminders } = await import("./complianceReminders");
      startCertificateReminders();
    } catch (error) {
      console.error("Failed to start certificate reminders:", error);
    }

    try {
      const { startJobOfferChecks } = await import("./maintenance/assignmentOfferService");
      startJobOfferChecks();
    } catch (error) {
      console.error("Failed to start the job offer check:", error);
    }

    try {
      const { startIvyWorkers } = await import("./ivy/jobWorker");
      startIvyWorkers();
      console.log("✅ IVY workers started");
    } catch (error) {
      console.error("❌ Failed to start IVY workers:", error);
    }

    const { finishBackgroundWork, startInterruptedWorkRecovery } = await import("./interruptedWork");
    startInterruptedWorkRecovery();

    // A release stops the server with SIGTERM. The site stays up while running jobs finish.
    // Keep the total below stop_grace_period in the docker-compose files.
    const jobsMayTakeMs = process.env.NODE_ENV === "production" ? 25_000 : 2_000;
    const requestsMayTakeMs = process.env.NODE_ENV === "production" ? 5_000 : 500;
    let stoppingNow = false;
    const shutDown = async (signal: string) => {
      if (stoppingNow) process.exit(1);
      stoppingNow = true;
      console.log(`[Shutdown] ${signal} received, finishing running work...`);
      try {
        const left = await finishBackgroundWork(jobsMayTakeMs);
        if (left) console.log(`[Shutdown] ${left} job(s) handed over unfinished`);
        server.close();
        const deadline = Date.now() + requestsMayTakeMs;
        while (openRequests > 0 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
      } catch (error) {
        console.error("[Shutdown] Failed:", error);
      }
      process.exit(0);
    };
    process.on("SIGTERM", () => void shutDown("SIGTERM"));
    process.on("SIGINT", () => void shutDown("SIGINT"));

    // Use traditional listen format for better Windows compatibility
    // Windows doesn't support reusePort option
    const totalStartupTime = Date.now() - startTime;
    if (process.platform === "win32") {
      server.listen(port, host, () => {
        log(`serving on http://${host}:${port}`);
        console.log(`✅ Server started successfully on http://${host}:${port} (total startup: ${totalStartupTime}ms)`);
      });
    } else {
      // Unix systems can use the options object with reusePort
      server.listen({
        port,
        host,
        reusePort: true,
      }, () => {
        log(`serving on http://${host}:${port}`);
        console.log(`✅ Server started successfully on http://${host}:${port} (total startup: ${totalStartupTime}ms)`);
      });
    }
  } catch (error) {
    console.error("❌ Fatal error during server startup:", error);
    process.exit(1);
  }
})();
