import type { Express, Response, NextFunction } from "express";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { isAuthenticated, requireCompanyModule, requireRole } from "../auth";
import { db } from "../db";
import { contractorScope } from "../contractorAccess";
import { storage } from "../storage";
import {
  blocks,
  maintenanceInvoices,
  maintenanceQuotes,
  maintenanceRequests,
  properties,
  workOrders,
  type User,
} from "@shared/schema";

function rejectTenant(req: any, res: Response, next: NextFunction) {
  if (req.user?.role === "tenant") {
    return res.status(403).json({ message: "Forbidden" });
  }
  next();
}

const HISTORY_LIMIT = 40;

/** Adds what the job is and where, so a list of references can be read. */
async function withJobs<T extends { workOrderId: string }>(organizationId: string, lists: T[][]) {
  const ids = [...new Set(lists.flat().map((row) => row.workOrderId))];
  const jobs = ids.length
    ? await db
        .select({
          id: workOrders.id,
          jobTitle: maintenanceRequests.title,
          propertyName: properties.name,
          blockName: blocks.name,
        })
        .from(workOrders)
        .innerJoin(maintenanceRequests, eq(workOrders.maintenanceRequestId, maintenanceRequests.id))
        .leftJoin(properties, eq(maintenanceRequests.propertyId, properties.id))
        .leftJoin(blocks, eq(maintenanceRequests.blockId, blocks.id))
        .where(and(eq(workOrders.organizationId, organizationId), inArray(workOrders.id, ids)))
    : [];
  const byId = new Map(jobs.map((job) => [job.id, job]));
  return lists.map((rows) =>
    rows.map((row) => {
      const job = byId.get(row.workOrderId);
      return { ...row, jobTitle: job?.jobTitle ?? null, propertyName: job?.propertyName ?? job?.blockName ?? null };
    }),
  );
}

/** Which quotes and invoices this person sees: a contractor only those on their own jobs. */
async function documentsFor(user: User) {
  const jobIds = user.role === "contractor" ? [...(await contractorScope(user)).workOrderIds] : null;
  return (table: typeof maintenanceQuotes | typeof maintenanceInvoices) =>
    and(eq(table.organizationId, user.organizationId!), jobIds ? inArray(table.workOrderId, jobIds) : undefined);
}

export function registerMaintenanceFinanceRoutes(app: Express) {
  const ownerGuards = [
    isAuthenticated,
    requireCompanyModule("maintenance"),
    rejectTenant,
    requireRole("owner", "maintenance_admin"),
  ] as const;

  const staffGuards = [
    isAuthenticated,
    requireCompanyModule("maintenance"),
    rejectTenant,
  ] as const;

  app.get(
    "/api/maintenance-finance/pending-owner-approvals",
    ...ownerGuards,
    async (_req: any, res: Response) => {
      // Owner-approval stage removed; keep endpoint for older clients.
      res.json([]);
    },
  );

  app.get(
    "/api/maintenance-finance/pending-count",
    ...staffGuards,
    async (req: any, res: Response) => {
      try {
        const organizationId = req.user.organizationId as string;
        const theirs = await documentsFor(req.user);

        const [awaitingCustomer, customerAccepted, outstanding, drafts] =
          await Promise.all([
            db
              .select({ id: maintenanceQuotes.id })
              .from(maintenanceQuotes)
              .where(
                and(
                  theirs(maintenanceQuotes),
                  inArray(maintenanceQuotes.status, [
                    "sent",
                    "customer_changes_requested",
                  ]),
                ),
              ),
            db
              .select({ id: maintenanceQuotes.id })
              .from(maintenanceQuotes)
              .where(
                and(
                  theirs(maintenanceQuotes),
                  eq(maintenanceQuotes.status, "accepted"),
                ),
              ),
            db
              .select({ id: maintenanceInvoices.id })
              .from(maintenanceInvoices)
              .where(
                and(
                  theirs(maintenanceInvoices),
                  inArray(maintenanceInvoices.paymentStatus, [
                    "unpaid",
                    "partially_paid",
                  ]),
                  inArray(maintenanceInvoices.status, ["draft", "sent"]),
                ),
              ),
            db
              .select({ id: maintenanceInvoices.id })
              .from(maintenanceInvoices)
              .where(
                and(
                  theirs(maintenanceInvoices),
                  eq(maintenanceInvoices.status, "draft"),
                ),
              ),
          ]);

        const count =
          awaitingCustomer.length +
          customerAccepted.length +
          outstanding.length +
          drafts.length;

        res.json({
          count,
          awaitingCustomer: awaitingCustomer.length,
          customerAccepted: customerAccepted.length,
          outstandingInvoices: outstanding.length,
          draftInvoices: drafts.length,
        });
      } catch (error) {
        console.error("[finance] pending-count failed:", error);
        res.status(500).json({ message: "Failed to load pending count" });
      }
    },
  );

  app.get(
    "/api/maintenance-finance/tracking",
    ...staffGuards,
    async (req: any, res: Response) => {
      try {
        const organizationId = req.user.organizationId as string;
        const theirs = await documentsFor(req.user);

        const [
          awaitingRows,
          acceptedRows,
          quoteHistoryRows,
          outstandingRows,
          draftRows,
          invoiceHistoryRows,
        ] = await Promise.all([
          db
            .select()
            .from(maintenanceQuotes)
            .where(
              and(
                theirs(maintenanceQuotes),
                inArray(maintenanceQuotes.status, [
                  "sent",
                  "customer_changes_requested",
                ]),
              ),
            )
            .orderBy(desc(maintenanceQuotes.sentAt)),
          db
            .select()
            .from(maintenanceQuotes)
            .where(
              and(
                theirs(maintenanceQuotes),
                eq(maintenanceQuotes.status, "accepted"),
              ),
            )
            .orderBy(desc(maintenanceQuotes.customerDecidedAt)),
          db
            .select()
            .from(maintenanceQuotes)
            .where(
              and(
                theirs(maintenanceQuotes),
                inArray(maintenanceQuotes.status, [
                  "declined",
                  "converted",
                  "cancelled",
                  "superseded",
                  "expired",
                ]),
              ),
            )
            .orderBy(desc(maintenanceQuotes.updatedAt))
            .limit(HISTORY_LIMIT),
          db
            .select()
            .from(maintenanceInvoices)
            .where(
              and(
                theirs(maintenanceInvoices),
                inArray(maintenanceInvoices.paymentStatus, [
                  "unpaid",
                  "partially_paid",
                ]),
                inArray(maintenanceInvoices.status, ["draft", "sent"]),
              ),
            )
            .orderBy(desc(maintenanceInvoices.updatedAt)),
          db
            .select()
            .from(maintenanceInvoices)
            .where(
              and(
                theirs(maintenanceInvoices),
                eq(maintenanceInvoices.status, "draft"),
              ),
            )
            .orderBy(desc(maintenanceInvoices.updatedAt)),
          db
            .select()
            .from(maintenanceInvoices)
            .where(
              and(
                theirs(maintenanceInvoices),
                or(
                  eq(maintenanceInvoices.paymentStatus, "paid"),
                  eq(maintenanceInvoices.status, "void"),
                ),
              ),
            )
            .orderBy(desc(maintenanceInvoices.updatedAt))
            .limit(HISTORY_LIMIT),
        ]);

        const [[awaitingCustomer, customerAccepted, quoteHistory], [outstanding, drafts, invoiceHistory]] =
          await Promise.all([
            withJobs(organizationId, [awaitingRows, acceptedRows, quoteHistoryRows]),
            withJobs(organizationId, [outstandingRows, draftRows, invoiceHistoryRows]),
          ]);

        const pendingOwnerApproval: typeof awaitingCustomer = [];
        const quotes = {
          pendingOwnerApproval,
          awaitingCustomer,
          customerAccepted,
          history: quoteHistory,
        };
        const invoices = {
          outstanding,
          drafts,
          history: invoiceHistory,
        };

        res.json({
          quotes,
          invoices,
          counts: {
            pendingOwnerApproval: 0,
            awaitingCustomer: awaitingCustomer.length,
            customerAccepted: customerAccepted.length,
            quoteHistory: quoteHistory.length,
            outstandingInvoices: outstanding.length,
            draftInvoices: drafts.length,
            invoiceHistory: invoiceHistory.length,
          },
          // Back-compat aliases (older clients)
          awaitingCustomer,
          readyToConvert: customerAccepted,
          unpaidInvoices: outstanding,
        });
      } catch (error) {
        console.error("[finance] tracking failed:", error);
        res.status(500).json({ message: "Failed to load tracking" });
      }
    },
  );

  app.get(
    "/api/properties/:propertyId/maintenance-finance",
    ...staffGuards,
    async (req: any, res: Response) => {
      try {
        const organizationId = req.user.organizationId as string;
        const theirs = await documentsFor(req.user);
        const property = await storage.getProperty(req.params.propertyId);
        if (!property || property.organizationId !== organizationId) {
          return res.status(404).json({ message: "Property not found" });
        }

        const [quotes, invoices] = await Promise.all([
          db
            .select()
            .from(maintenanceQuotes)
            .where(
              and(
                theirs(maintenanceQuotes),
                eq(maintenanceQuotes.propertyId, property.id),
              ),
            )
            .orderBy(desc(maintenanceQuotes.updatedAt)),
          db
            .select()
            .from(maintenanceInvoices)
            .where(
              and(
                theirs(maintenanceInvoices),
                eq(maintenanceInvoices.propertyId, property.id),
              ),
            )
            .orderBy(desc(maintenanceInvoices.updatedAt)),
        ]);

        res.json({ quotes, invoices });
      } catch (error) {
        console.error("[finance] property finance failed:", error);
        res.status(500).json({ message: "Failed to load property finance" });
      }
    },
  );

  app.get(
    "/api/blocks/:blockId/maintenance-finance",
    ...staffGuards,
    async (req: any, res: Response) => {
      try {
        const organizationId = req.user.organizationId as string;
        const theirs = await documentsFor(req.user);
        const block = await storage.getBlock(req.params.blockId);
        if (!block || block.organizationId !== organizationId) {
          return res.status(404).json({ message: "Block not found" });
        }

        const [quotes, invoices] = await Promise.all([
          db
            .select()
            .from(maintenanceQuotes)
            .where(
              and(
                theirs(maintenanceQuotes),
                eq(maintenanceQuotes.blockId, block.id),
              ),
            )
            .orderBy(desc(maintenanceQuotes.updatedAt)),
          db
            .select()
            .from(maintenanceInvoices)
            .where(
              and(
                theirs(maintenanceInvoices),
                eq(maintenanceInvoices.blockId, block.id),
              ),
            )
            .orderBy(desc(maintenanceInvoices.updatedAt)),
        ]);

        res.json({ quotes, invoices });
      } catch (error) {
        console.error("[finance] block finance failed:", error);
        res.status(500).json({ message: "Failed to load block finance" });
      }
    },
  );
}
