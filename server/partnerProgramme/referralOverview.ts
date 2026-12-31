export type PartnerReferralOverviewInput = {
  customerOrganizationId: string;
  registeredAt?: Date | string | null;
  eligibilityStatus?: string | null;
  sourceCode?: string | null;
};

/** Pure enrichment for partner portal referral rows (org name + plan purchase). */
export function buildPartnerReferralRows(input: {
  attributions: PartnerReferralOverviewInput[];
  organizations: Array<{ id: string; name?: string | null; brandingName?: string | null }>;
  subscriptions: Array<{
    organizationId: string;
    planCode?: string | null;
    status?: string | null;
  }>;
  ledger: Array<{ customerOrganizationId?: string | null; commissionMinor?: number | null }>;
}) {
  const orgById = new Map(input.organizations.map((o) => [o.id, o]));
  const subByOrgId = new Map(input.subscriptions.map((s) => [s.organizationId, s]));

  const commissionByCustomer = new Map<string, { earnedMinor: number; entryCount: number }>();
  for (const row of input.ledger) {
    if (!row.customerOrganizationId) continue;
    const prev = commissionByCustomer.get(row.customerOrganizationId) || {
      earnedMinor: 0,
      entryCount: 0,
    };
    commissionByCustomer.set(row.customerOrganizationId, {
      earnedMinor: prev.earnedMinor + (row.commissionMinor || 0),
      entryCount: prev.entryCount + 1,
    });
  }

  return input.attributions
    .slice()
    .sort((a, b) => {
      const ta = a.registeredAt ? new Date(a.registeredAt).getTime() : 0;
      const tb = b.registeredAt ? new Date(b.registeredAt).getTime() : 0;
      return tb - ta;
    })
    .map((a) => {
      const org = orgById.get(a.customerOrganizationId);
      const sub = subByOrgId.get(a.customerOrganizationId);
      const rawPlanCode = sub?.planCode || null;
      const planCode = rawPlanCode && rawPlanCode !== "pending" ? rawPlanCode : null;
      const subStatus = sub?.status || null;
      const statusLower = String(subStatus || "").toLowerCase();
      const commission = commissionByCustomer.get(a.customerOrganizationId) || {
        earnedMinor: 0,
        entryCount: 0,
      };
      const hasPurchasedPlan =
        commission.entryCount > 0 ||
        (!!planCode && !["incomplete", ""].includes(statusLower));
      const organizationName =
        (org?.name && org.name.trim()) ||
        (org?.brandingName && org.brandingName.trim()) ||
        null;

      let planPurchaseLabel = "No plan purchased";
      if (hasPurchasedPlan) {
        const base = planCode ? `Purchased plan (${planCode})` : "Purchased a plan";
        planPurchaseLabel =
          statusLower === "canceled" || statusLower === "cancelled"
            ? `${base} — now cancelled`
            : base;
      } else if (rawPlanCode === "pending" || statusLower === "incomplete") {
        planPurchaseLabel = "Checkout started — not purchased yet";
      }

      return {
        customerOrganizationId: a.customerOrganizationId,
        organizationName,
        registeredAt: a.registeredAt,
        eligibilityStatus: a.eligibilityStatus,
        sourceCode: a.sourceCode,
        planCode,
        subscriptionStatus: subStatus,
        hasPurchasedPlan,
        planPurchaseLabel,
        commissionEarnedMinor: commission.earnedMinor,
        commissionEntryCount: commission.entryCount,
      };
    });
}

function formatPersonName(user?: {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
} | null) {
  if (!user) return null;
  const full = [user.firstName, user.lastName]
    .map((p) => (p || "").trim())
    .filter(Boolean)
    .join(" ");
  if (full) return full;
  return user.email?.trim() || null;
}

function organizationDisplayName(org?: {
  name?: string | null;
  brandingName?: string | null;
} | null) {
  if (!org) return null;
  return (org.name && org.name.trim()) || (org.brandingName && org.brandingName.trim()) || null;
}

/**
 * Partner-facing commission payment rows: who signed up, instance, person, signup date,
 * and whether the commission payment is still upcoming or already paid.
 */
export function buildCommissionPaymentRows(input: {
  attributions: PartnerReferralOverviewInput[];
  organizations: Array<{
    id: string;
    name?: string | null;
    brandingName?: string | null;
    ownerId?: string | null;
  }>;
  owners: Array<{
    id: string;
    firstName?: string | null;
    lastName?: string | null;
    email?: string | null;
  }>;
  ledger: Array<{
    id: string;
    customerOrganizationId?: string | null;
    commissionMinor?: number | null;
    currency?: string | null;
    entryType?: string | null;
    allocationStatus?: string | null;
    earningPeriodYm?: string | null;
    payoutDueYm?: string | null;
    createdAt?: Date | string | null;
    paidAt?: Date | string | null;
  }>;
  /** When true, only unpaid/held/allocated rows. Default true. */
  upcomingOnly?: boolean;
}) {
  const upcomingOnly = input.upcomingOnly !== false;
  const orgById = new Map(input.organizations.map((o) => [o.id, o]));
  const ownerById = new Map(input.owners.map((u) => [u.id, u]));
  const attrByOrgId = new Map(
    input.attributions.map((a) => [a.customerOrganizationId, a] as const),
  );

  const rows = input.ledger
    .filter((row) => {
      const status = String(row.allocationStatus || "").toLowerCase();
      if (upcomingOnly) {
        return status === "open" || status === "held" || status === "allocated";
      }
      return true;
    })
    .map((row) => {
      const orgId = row.customerOrganizationId || "";
      const org = orgById.get(orgId);
      const attr = attrByOrgId.get(orgId);
      const owner = org?.ownerId ? ownerById.get(org.ownerId) : null;
      const instanceName = organizationDisplayName(org);
      const personName = formatPersonName(owner);
      const status = String(row.allocationStatus || "open").toLowerCase();
      const isUpcoming = status === "open" || status === "held" || status === "allocated";

      return {
        id: row.id,
        customerOrganizationId: orgId || null,
        instanceName,
        personName,
        signedUpAt: attr?.registeredAt || null,
        whoSignedUp: instanceName || personName || (orgId ? `Organisation ${orgId.slice(0, 8)}…` : "Unknown referral"),
        commissionMinor: row.commissionMinor || 0,
        currency: row.currency || "GBP",
        entryType: row.entryType || "accrual",
        allocationStatus: status,
        earningPeriodYm: row.earningPeriodYm || null,
        payoutDueYm: row.payoutDueYm || null,
        createdAt: row.createdAt || null,
        paidAt: row.paidAt || null,
        isUpcoming,
        paymentLabel: isUpcoming
          ? row.payoutDueYm
            ? `Due ${row.payoutDueYm}`
            : "Awaiting payout"
          : status === "paid"
            ? "Paid"
            : status.replace(/_/g, " "),
      };
    });

  return rows.sort((a, b) => {
    const dueA = a.payoutDueYm || a.earningPeriodYm || "";
    const dueB = b.payoutDueYm || b.earningPeriodYm || "";
    if (dueA !== dueB) return dueA.localeCompare(dueB);
    const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return tb - ta;
  });
}
