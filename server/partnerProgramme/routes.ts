import type { Express } from "express";
import { eq } from "drizzle-orm";
import { isAuthenticated, isAdminAuthenticated } from "../auth";
import { db } from "../db";
import {
  channelDeals,
  commissionLedger,
  partnerAdminGrants,
  partnerAuditEvents,
  partners,
  referralAttributions,
} from "@shared/partnerProgrammeSchema";
import {
  ensureDefaultPolicySeed,
  getActivePolicyVersion,
  isPartnerProgrammeEnabled,
  setPartnerProgrammeEnabled,
} from "./config";
import {
  acceptInvite,
  createPartner,
  getPartnerByOrg,
  getPartnerOverview,
  listPartners,
  setPartnerStatus,
  updateBankDetails,
} from "./partnerService";
import {
  acceptPartnerApplication,
  applyToPartnerProgramme,
  getLatestApplicationForOrg,
  listPartnerApplications,
  rejectPartnerApplication,
} from "./applicationService";
import { lockAttributionAtRegistration, recordReferralClick } from "./attributionService";
import {
  approveBatch,
  approveLedgerEntry,
  confirmItemPaid,
  createDraftPayoutBatch,
  listBatchItems,
  listBatches,
  listPaidCommissionPayouts,
  listPendingCommissionPayouts,
  markBatchExported,
  markLedgerEntryPaid,
  submitBatchForReview,
} from "./payoutService";
import { writePartnerAudit } from "./audit";
import { createHash } from "crypto";

function adminId(req: any): string | undefined {
  return req.session?.adminUser?.id || req.user?.id;
}

async function requirePartnerEnabled(_req: any, res: any, next: any) {
  try {
    await ensureDefaultPolicySeed();
    if (!(await isPartnerProgrammeEnabled())) {
      return res.status(403).json({
        message: "Partner Programme is disabled",
        code: "PARTNER_PROGRAMME_DISABLED",
      });
    }
    return next();
  } catch (e) {
    console.error("[partner] enabled check", e);
    return res.status(500).json({ message: "Partner programme unavailable" });
  }
}

function requireAdminGrant(grantKeys: string[]) {
  return async (req: any, res: any, next: any) => {
    const id = adminId(req);
    if (!id) return res.status(401).json({ message: "Unauthorized" });
    // If no grants configured yet, allow any Eco Admin (bootstrap).
    const anyGrants = await db.select().from(partnerAdminGrants).limit(1);
    if (!anyGrants.length) return next();
    const grants = await db
      .select()
      .from(partnerAdminGrants)
      .where(eq(partnerAdminGrants.adminUserId, id));
    const keys = new Set(grants.map((g) => g.grantKey));
    if (grantKeys.some((k) => keys.has(k)) || keys.has("partner_ops")) return next();
    return res.status(403).json({ message: "Missing partner admin grant", code: "PARTNER_ADMIN_GRANT" });
  };
}

async function loadPartnerForUser(req: any) {
  const orgId = req.user?.organizationId;
  if (!orgId) return null;
  return getPartnerByOrg(orgId);
}

export function registerPartnerProgrammeRoutes(app: Express) {
  // ---- Public referral click ----
  app.post("/api/partner-programme/referral-click", async (req, res) => {
    try {
      if (!(await isPartnerProgrammeEnabled())) {
        return res.status(403).json({ message: "Disabled" });
      }
      const code = String(req.body?.code || "").trim();
      if (!code) return res.status(400).json({ message: "code required" });
      const result = await recordReferralClick(code, req.body?.campaign || undefined);
      res.cookie("i360_ref", result.token, {
        httpOnly: true,
        sameSite: "lax",
        maxAge: Math.max(0, result.expiresAt.getTime() - Date.now()),
      });
      res.json(result);
    } catch (e: any) {
      res.status(e.status || 500).json({ message: e.message || "Failed" });
    }
  });

  // ---- Feature flag (admin) ----
  app.get("/api/admin/partner-programme/status", isAdminAuthenticated, async (_req, res) => {
    try {
      await ensureDefaultPolicySeed();
      const enabled = await isPartnerProgrammeEnabled();
      const policy = await getActivePolicyVersion();
      res.json({ enabled, policy });
    } catch (e) {
      res.status(500).json({ message: "Failed" });
    }
  });

  app.put("/api/admin/partner-programme/status", isAdminAuthenticated, async (req: any, res) => {
    try {
      const enabled = Boolean(req.body?.enabled);
      await setPartnerProgrammeEnabled(enabled);
      await writePartnerAudit({
        actorType: "admin",
        actorId: adminId(req),
        action: enabled ? "programme.enabled" : "programme.disabled",
      });
      res.json({ enabled });
    } catch (e) {
      res.status(500).json({ message: "Failed" });
    }
  });

  // ---- Admin partners ----
  /** Backfill commission for a referred org from its paid Stripe invoices (idempotent). */
  app.post(
    "/api/admin/partner-programme/reprocess-commissions",
    isAdminAuthenticated,
    requirePartnerEnabled,
    requireAdminGrant(["partner_ops"]),
    async (req: any, res) => {
      try {
        const customerOrganizationId = String(req.body?.customerOrganizationId || "").trim();
        if (!customerOrganizationId) {
          return res.status(400).json({ message: "customerOrganizationId required" });
        }
        const { billingSubscriptions } = await import("@shared/billingCatalogSchema");
        const [sub] = await db
          .select()
          .from(billingSubscriptions)
          .where(eq(billingSubscriptions.organizationId, customerOrganizationId))
          .limit(1);
        if (!sub?.stripeSubscriptionId) {
          return res.status(404).json({
            message: "No Stripe subscription found for that organisation",
          });
        }
        const { getUncachableStripeClient } = await import("../stripeClient");
        const stripe = await getUncachableStripeClient();
        const paidInvoices = await stripe.invoices.list({
          subscription: sub.stripeSubscriptionId,
          status: "paid",
          limit: 20,
        });
        const { tryAccruePartnerCommissionForPaidInvoice } = await import("./billingHooks");
        const results: Array<{ invoiceId: string; posted: number; skipped?: string }> = [];
        for (const inv of paidInvoices.data || []) {
          if (Number(inv.amount_paid || 0) <= 0) continue;
          const r = await tryAccruePartnerCommissionForPaidInvoice({
            invoice: inv,
            organizationId: customerOrganizationId,
            planCode: sub.planCode,
            cycle: sub.cycle === "monthly" ? "monthly" : "yearly",
          });
          results.push({
            invoiceId: String(inv.id),
            posted: r.posted,
            skipped: r.skipped,
          });
        }
        await writePartnerAudit({
          actorType: "admin",
          actorId: adminId(req),
          action: "commission.reprocess",
          entityType: "organization",
          entityId: customerOrganizationId,
          after: { results },
        });
        res.json({
          customerOrganizationId,
          planCode: sub.planCode,
          results,
        });
      } catch (e: any) {
        console.error("[partner] reprocess commissions failed:", e);
        res.status(e.status || 500).json({ message: e.message || "Failed" });
      }
    },
  );

  app.get(
    "/api/admin/partner-programme/partners",
    isAdminAuthenticated,
    requirePartnerEnabled,
    async (_req, res) => {
      try {
        res.json(await listPartners());
      } catch (e) {
        res.status(500).json({ message: "Failed" });
      }
    },
  );

  app.get(
    "/api/admin/partner-programme/partners/:id",
    isAdminAuthenticated,
    requirePartnerEnabled,
    async (req, res) => {
      try {
        const id = String(req.params.id || "").trim();
        if (!id) return res.status(400).json({ message: "Partner id required" });
        const detail = await getPartnerOverview(id);
        if (!detail) return res.status(404).json({ message: "Partner not found" });
        res.json(detail);
      } catch (e: any) {
        console.error("[partner] admin partner detail failed:", e);
        res.status(500).json({ message: e?.message || "Failed" });
      }
    },
  );

  app.post(
    "/api/admin/partner-programme/partners",
    isAdminAuthenticated,
    requirePartnerEnabled,
    requireAdminGrant(["partner_ops"]),
    async (req: any, res) => {
      try {
        const partner = await createPartner({
          organizationId: String(req.body.organizationId),
          legalName: String(req.body.legalName || "").trim(),
          email: String(req.body.email || "").trim(),
          partnerType: req.body.partnerType,
          countryCode: req.body.countryCode,
          website: req.body.website,
          sponsorPartnerId: req.body.sponsorPartnerId || null,
          adminId: adminId(req),
        });
        // Admin add is immediate approval — no invite / terms accept step.
        res.status(201).json({ partner });
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Failed" });
      }
    },
  );

  app.post(
    "/api/admin/partner-programme/partners/:id/status",
    isAdminAuthenticated,
    requirePartnerEnabled,
    requireAdminGrant(["partner_ops", "finance_approver"]),
    async (req: any, res) => {
      try {
        const status = String(req.body.status || "");
        const allowed = ["invited", "pending", "active", "suspended", "terminated"];
        if (!allowed.includes(status)) return res.status(400).json({ message: "Invalid status" });
        res.json(await setPartnerStatus(req.params.id, status, adminId(req), req.body.reason));
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Failed" });
      }
    },
  );

  app.post(
    "/api/admin/partner-programme/partners/:id/verify-payout",
    isAdminAuthenticated,
    requirePartnerEnabled,
    requireAdminGrant(["finance_approver", "finance_preparer"]),
    async (req: any, res) => {
      try {
        const [p] = await db
          .update(partners)
          .set({
            payoutVerified: true,
            payoutHold: false,
            updatedAt: new Date(),
          })
          .where(eq(partners.id, req.params.id))
          .returning();
        res.json(p);
      } catch (e) {
        res.status(500).json({ message: "Failed" });
      }
    },
  );

  // Channel deals
  app.post(
    "/api/admin/partner-programme/channel-deals",
    isAdminAuthenticated,
    requirePartnerEnabled,
    requireAdminGrant(["partner_ops", "finance_approver"]),
    async (req: any, res) => {
      try {
        const [deal] = await db
          .insert(channelDeals)
          .values({
            customerOrganizationId: String(req.body.customerOrganizationId),
            channelPartnerId: String(req.body.channelPartnerId),
            agreedRateBps: Number(req.body.agreedRateBps),
            payoutSchedule: String(req.body.payoutSchedule || "monthly_arrears"),
            agreementReference: req.body.agreementReference || null,
            approvalStatus: req.body.approve ? "approved" : "draft",
            effectiveFrom: new Date(req.body.effectiveFrom || Date.now()),
            effectiveTo: req.body.effectiveTo ? new Date(req.body.effectiveTo) : null,
            approvedByAdminId: req.body.approve ? adminId(req) || null : null,
            approvedAt: req.body.approve ? new Date() : null,
          })
          .returning();

        if (deal.approvalStatus === "approved") {
          await db
            .update(referralAttributions)
            .set({
              eligibilityStatus: "suppressed_channel",
              suppressedReason: "channel_deal_precedence",
            })
            .where(eq(referralAttributions.customerOrganizationId, deal.customerOrganizationId));
        }
        res.status(201).json(deal);
      } catch (e: any) {
        res.status(500).json({ message: e.message || "Failed" });
      }
    },
  );

  app.get(
    "/api/admin/partner-programme/channel-deals",
    isAdminAuthenticated,
    requirePartnerEnabled,
    async (_req, res) => {
      try {
        res.json(await db.select().from(channelDeals));
      } catch (e) {
        res.status(500).json({ message: "Failed" });
      }
    },
  );

  // Ledger + overview
  app.get(
    "/api/admin/partner-programme/ledger",
    isAdminAuthenticated,
    requirePartnerEnabled,
    async (req, res) => {
      try {
        const partnerId = typeof req.query.partnerId === "string" ? req.query.partnerId : null;
        if (partnerId) {
          return res.json(
            await db.select().from(commissionLedger).where(eq(commissionLedger.partnerId, partnerId)),
          );
        }
        res.json(await db.select().from(commissionLedger).limit(500));
      } catch (e) {
        res.status(500).json({ message: "Failed" });
      }
    },
  );

  app.get(
    "/api/admin/partner-programme/pending-payouts",
    isAdminAuthenticated,
    requirePartnerEnabled,
    async (_req, res) => {
      try {
        res.json(await listPendingCommissionPayouts());
      } catch (e) {
        console.error("[partner] pending payouts failed:", e);
        res.status(500).json({ message: "Failed" });
      }
    },
  );

  app.get(
    "/api/admin/partner-programme/paid-payouts",
    isAdminAuthenticated,
    requirePartnerEnabled,
    async (_req, res) => {
      try {
        res.json(await listPaidCommissionPayouts());
      } catch (e) {
        console.error("[partner] paid payouts failed:", e);
        res.status(500).json({ message: "Failed" });
      }
    },
  );

  app.post(
    "/api/admin/partner-programme/ledger/:id/approve",
    isAdminAuthenticated,
    requirePartnerEnabled,
    requireAdminGrant(["finance_approver"]),
    async (req: any, res) => {
      try {
        res.json(await approveLedgerEntry(String(req.params.id), adminId(req)!));
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Failed", code: e.code });
      }
    },
  );

  app.post(
    "/api/admin/partner-programme/ledger/:id/mark-paid",
    isAdminAuthenticated,
    requirePartnerEnabled,
    requireAdminGrant(["partner_ops", "finance_approver", "payment_releaser", "finance_preparer"]),
    async (req: any, res) => {
      try {
        const updated = await markLedgerEntryPaid(
          String(req.params.id),
          {
            proofUrl: req.body?.proofUrl,
            comment: req.body?.comment,
          },
          adminId(req)!,
        );
        res.json(updated);
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Failed", code: e.code });
      }
    },
  );

  app.get(
    "/api/admin/partner-programme/overview",
    isAdminAuthenticated,
    requirePartnerEnabled,
    async (_req, res) => {
      try {
        const allPartners = await listPartners();
        const ledger = await db.select().from(commissionLedger).limit(2000);
        const gross = ledger.reduce((s, e) => s + (e.commissionMinor || 0), 0);
        res.json({
          partnerCount: allPartners.length,
          activePartners: allPartners.filter((p) => p.status === "active").length,
          ledgerEntries: ledger.length,
          grossCommissionMinor: gross,
        });
      } catch (e) {
        res.status(500).json({ message: "Failed" });
      }
    },
  );

  app.get(
    "/api/admin/partner-programme/audit",
    isAdminAuthenticated,
    requirePartnerEnabled,
    async (_req, res) => {
      try {
        res.json(await db.select().from(partnerAuditEvents).limit(200));
      } catch (e) {
        res.status(500).json({ message: "Failed" });
      }
    },
  );

  // Payouts
  app.get(
    "/api/admin/partner-programme/payout-batches",
    isAdminAuthenticated,
    requirePartnerEnabled,
    async (_req, res) => {
      try {
        res.json(await listBatches());
      } catch (e) {
        res.status(500).json({ message: "Failed" });
      }
    },
  );

  app.post(
    "/api/admin/partner-programme/payout-batches",
    isAdminAuthenticated,
    requirePartnerEnabled,
    requireAdminGrant(["finance_preparer", "partner_ops"]),
    async (req: any, res) => {
      try {
        const periodYm = String(req.body.periodYm || "");
        if (!/^\d{4}-\d{2}$/.test(periodYm)) {
          return res.status(400).json({ message: "periodYm required (YYYY-MM)" });
        }
        res.status(201).json(await createDraftPayoutBatch(periodYm, adminId(req)));
      } catch (e: any) {
        res.status(500).json({ message: e.message || "Failed" });
      }
    },
  );

  app.post(
    "/api/admin/partner-programme/payout-batches/:id/submit",
    isAdminAuthenticated,
    requirePartnerEnabled,
    async (req: any, res) => {
      try {
        res.json(await submitBatchForReview(req.params.id, adminId(req)!));
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Failed" });
      }
    },
  );

  app.post(
    "/api/admin/partner-programme/payout-batches/:id/approve",
    isAdminAuthenticated,
    requirePartnerEnabled,
    requireAdminGrant(["finance_approver"]),
    async (req: any, res) => {
      try {
        res.json(await approveBatch(req.params.id, adminId(req)!));
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Failed" });
      }
    },
  );

  app.post(
    "/api/admin/partner-programme/payout-batches/:id/export",
    isAdminAuthenticated,
    requirePartnerEnabled,
    requireAdminGrant(["payment_releaser", "finance_approver"]),
    async (req: any, res) => {
      try {
        const items = await listBatchItems(req.params.id);
        const checksum = createHash("sha256").update(JSON.stringify(items)).digest("hex");
        const batch = await markBatchExported(req.params.id, checksum, adminId(req));
        res.json({ batch, items, checksum, note: "Exported is not paid" });
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Failed" });
      }
    },
  );

  app.post(
    "/api/admin/partner-programme/payout-items/:id/confirm-paid",
    isAdminAuthenticated,
    requirePartnerEnabled,
    requireAdminGrant(["payment_releaser", "finance_approver"]),
    async (req: any, res) => {
      try {
        const ref = String(req.body.bankTransactionRef || "").trim();
        if (!ref) return res.status(400).json({ message: "bankTransactionRef required" });
        res.json(await confirmItemPaid(req.params.id, ref, adminId(req)));
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Failed" });
      }
    },
  );

  app.get(
    "/api/admin/partner-programme/payout-batches/:id/items",
    isAdminAuthenticated,
    requirePartnerEnabled,
    async (req, res) => {
      try {
        res.json(await listBatchItems(req.params.id));
      } catch (e) {
        res.status(500).json({ message: "Failed" });
      }
    },
  );

  // ---- Partner applications (admin) ----
  app.get(
    "/api/admin/partner-programme/applications",
    isAdminAuthenticated,
    requirePartnerEnabled,
    requireAdminGrant(["partner_ops"]),
    async (req, res) => {
      try {
        const status = typeof req.query.status === "string" ? req.query.status : undefined;
        res.json(await listPartnerApplications(status));
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Failed" });
      }
    },
  );

  app.post(
    "/api/admin/partner-programme/applications/:id/accept",
    isAdminAuthenticated,
    requirePartnerEnabled,
    requireAdminGrant(["partner_ops"]),
    async (req: any, res) => {
      try {
        const result = await acceptPartnerApplication(
          String(req.params.id),
          adminId(req),
          req.body?.reviewNote,
        );
        res.json(result);
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Failed" });
      }
    },
  );

  app.post(
    "/api/admin/partner-programme/applications/:id/reject",
    isAdminAuthenticated,
    requirePartnerEnabled,
    requireAdminGrant(["partner_ops"]),
    async (req: any, res) => {
      try {
        const application = await rejectPartnerApplication(
          String(req.params.id),
          adminId(req),
          req.body?.reviewNote,
        );
        res.json({ application });
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Failed" });
      }
    },
  );

  // ---- Partner portal (org user) ----
  app.get(
    "/api/partner-programme/me",
    isAuthenticated,
    requirePartnerEnabled,
    async (req: any, res) => {
      try {
        const partner = await loadPartnerForUser(req);
        if (!partner) {
          const application = await getLatestApplicationForOrg(req.user.organizationId);
          return res.json({
            partner: null,
            application,
            enrolled: false,
          });
        }
        const overview = await getPartnerOverview(partner.id);
        res.json({ ...overview, enrolled: true, application: null });
      } catch (e) {
        res.status(500).json({ message: "Failed" });
      }
    },
  );

  app.post(
    "/api/partner-programme/me/apply",
    isAuthenticated,
    requirePartnerEnabled,
    async (req: any, res) => {
      try {
        const application = await applyToPartnerProgramme({
          organizationId: req.user.organizationId,
          userId: req.user.id,
          legalName: req.body?.legalName,
          contactEmail: req.body?.contactEmail,
          message: req.body?.message,
        });
        res.status(201).json({ application });
      } catch (e: any) {
        res.status(e.status || 500).json({
          message: e.message || "Failed",
          application: e.application || undefined,
        });
      }
    },
  );

  app.post(
    "/api/partner-programme/accept-invite",
    isAuthenticated,
    requirePartnerEnabled,
    async (req: any, res) => {
      try {
        const partner = await acceptInvite({
          token: String(req.body.token || ""),
          userId: req.user.id,
          organizationId: req.user.organizationId,
        });
        res.json(partner);
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Failed" });
      }
    },
  );

  app.post(
    "/api/partner-programme/me/bank-details/request-otp",
    isAuthenticated,
    requirePartnerEnabled,
    async (req: any, res) => {
      try {
        const partner = await loadPartnerForUser(req);
        if (!partner) return res.status(404).json({ message: "Not a partner" });
        const { sendBankChangeStepUpOtp } = await import("./stepUpOtp");
        const email = req.user?.email || partner.email;
        res.json(
          await sendBankChangeStepUpOtp({
            partnerId: partner.id,
            userId: req.user.id,
            email,
          }),
        );
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Failed" });
      }
    },
  );

  app.post(
    "/api/partner-programme/me/bank-details",
    isAuthenticated,
    requirePartnerEnabled,
    async (req: any, res) => {
      try {
        const partner = await loadPartnerForUser(req);
        if (!partner) return res.status(404).json({ message: "Not a partner" });
        const { consumeBankChangeStepUpOtp } = await import("./stepUpOtp");
        if (!consumeBankChangeStepUpOtp(partner.id, req.user.id, req.body.stepUpCode)) {
          return res.status(401).json({
            message: "Valid email OTP required to change bank details",
            code: "STEP_UP_REQUIRED",
          });
        }
        const updated = await updateBankDetails(
          partner.id,
          {
            accountName: String(req.body.accountName || ""),
            sortCode: String(req.body.sortCode || ""),
            accountNumber: String(req.body.accountNumber || ""),
          },
          req.user.id,
        );
        res.json({
          ok: true,
          bankDetailsJson: updated?.bankDetailsJson,
          payoutHold: true,
          payoutVerified: false,
        });
      } catch (e: any) {
        res.status(e.status || 500).json({ message: e.message || "Failed" });
      }
    },
  );

  app.post(
    "/api/partner-programme/me/accept-terms",
    isAuthenticated,
    requirePartnerEnabled,
    async (req: any, res) => {
      try {
        const partner = await loadPartnerForUser(req);
        if (!partner) return res.status(404).json({ message: "Not a partner" });
        const [updated] = await db
          .update(partners)
          .set({
            termsVersion: String(req.body.termsVersion || "v1"),
            termsAcceptedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(partners.id, partner.id))
          .returning();
        res.json(updated);
      } catch (e) {
        res.status(500).json({ message: "Failed" });
      }
    },
  );

  // CSV statement (simple)
  app.get(
    "/api/partner-programme/me/statements/:periodYm.csv",
    isAuthenticated,
    requirePartnerEnabled,
    async (req: any, res) => {
      try {
        const partner = await loadPartnerForUser(req);
        if (!partner) return res.status(404).json({ message: "Not a partner" });
        const rows = await db
          .select()
          .from(commissionLedger)
          .where(eq(commissionLedger.partnerId, partner.id));
        const period = req.params.periodYm;
        const filtered = rows.filter((r) => r.earningPeriodYm === period);
        const lines = [
          "id,earning_period,entry_type,eligible_minor,commission_minor,currency,invoice",
          ...filtered.map(
            (r) =>
              `${r.id},${r.earningPeriodYm},${r.entryType},${r.eligibleAmountMinor},${r.commissionMinor},${r.currency},${r.providerInvoiceId || ""}`,
          ),
        ];
        res.setHeader("Content-Type", "text/csv");
        res.send(lines.join("\n"));
      } catch (e) {
        res.status(500).json({ message: "Failed" });
      }
    },
  );

  // Admin accounting CSV export (export ≠ paid)
  app.get(
    "/api/admin/partner-programme/accounting/:periodYm.csv",
    isAdminAuthenticated,
    requirePartnerEnabled,
    requireAdminGrant(["finance_approver", "finance_preparer", "partner_audit_readonly"]),
    async (req, res) => {
      try {
        const period = req.params.periodYm;
        const rows = await db.select().from(commissionLedger);
        const filtered = rows.filter(
          (r) => r.earningPeriodYm === period || r.payoutDueYm === period,
        );
        const lines = [
          "id,partner_id,customer_org,earning_period,payout_due,entry_type,eligible_minor,commission_minor,currency,allocation_status,invoice",
          ...filtered.map(
            (r) =>
              `${r.id},${r.partnerId},${r.customerOrganizationId},${r.earningPeriodYm},${r.payoutDueYm || ""},${r.entryType},${r.eligibleAmountMinor},${r.commissionMinor},${r.currency},${r.allocationStatus},${r.providerInvoiceId || ""}`,
          ),
        ];
        res.setHeader("Content-Type", "text/csv");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="partner-accounting-${period}.csv"`,
        );
        res.send(lines.join("\n"));
      } catch (e) {
        res.status(500).json({ message: "Failed" });
      }
    },
  );
}
