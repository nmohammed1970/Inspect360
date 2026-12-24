import type { Express } from "express";
import { isAuthenticated, isAdminAuthenticated, requireRole } from "../auth";
import { blockIfBillingReadOnly } from "./readOnlyGuard";
import * as managed from "./managedUnitService";
import * as catalog from "./catalogService";

function orgId(req: any): string {
  return req.user.organizationId as string;
}

function canManageMoney(req: any): boolean {
  return req.user?.role === "owner";
}

export function registerManagedUnitRoutes(app: Express) {
  app.get("/api/billing/managed-unit/rates", async (_req, res) => {
    try {
      const rates = await managed.loadManagedUnitRates();
      res.json({
        rates,
        enabled: true,
      });
    } catch (error) {
      res.status(500).json({ message: "Failed to load managed-unit rates" });
    }
  });

  app.post("/api/billing/managed-unit/quote", async (req, res) => {
    try {
      const cycle = req.body?.cycle === "yearly" ? "yearly" : "monthly";
      res.json(await managed.quoteManagedUnitSubscription({ units: req.body?.units, cycle }));
    } catch (error: any) {
      res.status(error.status || 400).json({ message: error.message || "Invalid quote" });
    }
  });

  app.post("/api/billing/managed-unit/topup-quote", isAuthenticated, async (req: any, res) => {
    try {
      res.json(await managed.quoteExtraInspections(req.body?.quantity));
    } catch (error: any) {
      res.status(error.status || 400).json({ message: error.message || "Invalid quote" });
    }
  });

  app.get("/api/billing/managed-unit/overview", isAuthenticated, async (req: any, res) => {
    try {
      res.json(await managed.getManagedUnitOverview(orgId(req)));
    } catch (error: any) {
      res.status(error.status || 500).json({ message: error.message || "Failed to load overview" });
    }
  });

  app.get("/api/billing/managed-unit/units", isAuthenticated, async (req: any, res) => {
    try {
      res.json(await managed.syncManagedUnits(orgId(req), req.user.id));
    } catch (error: any) {
      res.status(error.status || 500).json({ message: error.message || "Failed to load units" });
    }
  });

  app.post(
    "/api/billing/managed-unit/checkout",
    isAuthenticated,
    requireRole("owner"),
    blockIfBillingReadOnly,
    async (req: any, res) => {
      try {
        const result = await managed.createManagedUnitCheckout({
          organizationId: orgId(req),
          email: req.user.email,
          units: req.body?.units,
          cycle: req.body?.cycle === "yearly" ? "yearly" : "monthly",
          successUrl: String(req.body?.successUrl || ""),
          cancelUrl: String(req.body?.cancelUrl || ""),
        });
        res.json(result);
      } catch (error: any) {
        res.status(error.status || 500).json({ message: error.message || "Checkout failed" });
      }
    },
  );

  app.post(
    "/api/billing/managed-unit/cycle/schedule",
    isAuthenticated,
    requireRole("owner"),
    blockIfBillingReadOnly,
    async (req: any, res) => {
      try {
        const { scheduleManagedUnitCycleChange } = await import("./managedUnitCycleChange");
        res.json(
          await scheduleManagedUnitCycleChange({
            organizationId: orgId(req),
            cycle: req.body?.cycle,
            actorId: req.user.id,
          }),
        );
      } catch (error: any) {
        res.status(error.status || 400).json({ message: error.message || "Could not schedule billing-cycle change" });
      }
    },
  );

  app.post(
    "/api/billing/managed-unit/cycle/cancel",
    isAuthenticated,
    requireRole("owner"),
    blockIfBillingReadOnly,
    async (req: any, res) => {
      try {
        const { cancelManagedUnitCycleChange } = await import("./managedUnitCycleChange");
        res.json(
          await cancelManagedUnitCycleChange({
            organizationId: orgId(req),
            actorId: req.user.id,
          }),
        );
      } catch (error: any) {
        res.status(error.status || 400).json({ message: error.message || "Could not cancel billing-cycle change" });
      }
    },
  );

  app.post(
    "/api/billing/managed-unit/capacity/preview",
    isAuthenticated,
    requireRole("owner"),
    async (req: any, res) => {
      try {
        res.json(
          await managed.previewCapacityChange({
            organizationId: orgId(req),
            nextCapacity: req.body?.nextCapacity,
            cycle: req.body?.cycle === "yearly" ? "yearly" : req.body?.cycle === "monthly" ? "monthly" : undefined,
            persist: req.body?.persist !== false,
          }),
        );
      } catch (error: any) {
        res.status(error.status || 400).json({ message: error.message || "Preview failed" });
      }
    },
  );

  app.post(
    "/api/billing/managed-unit/capacity/confirm",
    isAuthenticated,
    requireRole("owner"),
    blockIfBillingReadOnly,
    async (req: any, res) => {
      try {
        res.json(
          await managed.confirmCapacityChange({
            organizationId: orgId(req),
            quoteId: String(req.body?.quoteId || ""),
            actorId: req.user.id,
          }),
        );
      } catch (error: any) {
        res.status(error.status || 400).json({ message: error.message || "Confirm failed" });
      }
    },
  );

  app.post(
    "/api/billing/managed-unit/topup-checkout",
    isAuthenticated,
    requireRole("owner"),
    blockIfBillingReadOnly,
    async (req: any, res) => {
      try {
        res.json(
          await managed.createExtraInspectionCheckout({
            organizationId: orgId(req),
            quantity: req.body?.quantity,
            successUrl: String(req.body?.successUrl || ""),
            cancelUrl: String(req.body?.cancelUrl || ""),
            consent: Boolean(req.body?.consent),
          }),
        );
      } catch (error: any) {
        res.status(error.status || 400).json({ message: error.message || "Top-up failed" });
      }
    },
  );

  app.post(
    "/api/billing/managed-unit/offboard",
    isAuthenticated,
    requireRole("owner"),
    async (req: any, res) => {
      try {
        const kind = req.body?.kind === "block" ? "block" : "property";
        res.json(
          await managed.offboardManagedRecord({
            organizationId: orgId(req),
            kind,
            id: String(req.body?.id || ""),
            actorId: req.user.id,
          }),
        );
      } catch (error: any) {
        res.status(error.status || 400).json({ message: error.message || "Offboard failed" });
      }
    },
  );

  app.post(
    "/api/billing/managed-unit/reactivate",
    isAuthenticated,
    requireRole("owner"),
    async (req: any, res) => {
      try {
        res.json(await managed.reactivateManagedSubscription(orgId(req), req.user.id));
      } catch (error: any) {
        res.status(error.status || 400).json({ message: error.message || "Reactivate failed" });
      }
    },
  );

  app.get("/api/admin/billing/managed-unit/rates", isAdminAuthenticated, async (_req, res) => {
    try {
      res.json({
        rates: await managed.loadManagedUnitRates(),
        enabled: true,
        pilotOrgIds: await catalog.getConfigValue("managed_unit_pilot_org_ids", ""),
      });
    } catch (error) {
      res.status(500).json({ message: "Failed to load rates" });
    }
  });

  app.put("/api/admin/billing/managed-unit/rates", isAdminAuthenticated, async (req: any, res) => {
    try {
      const body = req.body || {};
      const rates = await managed.publishManagedUnitRates({
        monthlyUnitMinor: Number(body.monthlyUnitMinor),
        monthlyMinimumMinor: Number(body.monthlyMinimumMinor),
        annualUnitMinor: Number(body.annualUnitMinor),
        annualMinimumMinor: Number(body.annualMinimumMinor),
        extraInspectionMinor: Number(body.extraInspectionMinor),
        annualEnabled: body.annualEnabled !== false,
        inspectionsPerUnitPerYear: body.inspectionsPerUnitPerYear
          ? Number(body.inspectionsPerUnitPerYear)
          : undefined,
        enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
        pilotOrgIds: typeof body.pilotOrgIds === "string" ? body.pilotOrgIds : undefined,
      });
      res.json({ rates });
    } catch (error: any) {
      res.status(error.status || 400).json({ message: error.message || "Failed to publish rates" });
    }
  });

  app.get("/api/admin/billing/managed-unit/migration-dry-run", isAdminAuthenticated, async (_req, res) => {
    try {
      res.json({ rows: await managed.buildMigrationDryRun() });
    } catch (error) {
      res.status(500).json({ message: "Dry-run failed" });
    }
  });

  app.post("/api/admin/billing/managed-unit/migration-accept", isAdminAuthenticated, async (req: any, res) => {
    try {
      res.json(
        await managed.acceptMigration({
          organizationId: String(req.body?.organizationId || ""),
          actorId: req.session?.adminUser?.id || "admin",
          scheduledRenewalAt: String(req.body?.scheduledRenewalAt || ""),
        }),
      );
    } catch (error: any) {
      res.status(error.status || 400).json({ message: error.message || "Accept failed" });
    }
  });

  app.post("/api/admin/billing/managed-unit/reconcile", isAdminAuthenticated, async (_req, res) => {
    try {
      res.json(await managed.runBillingReconciliation());
    } catch (error) {
      res.status(500).json({ message: "Reconciliation failed" });
    }
  });

  app.get("/api/admin/billing/managed-unit/ivy-costs", isAdminAuthenticated, async (req, res) => {
    try {
      const { db } = await import("../db");
      const { ivyCostLedger } = await import("@shared/billingCatalogSchema");
      const { desc } = await import("drizzle-orm");
      const rows = await db.select().from(ivyCostLedger).orderBy(desc(ivyCostLedger.createdAt)).limit(200);
      res.json({ rows });
    } catch (error) {
      res.status(500).json({ message: "Failed to load IVY costs" });
    }
  });
}

export { canManageMoney };
