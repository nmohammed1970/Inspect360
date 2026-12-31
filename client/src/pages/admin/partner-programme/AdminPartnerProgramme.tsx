import { DATE_TIME, SHORT_DATE } from "@/lib/dates";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  Handshake,
  Users,
  ScrollText,
  PoundSterling,
  Plus,
  ShieldCheck,
  PauseCircle,
  CheckCircle2,
  Search,
  History,
  Bot,
  UserRound,
  Shield,
  Loader2,
  Upload,
  Inbox,
  Building2,
  Check,
  X,
} from "lucide-react";
import { pagePad } from "@/lib/responsive";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SearchableSelect } from "@/components/SearchableSelect";
import { ObjectUploader, COMPLIANCE_DOCUMENT_ACCEPT } from "@/components/ObjectUploader";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn, extractFileUrlFromUploadResponse } from "@/lib/utils";
import { useMemo, useState } from "react";

type Partner = {
  id: string;
  organizationId: string;
  legalName: string;
  email: string;
  publicCode: string;
  status: string;
  partnerType: string;
  payoutVerified: boolean;
};

type AdminInstance = {
  id: string;
  name: string;
  brandingName?: string | null;
  owner?: { email?: string; firstName?: string; lastName?: string };
};

function formatGbp(minor?: number | null) {
  const n = Number(minor || 0) / 100;
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(n);
}

function formatPeriodYm(ym?: string | null) {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || "—";
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function entryTypeLabel(entryType?: string | null) {
  const t = (entryType || "").toLowerCase();
  if (t === "accrual") return { label: "Earned", className: "bg-emerald-600/15 text-emerald-800 border-emerald-600/20" };
  if (t === "reversal") return { label: "Refund clawback", className: "bg-rose-600/15 text-rose-800 border-rose-600/20" };
  if (t === "adjustment") return { label: "Adjustment", className: "bg-slate-500/15 text-slate-700 border-slate-500/20" };
  return { label: entryType || "—", className: "" };
}

function allocationLabel(status?: string | null) {
  const s = (status || "").toLowerCase();
  if (s === "open") return { label: "Awaiting payout", className: "bg-amber-500/15 text-amber-900 border-amber-500/25" };
  if (s === "allocated") return { label: "In payout batch", className: "bg-sky-500/15 text-sky-900 border-sky-500/25" };
  if (s === "held") return { label: "On hold", className: "bg-orange-500/15 text-orange-900 border-orange-500/25" };
  if (s === "paid") return { label: "Paid", className: "bg-emerald-600/15 text-emerald-800 border-emerald-600/20" };
  return { label: status || "—", className: "" };
}

function sourceLabel(source?: string | null) {
  const s = (source || "").toLowerCase();
  if (s === "influencer") return "Referral link";
  if (s === "channel") return "Channel deal";
  return source || "—";
}

function ReferredCustomerCell({
  row,
  fallbackOrgLabel,
}: {
  row: any;
  fallbackOrgLabel: (id?: string | null) => string;
}) {
  const orgName =
    row.customerOrganizationName || fallbackOrgLabel(row.customerOrganizationId);
  const contactName = row.customerContactName || null;
  const contactEmail = row.customerContactEmail || null;
  const signedUp = row.referralRegisteredAt
    ? new Date(row.referralRegisteredAt).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;
  const planCode = row.customerPlanCode || null;
  const subStatus = row.customerSubscriptionStatus
    ? String(row.customerSubscriptionStatus).replace(/_/g, " ")
    : null;

  return (
    <div className="min-w-[14rem] max-w-[18rem] space-y-1.5 py-0.5">
      <div>
        <p className="text-xs text-muted-foreground">Organisation</p>
        <p className="font-medium leading-snug text-foreground break-words">{orgName}</p>
      </div>
      <div>
        <p className="text-xs text-muted-foreground">Contact</p>
        <p className="text-sm leading-snug">
          {contactName || "—"}
          {contactEmail ? (
            <span className="block text-xs text-muted-foreground truncate">{contactEmail}</span>
          ) : null}
        </p>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        <span>Signed up {signedUp || "—"}</span>
        {planCode ? (
          <span className="capitalize">
            Plan {planCode}
            {subStatus ? ` · ${subStatus}` : ""}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function formatAuditWhen(iso?: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function auditActionLabel(action?: string | null) {
  const a = action || "";
  const map: Record<string, { title: string; detail: string; tone: string }> = {
    "programme.enabled": {
      title: "Programme turned on",
      detail: "Partner Programme feature flag enabled",
      tone: "bg-emerald-600/15 text-emerald-800 border-emerald-600/20",
    },
    "programme.disabled": {
      title: "Programme turned off",
      detail: "Partner Programme feature flag disabled",
      tone: "bg-slate-500/15 text-slate-800 border-slate-500/25",
    },
    "partner.created": {
      title: "Partner created",
      detail: "Organisation enrolled into the programme",
      tone: "bg-sky-500/15 text-sky-900 border-sky-500/25",
    },
    "partner.status.active": {
      title: "Partner approved",
      detail: "Partner set to active",
      tone: "bg-emerald-600/15 text-emerald-800 border-emerald-600/20",
    },
    "partner.status.suspended": {
      title: "Partner suspended",
      detail: "Partner temporarily blocked from earning / payouts",
      tone: "bg-amber-500/15 text-amber-900 border-amber-500/25",
    },
    "partner.status.terminated": {
      title: "Partner terminated",
      detail: "Partner removed from the programme",
      tone: "bg-rose-600/15 text-rose-800 border-rose-600/20",
    },
    "partner.bank_updated": {
      title: "Bank details updated",
      detail: "Partner changed payout bank information",
      tone: "bg-violet-500/15 text-violet-900 border-violet-500/25",
    },
    "attribution.locked": {
      title: "Referral locked",
      detail: "Customer organisation attributed to a partner at signup",
      tone: "bg-teal-500/15 text-teal-900 border-teal-500/25",
    },
    "commission.accrual": {
      title: "Commission earned",
      detail: "Commission posted from a paid customer invoice",
      tone: "bg-emerald-600/15 text-emerald-800 border-emerald-600/20",
    },
    "commission.approved": {
      title: "Commission approved for payment",
      detail: "One admin approved it; a different admin marks it as paid",
      tone: "bg-sky-500/15 text-sky-900 border-sky-500/25",
    },
    "payout_batch.created": {
      title: "Payout batch created",
      detail: "Draft payout pack opened for a month",
      tone: "bg-sky-500/15 text-sky-900 border-sky-500/25",
    },
    "payout_batch.exported": {
      title: "Payout exported",
      detail: "Batch exported for bank payment (not paid yet)",
      tone: "bg-violet-500/15 text-violet-900 border-violet-500/25",
    },
    "payout_item.paid": {
      title: "Partner paid",
      detail: "Bank settlement confirmed for a payout item",
      tone: "bg-emerald-600/15 text-emerald-800 border-emerald-600/20",
    },
    "partner_application.submitted": {
      title: "Application submitted",
      detail: "Organisation applied to join the Partner Programme",
      tone: "bg-sky-500/15 text-sky-900 border-sky-500/25",
    },
    "partner_application.accepted": {
      title: "Application accepted",
      detail: "Application approved and partner created",
      tone: "bg-emerald-600/15 text-emerald-800 border-emerald-600/20",
    },
    "partner_application.rejected": {
      title: "Application rejected",
      detail: "Application declined by admin",
      tone: "bg-rose-600/15 text-rose-800 border-rose-600/20",
    },
  };
  if (map[a]) return map[a];
  if (a.startsWith("partner.status.")) {
    return {
      title: `Partner status → ${a.replace("partner.status.", "")}`,
      detail: "Partner status changed",
      tone: "bg-slate-500/15 text-slate-800 border-slate-500/25",
    };
  }
  return {
    title: a.replace(/\./g, " · ") || "Activity",
    detail: "Partner programme event",
    tone: "bg-muted text-foreground border-border",
  };
}

function actorLabel(actorType?: string | null) {
  const t = (actorType || "").toLowerCase();
  if (t === "admin") {
    return { label: "Admin", icon: Shield, className: "bg-indigo-500/10 text-indigo-800" };
  }
  if (t === "system") {
    return { label: "System", icon: Bot, className: "bg-slate-500/10 text-slate-700" };
  }
  if (t === "user") {
    return { label: "Partner user", icon: UserRound, className: "bg-teal-500/10 text-teal-800" };
  }
  return { label: actorType || "Unknown", icon: History, className: "bg-muted text-foreground" };
}

function statusBadge(status: string) {
  const s = (status || "").toLowerCase();
  if (s === "active") {
    return (
      <Badge className="bg-emerald-600/15 text-emerald-700 border-emerald-600/20 hover:bg-emerald-600/15">
        Active
      </Badge>
    );
  }
  if (s === "suspended") {
    return (
      <Badge variant="secondary" className="bg-amber-500/15 text-amber-800 border-amber-500/20">
        Suspended
      </Badge>
    );
  }
  if (s === "pending" || s === "invited") {
    return (
      <Badge variant="outline" className="capitalize">
        {s}
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="capitalize">
      {status || "unknown"}
    </Badge>
  );
}

export default function AdminPartnerProgramme() {
  const { toast } = useToast();
  const [orgId, setOrgId] = useState("");
  const [legalName, setLegalName] = useState("");
  const [email, setEmail] = useState("");
  const [partnerSearch, setPartnerSearch] = useState("");
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null);
  const [selectedPendingId, setSelectedPendingId] = useState<string | null>(null);
  const [payoutProofUrl, setPayoutProofUrl] = useState("");
  const [payoutComment, setPayoutComment] = useState("");
  const [payoutSubTab, setPayoutSubTab] = useState<"pending" | "done">("pending");
  const [ledgerPartnerFilter, setLedgerPartnerFilter] = useState("");
  const [ledgerSearch, setLedgerSearch] = useState("");
  const [auditSearch, setAuditSearch] = useState("");
  const [applicationFilter, setApplicationFilter] = useState<"pending" | "all">("pending");
  const [selectedApplicationId, setSelectedApplicationId] = useState<string | null>(null);
  const [reviewNote, setReviewNote] = useState("");

  const { data: me } = useQuery<{ id: string }>({ queryKey: ["/api/admin/me"] });

  const { data: status } = useQuery<{ enabled: boolean }>({
    queryKey: ["/api/admin/partner-programme/status"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/partner-programme/status")).json(),
  });

  const { data: overview } = useQuery<any>({
    queryKey: ["/api/admin/partner-programme/overview"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/partner-programme/overview")).json(),
    enabled: !!status?.enabled,
  });

  const { data: partners = [] } = useQuery<Partner[]>({
    queryKey: ["/api/admin/partner-programme/partners"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/partner-programme/partners")).json(),
    enabled: !!status?.enabled,
  });

  const {
    data: partnerDetail,
    isLoading: partnerDetailLoading,
    isError: partnerDetailError,
    error: partnerDetailErr,
  } = useQuery<any>({
    queryKey: ["/api/admin/partner-programme/partner-detail", selectedPartnerId],
    queryFn: async ({ queryKey }) => {
      const id = String(queryKey[1] || "");
      const res = await apiRequest("GET", `/api/admin/partner-programme/partners/${id}`);
      return res.json();
    },
    enabled: !!status?.enabled && !!selectedPartnerId,
  });

  const { data: instances = [] } = useQuery<AdminInstance[]>({
    queryKey: ["/api/admin/instances"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/instances")).json(),
    enabled: !!status?.enabled,
  });

  const { data: ledger = [] } = useQuery<any[]>({
    queryKey: ["/api/admin/partner-programme/ledger"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/partner-programme/ledger")).json(),
    enabled: !!status?.enabled,
  });

  const { data: pendingPayouts = [], isLoading: pendingLoading } = useQuery<any[]>({
    queryKey: ["/api/admin/partner-programme/pending-payouts"],
    queryFn: async () =>
      (await apiRequest("GET", "/api/admin/partner-programme/pending-payouts")).json(),
    enabled: !!status?.enabled,
  });

  const {
    data: paidPayoutsFromApi = [],
    isLoading: paidLoading,
    isError: paidPayoutsError,
  } = useQuery<any[]>({
    queryKey: ["/api/admin/partner-programme/paid-payouts"],
    queryFn: async () =>
      (await apiRequest("GET", "/api/admin/partner-programme/paid-payouts")).json(),
    enabled: !!status?.enabled,
    retry: false,
  });

  const { data: audit = [] } = useQuery<any[]>({
    queryKey: ["/api/admin/partner-programme/audit"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/partner-programme/audit")).json(),
    enabled: !!status?.enabled,
  });

  const { data: applications = [], isLoading: applicationsLoading } = useQuery<any[]>({
    queryKey: ["/api/admin/partner-programme/applications"],
    queryFn: async () =>
      (await apiRequest("GET", "/api/admin/partner-programme/applications?status=all")).json(),
    enabled: !!status?.enabled,
  });

  const pendingApplicationCount = useMemo(
    () => applications.filter((a) => a.status === "pending").length,
    [applications],
  );

  const visibleApplications = useMemo(
    () =>
      applicationFilter === "pending"
        ? applications.filter((a) => a.status === "pending")
        : applications,
    [applications, applicationFilter],
  );

  const selectedApplication = useMemo(
    () => applications.find((a) => a.id === selectedApplicationId) || null,
    [applications, selectedApplicationId],
  );

  const { data: applicationOrgDetail } = useQuery<any>({
    queryKey: ["/api/admin/instances", selectedApplication?.organizationId],
    queryFn: async () => {
      const id = selectedApplication?.organizationId;
      if (!id) return null;
      const res = await apiRequest("GET", `/api/admin/instances/${id}`);
      if (!res.ok) throw new Error("Failed to load organisation");
      return res.json();
    },
    enabled: !!status?.enabled && !!selectedApplication?.organizationId,
  });

  const partnerOrgIds = useMemo(
    () => new Set(partners.map((p) => p.organizationId).filter(Boolean)),
    [partners],
  );

  const orgOptions = useMemo(
    () =>
      instances
        .filter((org) => !partnerOrgIds.has(org.id))
        .map((org) => {
          const label =
            (org.name && org.name.trim()) ||
            (org.brandingName && org.brandingName.trim()) ||
            org.owner?.email ||
            org.id;
          const ownerEmail = org.owner?.email || "";
          return {
            value: org.id,
            label,
            description: ownerEmail || undefined,
            keywords: [org.id, label, ownerEmail].filter(Boolean).join(" "),
          };
        }),
    [instances, partnerOrgIds],
  );

  const filteredPartners = useMemo(() => {
    const q = partnerSearch.trim().toLowerCase();
    if (!q) return partners;
    return partners.filter((p) =>
      [p.legalName, p.email, p.publicCode, p.status, p.partnerType]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
    );
  }, [partners, partnerSearch]);

  const partnerById = useMemo(() => {
    const map = new Map<string, Partner>();
    for (const p of partners) map.set(p.id, p);
    return map;
  }, [partners]);

  const orgById = useMemo(() => {
    const map = new Map<string, AdminInstance>();
    for (const org of instances) map.set(org.id, org);
    return map;
  }, [instances]);

  const orgLabel = (organizationId?: string | null) => {
    if (!organizationId) return "—";
    const org = orgById.get(organizationId);
    if (!org) return organizationId.slice(0, 8) + "…";
    return (
      (org.name && org.name.trim()) ||
      (org.brandingName && org.brandingName.trim()) ||
      org.owner?.email ||
      organizationId.slice(0, 8) + "…"
    );
  };

  const ledgerPartnerOptions = useMemo(
    () =>
      partners.map((p) => ({
        value: p.id,
        label: p.legalName,
        description: p.publicCode,
        keywords: [p.legalName, p.email, p.publicCode, p.id].join(" "),
      })),
    [partners],
  );

  const filteredLedger = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return ledger.filter((row) => {
      if (ledgerPartnerFilter && row.partnerId !== ledgerPartnerFilter) return false;
      if (!q) return true;
      const partner = partnerById.get(row.partnerId);
      const customerName = orgLabel(row.customerOrganizationId);
      return [partner?.legalName, partner?.publicCode, customerName, row.entryType, row.sourceType, row.providerInvoiceId, row.earningPeriodYm]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [ledger, ledgerPartnerFilter, ledgerSearch, partnerById, orgById]);

  /** Prefer dedicated paid-payouts API; fall back to ledger if that route isn't available yet. */
  const paidPayouts = useMemo(() => {
    if (!paidPayoutsError) return paidPayoutsFromApi;

    return ledger
      .filter((row) => String(row.allocationStatus || "").toLowerCase() === "paid")
      .slice()
      .sort((a, b) => {
        const ta = a.paidAt ? new Date(a.paidAt).getTime() : 0;
        const tb = b.paidAt ? new Date(b.paidAt).getTime() : 0;
        return tb - ta;
      })
      .map((row) => {
        const partner = partnerById.get(row.partnerId);
        return {
          ...row,
          customerOrganizationName: orgLabel(row.customerOrganizationId),
          referralRegisteredAt: null,
          partner: partner
            ? {
                id: partner.id,
                legalName: partner.legalName,
                email: partner.email,
                publicCode: partner.publicCode,
                status: partner.status,
                payoutVerified: partner.payoutVerified,
                payoutHold: partner.payoutHold,
                bankDetailsJson: partner.bankDetailsJson || null,
              }
            : null,
        };
      });
  }, [paidPayoutsFromApi, paidPayoutsError, ledger, partnerById, orgById]);

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return audit;
    return audit.filter((a) => {
      const partner = a.partnerId ? partnerById.get(a.partnerId) : null;
      const friendly = auditActionLabel(a.action);
      return [friendly.title, friendly.detail, a.action, a.actorType, partner?.legalName, partner?.publicCode, a.entityType]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [audit, auditSearch, partnerById]);

  const selectOrganization = (id: string) => {
    setOrgId(id);
    const org = instances.find((o) => o.id === id);
    if (!org) return;
    const name =
      (org.name && org.name.trim()) ||
      (org.brandingName && org.brandingName.trim()) ||
      "";
    setLegalName(name);
    setEmail(org.owner?.email || "");
  };

  const toggle = useMutation({
    mutationFn: async (enabled: boolean) =>
      apiRequest("PUT", "/api/admin/partner-programme/status", { enabled }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/partner-programme/status"] });
      toast({ title: "Programme flag updated" });
    },
  });

  const createPartner = useMutation({
    mutationFn: async () =>
      (
        await apiRequest("POST", "/api/admin/partner-programme/partners", {
          organizationId: orgId,
          legalName,
          email,
        })
      ).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/partner-programme/partners"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/partner-programme/overview"] });
      toast({ title: "Partner created" });
      setOrgId("");
      setLegalName("");
      setEmail("");
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const setStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) =>
      apiRequest("POST", `/api/admin/partner-programme/partners/${id}/status`, { status }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/partner-programme/partners"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/partner-programme/overview"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/admin/partner-programme/partner-detail", vars.id],
      });
    },
  });

  const approvePayment = useMutation({
    mutationFn: async (id: string) =>
      (await apiRequest("POST", `/api/admin/partner-programme/ledger/${id}/approve`)).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/partner-programme/pending-payouts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/partner-programme/audit"] });
      toast({ title: "Approved", description: "A different admin can now pay it and mark it as paid." });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const markPaid = useMutation({
    mutationFn: async () => {
      if (!selectedPendingId) throw new Error("No commission selected");
      return (
        await apiRequest("POST", `/api/admin/partner-programme/ledger/${selectedPendingId}/mark-paid`, {
          proofUrl: payoutProofUrl || null,
          comment: payoutComment || null,
        })
      ).json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/partner-programme/pending-payouts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/partner-programme/paid-payouts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/partner-programme/ledger"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/partner-programme/overview"] });
      toast({ title: "Marked as paid" });
      setSelectedPendingId(null);
      setPayoutProofUrl("");
      setPayoutComment("");
      setPayoutSubTab("done");
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const acceptApplication = useMutation({
    mutationFn: async (input: { id: string; reviewNote?: string }) => {
      const res = await apiRequest(
        "POST",
        `/api/admin/partner-programme/applications/${input.id}/accept`,
        { reviewNote: input.reviewNote?.trim() || undefined },
      );
      return res.json();
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/partner-programme/applications"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/partner-programme/partners"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/partner-programme/overview"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/partner-programme/audit"] });
      toast({
        title: "Application accepted",
        description: "Partner created and the applicant has been emailed.",
      });
      if (selectedApplicationId === vars.id) {
        setSelectedApplicationId(null);
        setReviewNote("");
      }
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const rejectApplication = useMutation({
    mutationFn: async (input: { id: string; reviewNote?: string }) => {
      const res = await apiRequest(
        "POST",
        `/api/admin/partner-programme/applications/${input.id}/reject`,
        { reviewNote: input.reviewNote?.trim() || undefined },
      );
      return res.json();
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/partner-programme/applications"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/partner-programme/audit"] });
      toast({
        title: "Application rejected",
        description: "The applicant has been emailed.",
      });
      if (selectedApplicationId === vars.id) {
        setSelectedApplicationId(null);
        setReviewNote("");
      }
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const selectedPending = useMemo(
    () => pendingPayouts.find((r) => r.id === selectedPendingId) || null,
    [pendingPayouts, selectedPendingId],
  );

  const stats = [
    {
      label: "Partners",
      value: overview?.partnerCount ?? partners.length,
      icon: Users,
      tone: "text-sky-700 bg-sky-500/10",
    },
    {
      label: "Active",
      value: overview?.activePartners ?? partners.filter((p) => p.status === "active").length,
      icon: CheckCircle2,
      tone: "text-emerald-700 bg-emerald-500/10",
    },
    {
      label: "Ledger entries",
      value: overview?.ledgerEntries ?? ledger.length,
      icon: ScrollText,
      tone: "text-violet-700 bg-violet-500/10",
    },
    {
      label: "Gross commission",
      value: formatGbp(overview?.grossCommissionMinor),
      icon: PoundSterling,
      tone: "text-teal-700 bg-teal-500/10",
    },
  ];

  return (
    <div className={cn("space-y-6 min-w-0", pagePad)} data-testid="admin-partner-programme">
      <PageHeader
        icon={Handshake}
        title="Partner Programme"
        description="Enrol organisations, monitor commission, and run maker-checker payouts — all behind the programme feature flag."
        actions={
          <div className="flex items-center gap-3 surface-glass-row px-4 py-2">
            <div>
              <p className="text-xs text-muted-foreground">Programme</p>
              <p className="text-sm font-semibold">{status?.enabled ? "Enabled" : "Disabled"}</p>
            </div>
            <Switch
              id="pp-enabled"
              checked={!!status?.enabled}
              onCheckedChange={(on) => toggle.mutate(on)}
              data-testid="toggle-partner-programme"
            />
          </div>
        }
      />

      {!status?.enabled ? (
        <Card className="border-dashed">
          <CardHeader>
            <CardTitle>Feature flag off</CardTitle>
            <CardDescription>
              Enable Partner Programme to manage partners and commissions. Signup org trial is
              unrelated.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <Tabs defaultValue="overview" className="space-y-4">
          <TabsList>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="requests" className="gap-1.5">
              Requests
              {pendingApplicationCount > 0 ? (
                <Badge className="h-5 min-w-5 justify-center rounded-full px-1.5" variant="warning">
                  {pendingApplicationCount}
                </Badge>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="ledger">Commission Ledger</TabsTrigger>
            <TabsTrigger value="payouts">Payouts</TabsTrigger>
            <TabsTrigger value="audit">Audit Log</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {stats.map((s) => {
                const Icon = s.icon;
                return (
                  <Card key={s.label} className="overflow-hidden">
                    <CardContent className="pt-5">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-medium text-muted-foreground">
                            {s.label}
                          </p>
                          <p className="mt-1 text-2xl font-semibold tracking-tight">{s.value}</p>
                        </div>
                        <div className={cn("rounded-lg p-2", s.tone)}>
                          <Icon className="h-4 w-4" />
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            <div className="grid gap-5 xl:grid-cols-[minmax(0,22rem)_1fr]">
              <Card className="h-fit surface-glass-panel shadow-card">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <Plus className="h-4 w-4 text-teal-700" />
                    Add partner
                  </CardTitle>
                  <CardDescription>Link an existing organisation as a partner</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-1.5">
                    <Label>Organisation</Label>
                    <SearchableSelect
                      options={orgOptions}
                      value={orgId}
                      onValueChange={selectOrganization}
                      placeholder="Search organisations…"
                      searchPlaceholder="Search by name, email, or ID…"
                      emptyText="No available organisations"
                      data-testid="select-partner-organisation"
                    />
                    <p className="text-xs text-muted-foreground">
                      Already-enrolled partners are hidden from this list.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Legal name</Label>
                    <Input
                      value={legalName}
                      onChange={(e) => setLegalName(e.target.value)}
                      placeholder="Filled from organisation"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Email</Label>
                    <Input
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Owner email"
                    />
                  </div>
                  <Button
                    className="w-full"
                    onClick={() => createPartner.mutate()}
                    disabled={
                      createPartner.isPending || !orgId || !legalName.trim() || !email.trim()
                    }
                    data-testid="button-create-partner"
                  >
                    {createPartner.isPending ? "Creating…" : "Create partner"}
                  </Button>
                </CardContent>
              </Card>

              <Card className="surface-glass-panel shadow-card">
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <CardTitle className="text-lg">Partners</CardTitle>
                      <CardDescription>
                        {filteredPartners.length} shown
                        {partnerSearch ? ` · filtered from ${partners.length}` : ""}
                      </CardDescription>
                    </div>
                    <div className="relative w-full sm:w-64">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        className="pl-8"
                        placeholder="Search partners…"
                        value={partnerSearch}
                        onChange={(e) => setPartnerSearch(e.target.value)}
                      />
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pt-0">
                  <div className="overflow-x-auto rounded-xl border">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-muted/40">
                          <TableHead>Partner</TableHead>
                          <TableHead>Code</TableHead>
                          <TableHead>Type</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Payout</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredPartners.map((p) => (
                          <TableRow
                            key={p.id}
                            className="cursor-pointer hover:bg-muted/50"
                            onClick={() => setSelectedPartnerId(p.id)}
                          >
                            <TableCell>
                              <div className="min-w-[12rem]">
                                <p className="font-medium leading-tight">{p.legalName}</p>
                                <p className="text-xs text-muted-foreground mt-0.5">{p.email}</p>
                              </div>
                            </TableCell>
                            <TableCell>
                              <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
                                {p.publicCode}
                              </code>
                            </TableCell>
                            <TableCell className="capitalize text-sm">
                              {p.partnerType || "influencer"}
                            </TableCell>
                            <TableCell>{statusBadge(p.status)}</TableCell>
                            <TableCell>
                              {p.payoutVerified ? (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                                  <ShieldCheck className="h-3.5 w-3.5" />
                                  Verified
                                </span>
                              ) : (
                                <span className="text-xs text-muted-foreground">Unverified</span>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              <div
                                className="inline-flex gap-2"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {p.status === "active" ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="text-amber-800"
                                    onClick={() =>
                                      setStatus.mutate({ id: p.id, status: "suspended" })
                                    }
                                  >
                                    <PauseCircle className="mr-1 h-3.5 w-3.5" />
                                    Suspend
                                  </Button>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() =>
                                      setStatus.mutate({ id: p.id, status: "active" })
                                    }
                                  >
                                    Reactivate
                                  </Button>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                        {!filteredPartners.length ? (
                          <TableRow>
                            <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                              {partners.length
                                ? "No partners match your search."
                                : "No partners yet — enrol an organisation to get started."}
                            </TableCell>
                          </TableRow>
                        ) : null}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="requests" className="space-y-4">
            <Card className="surface-glass-panel shadow-card">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-lg">
                      <Inbox className="h-4 w-4 text-teal-700" />
                      Partner applications
                    </CardTitle>
                    <CardDescription>
                      Organisations that applied from Settings → Partner Programme. Accept or reject
                      from the row, or click the row to review organisation details first.
                    </CardDescription>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant={applicationFilter === "pending" ? "default" : "outline"}
                      onClick={() => setApplicationFilter("pending")}
                    >
                      Pending
                    </Button>
                    <Button
                      size="sm"
                      variant={applicationFilter === "all" ? "default" : "outline"}
                      onClick={() => setApplicationFilter("all")}
                    >
                      All
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                <div className="overflow-x-auto rounded-xl border">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40">
                        <TableHead>Organisation</TableHead>
                        <TableHead>Applicant</TableHead>
                        <TableHead>Submitted</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {applicationsLoading ? (
                        <TableRow>
                          <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                            <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                          </TableCell>
                        </TableRow>
                      ) : visibleApplications.length ? (
                        visibleApplications.map((app) => {
                          const orgName =
                            app.organization?.name ||
                            app.organization?.brandingName ||
                            app.legalName;
                          const applicantName = [app.applicant?.firstName, app.applicant?.lastName]
                            .filter(Boolean)
                            .join(" ")
                            .trim();
                          const rowBusy =
                            (acceptApplication.isPending &&
                              acceptApplication.variables?.id === app.id) ||
                            (rejectApplication.isPending &&
                              rejectApplication.variables?.id === app.id);
                          return (
                            <TableRow
                              key={app.id}
                              className="cursor-pointer hover:bg-muted/50"
                              onClick={() => {
                                setSelectedApplicationId(app.id);
                                setReviewNote(app.reviewNote || "");
                              }}
                            >
                              <TableCell>
                                <div className="min-w-[12rem]">
                                  <p className="font-medium leading-tight">{orgName}</p>
                                  <p className="text-xs text-muted-foreground mt-0.5">
                                    {app.contactEmail}
                                  </p>
                                </div>
                              </TableCell>
                              <TableCell className="text-sm">
                                {applicantName || app.applicant?.email || "—"}
                              </TableCell>
                              <TableCell className="text-sm text-muted-foreground">
                                {app.createdAt
                                  ? new Date(app.createdAt).toLocaleString("en-GB", DATE_TIME)
                                  : "—"}
                              </TableCell>
                              <TableCell>
                                {app.status === "pending" ? (
                                  <Badge className="bg-amber-500/15 text-amber-900 border-amber-500/25 hover:bg-amber-500/15">
                                    Pending
                                  </Badge>
                                ) : app.status === "accepted" ? (
                                  <Badge className="bg-emerald-600/15 text-emerald-800 border-emerald-600/20 hover:bg-emerald-600/15">
                                    Accepted
                                  </Badge>
                                ) : (
                                  <Badge className="bg-rose-600/15 text-rose-800 border-rose-600/20 hover:bg-rose-600/15 capitalize">
                                    {app.status}
                                  </Badge>
                                )}
                              </TableCell>
                              <TableCell className="text-right">
                                {app.status === "pending" ? (
                                  <div
                                    className="flex justify-end gap-2"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <Button
                                      size="sm"
                                      
                                      disabled={
                                        rowBusy ||
                                        acceptApplication.isPending ||
                                        rejectApplication.isPending
                                      }
                                      onClick={() => acceptApplication.mutate({ id: app.id })}
                                      data-testid={`accept-application-${app.id}`}
                                    >
                                      {acceptApplication.isPending &&
                                      acceptApplication.variables?.id === app.id ? (
                                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                      ) : (
                                        <Check className="mr-1.5 h-3.5 w-3.5" />
                                      )}
                                      Accept
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="destructive"
                                      disabled={
                                        rowBusy ||
                                        acceptApplication.isPending ||
                                        rejectApplication.isPending
                                      }
                                      onClick={() => rejectApplication.mutate({ id: app.id })}
                                      data-testid={`reject-application-${app.id}`}
                                    >
                                      {rejectApplication.isPending &&
                                      rejectApplication.variables?.id === app.id ? (
                                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                      ) : (
                                        <X className="mr-1.5 h-3.5 w-3.5" />
                                      )}
                                      Reject
                                    </Button>
                                  </div>
                                ) : (
                                  <span className="text-xs text-muted-foreground">—</span>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })
                      ) : (
                        <TableRow>
                          <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                            {applicationFilter === "pending"
                              ? "No pending applications."
                              : "No applications yet."}
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="ledger" className="space-y-4">
            <div className="rounded-2xl border bg-muted/30 p-4 md:p-5">
              <h2 className="text-lg font-semibold tracking-tight">Who earned commission?</h2>
              <p className="mt-1 text-sm text-muted-foreground max-w-3xl">
                Read each row left to right: a <strong>customer</strong> paid for Inspect360 → a{" "}
                <strong>partner</strong> earned a share → that share is either waiting to be paid out
                or already in a payout batch.
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-3 text-xs text-muted-foreground">
                <div className="rounded-lg border bg-background px-3 py-2">
                  <span className="font-medium text-foreground">Customer paid</span>
                  <p className="mt-0.5">The organisation that bought a licence.</p>
                </div>
                <div className="rounded-lg border bg-background px-3 py-2">
                  <span className="font-medium text-foreground">Partner earns</span>
                  <p className="mt-0.5">Usually ~20% of that eligible payment.</p>
                </div>
                <div className="rounded-lg border bg-background px-3 py-2">
                  <span className="font-medium text-foreground">Payout status</span>
                  <p className="mt-0.5">Awaiting payout = not paid to the partner yet.</p>
                </div>
              </div>
            </div>

            <Card className="surface-glass-panel shadow-card">
              <CardHeader className="space-y-3 pb-3">
                <div className="flex flex-wrap gap-3">
                  <div className="w-full sm:w-64 space-y-1">
                    <Label className="text-xs text-muted-foreground">Show partner</Label>
                    <SearchableSelect
                      options={ledgerPartnerOptions}
                      value={ledgerPartnerFilter}
                      onValueChange={setLedgerPartnerFilter}
                      allowNone
                      noneValue=""
                      noneLabel="All partners"
                      placeholder="All partners"
                      searchPlaceholder="Search partners…"
                      data-testid="filter-ledger-partner"
                    />
                  </div>
                  <div className="relative w-full sm:w-72 space-y-1">
                    <Label className="text-xs text-muted-foreground">Search</Label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        className="pl-8"
                        placeholder="Customer or partner name…"
                        value={ledgerSearch}
                        onChange={(e) => setLedgerSearch(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                <div className="space-y-3 md:hidden">
                  {filteredLedger.slice(0, 80).map((row) => {
                    const partner = partnerById.get(row.partnerId);
                    const entry = entryTypeLabel(row.entryType);
                    const alloc = allocationLabel(row.allocationStatus);
                    return (
                      <div key={row.id} className="rounded-xl border p-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs text-muted-foreground">Partner earns</p>
                            <p className="font-semibold">{partner?.legalName || "Unknown partner"}</p>
                            {partner?.publicCode ? (
                              <p className="text-xs text-muted-foreground">Code {partner.publicCode}</p>
                            ) : null}
                          </div>
                          <p className="text-base font-semibold text-teal-800">
                            {formatGbp(row.commissionMinor)}
                          </p>
                        </div>
                        <div className="rounded-lg bg-muted/50 px-3 py-2 text-sm">
                          <span className="text-muted-foreground">from customer </span>
                          <span className="font-medium">{orgLabel(row.customerOrganizationId)}</span>
                        </div>
                        <div className="flex flex-wrap gap-2 text-xs">
                          <Badge variant="outline">{formatPeriodYm(row.earningPeriodYm)}</Badge>
                          <Badge variant="outline" className={entry.className}>
                            {entry.label}
                          </Badge>
                          <Badge variant="outline">{sourceLabel(row.sourceType)}</Badge>
                          <Badge variant="outline" className={alloc.className}>
                            {alloc.label}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Eligible payment: {formatGbp(row.eligibleAmountMinor)}
                        </p>
                      </div>
                    );
                  })}
                  {!filteredLedger.length ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                      {ledger.length ? "No matches for your filters." : "No commission yet."}
                    </p>
                  ) : null}
                </div>

                <div className="hidden md:block overflow-x-auto rounded-xl border">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40 hover:bg-muted/40">
                        <TableHead className="min-w-[10rem]">Partner earns</TableHead>
                        <TableHead className="min-w-[10rem]">Customer paid</TableHead>
                        <TableHead>How referred</TableHead>
                        <TableHead>Month</TableHead>
                        <TableHead>What happened</TableHead>
                        <TableHead>Eligible payment</TableHead>
                        <TableHead>Partner share</TableHead>
                        <TableHead>Payout</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredLedger.slice(0, 150).map((row) => {
                        const partner = partnerById.get(row.partnerId);
                        const entry = entryTypeLabel(row.entryType);
                        const alloc = allocationLabel(row.allocationStatus);
                        return (
                          <TableRow key={row.id}>
                            <TableCell>
                              <p className="font-medium leading-snug">
                                {partner?.legalName || "Unknown partner"}
                              </p>
                              {partner?.publicCode ? (
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                  Code {partner.publicCode}
                                </p>
                              ) : null}
                            </TableCell>
                            <TableCell>
                              <p className="font-medium leading-snug">
                                {orgLabel(row.customerOrganizationId)}
                              </p>
                            </TableCell>
                            <TableCell className="text-sm">{sourceLabel(row.sourceType)}</TableCell>
                            <TableCell className="whitespace-nowrap font-medium">
                              {formatPeriodYm(row.earningPeriodYm)}
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className={cn("border", entry.className)}>
                                {entry.label}
                              </Badge>
                            </TableCell>
                            <TableCell>{formatGbp(row.eligibleAmountMinor)}</TableCell>
                            <TableCell className="font-semibold text-teal-800">
                              {formatGbp(row.commissionMinor)}
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className={cn("border", alloc.className)}>
                                {alloc.label}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                      {!filteredLedger.length ? (
                        <TableRow>
                          <TableCell colSpan={8} className="h-24 text-center text-muted-foreground">
                            {ledger.length
                              ? "No matches for your filters."
                              : "No commission yet — it appears after a referred customer pays."}
                          </TableCell>
                        </TableRow>
                      ) : null}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="payouts" className="space-y-4">
            <Tabs
              value={payoutSubTab}
              onValueChange={(v) => setPayoutSubTab(v === "done" ? "done" : "pending")}
            >
              <TabsList className="mb-3 h-auto flex-wrap">
                <TabsTrigger value="pending" className="gap-2">
                  Pending payment
                  <Badge variant="secondary" className="ml-0.5">
                    {pendingPayouts.length}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="done" className="gap-2">
                  Done
                  <Badge variant="secondary" className="ml-0.5">
                    {paidPayouts.length}
                  </Badge>
                </TabsTrigger>
              </TabsList>

              <TabsContent value="pending" className="mt-0 space-y-4">
                <Card className="surface-glass-panel shadow-card">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-lg">Awaiting payout</CardTitle>
                    <CardDescription>
                      One admin approves a commission. A different admin pays it and marks it as paid
                      {pendingLoading ? " · loading…" : ""}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <div className="overflow-x-auto rounded-xl border">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-muted/40">
                            <TableHead>Partner to pay</TableHead>
                            <TableHead>Who was referred</TableHead>
                            <TableHead>Period</TableHead>
                            <TableHead>Commission</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead>Bank</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {pendingLoading ? (
                            <TableRow>
                              <TableCell
                                colSpan={6}
                                className="h-24 text-center text-muted-foreground"
                              >
                                <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                              </TableCell>
                            </TableRow>
                          ) : pendingPayouts.length ? (
                            pendingPayouts.map((row) => {
                              const alloc =
                                row.allocationStatus === "open" && row.payoutApprovedByAdminId
                                  ? { label: "Approved", className: "bg-sky-500/15 text-sky-900 border-sky-500/25" }
                                  : allocationLabel(row.allocationStatus);
                              return (
                                <TableRow
                                  key={row.id}
                                  className="cursor-pointer hover:bg-muted/50"
                                  data-testid={`row-pending-${row.id}`}
                                  onClick={() => {
                                    setSelectedPendingId(row.id);
                                    setPayoutProofUrl("");
                                    setPayoutComment("");
                                  }}
                                >
                                  <TableCell>
                                    <p className="font-medium leading-snug">
                                      {row.partner?.legalName || "Unknown"}
                                    </p>
                                    <p className="text-xs text-muted-foreground mt-0.5">
                                      {row.partner?.email || "—"}
                                      {row.partner?.publicCode
                                        ? ` · ${row.partner.publicCode}`
                                        : ""}
                                    </p>
                                  </TableCell>
                                  <TableCell>
                                    <ReferredCustomerCell row={row} fallbackOrgLabel={orgLabel} />
                                  </TableCell>
                                  <TableCell className="whitespace-nowrap">
                                    <p className="font-medium">
                                      {formatPeriodYm(row.earningPeriodYm)}
                                    </p>
                                    {row.payoutDueYm ? (
                                      <p className="text-xs text-muted-foreground">
                                        Due {formatPeriodYm(row.payoutDueYm)}
                                      </p>
                                    ) : null}
                                  </TableCell>
                                  <TableCell className="font-semibold text-teal-800">
                                    {formatGbp(row.commissionMinor)}
                                  </TableCell>
                                  <TableCell>
                                    <Badge
                                      variant="outline"
                                      className={cn("border", alloc.className)}
                                    >
                                      {alloc.label}
                                    </Badge>
                                  </TableCell>
                                  <TableCell className="text-xs text-muted-foreground max-w-[12rem]">
                                    {row.partner?.bankDetailsJson?.accountName ? (
                                      <span>
                                        {row.partner.bankDetailsJson.accountName}
                                        <br />
                                        ••••{row.partner.bankDetailsJson.accountLast4 || ""}
                                      </span>
                                    ) : (
                                      "No bank details"
                                    )}
                                  </TableCell>
                                </TableRow>
                              );
                            })
                          ) : (
                            <TableRow>
                              <TableCell
                                colSpan={6}
                                className="h-24 text-center text-muted-foreground"
                              >
                                No pending commissions — nothing to pay right now.
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="done" className="mt-0 space-y-4">
                <Card className="surface-glass-panel shadow-card">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-lg">Paid commissions</CardTitle>
                    <CardDescription>
                      Completed payouts with payment notes and proof the partner can see
                      {paidLoading ? " · loading…" : ""}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <div className="overflow-x-auto rounded-xl border">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-muted/40">
                            <TableHead>Partner paid</TableHead>
                            <TableHead>Who was referred</TableHead>
                            <TableHead>Period</TableHead>
                            <TableHead>Commission</TableHead>
                            <TableHead>Paid</TableHead>
                            <TableHead>Note / proof</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {paidLoading ? (
                            <TableRow>
                              <TableCell
                                colSpan={6}
                                className="h-24 text-center text-muted-foreground"
                              >
                                <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                              </TableCell>
                            </TableRow>
                          ) : paidPayouts.length ? (
                            paidPayouts.map((row) => (
                              <TableRow key={row.id}>
                                <TableCell>
                                  <p className="font-medium leading-snug">
                                    {row.partner?.legalName || "Unknown"}
                                  </p>
                                  <p className="text-xs text-muted-foreground mt-0.5">
                                    {row.partner?.email || "—"}
                                  </p>
                                </TableCell>
                                <TableCell>
                                  <ReferredCustomerCell row={row} fallbackOrgLabel={orgLabel} />
                                </TableCell>
                                <TableCell className="whitespace-nowrap font-medium">
                                  {formatPeriodYm(row.earningPeriodYm)}
                                </TableCell>
                                <TableCell className="font-semibold text-teal-800">
                                  {formatGbp(row.commissionMinor)}
                                </TableCell>
                                <TableCell className="text-sm whitespace-nowrap">
                                  {row.paidAt
                                    ? new Date(row.paidAt).toLocaleString("en-GB", DATE_TIME)
                                    : "—"}
                                </TableCell>
                                <TableCell className="text-sm max-w-[16rem]">
                                  <div className="space-y-1">
                                    {row.payoutComment ? (
                                      <p className="text-muted-foreground leading-snug">
                                        {row.payoutComment}
                                      </p>
                                    ) : (
                                      <p className="text-muted-foreground">No comment</p>
                                    )}
                                    {row.payoutProofUrl ? (
                                      <a
                                        className="text-primary underline text-xs"
                                        href={row.payoutProofUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                      >
                                        View proof
                                      </a>
                                    ) : null}
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))
                          ) : (
                            <TableRow>
                              <TableCell
                                colSpan={6}
                                className="h-24 text-center text-muted-foreground"
                              >
                                No paid commissions yet.
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </TabsContent>

          <TabsContent value="audit" className="space-y-4">
            <div className="rounded-2xl border bg-muted/30 p-4 md:p-5">
              <div className="flex items-start gap-3">
                <div className="rounded-lg bg-indigo-500/10 p-2 text-indigo-800">
                  <History className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold tracking-tight">Activity history</h2>
                  <p className="mt-1 text-sm text-muted-foreground max-w-3xl">
                    A simple timeline of important Partner Programme changes — who did what, and
                    which partner it affected.
                  </p>
                </div>
              </div>
            </div>

            <Card className="surface-glass-panel shadow-card">
              <CardHeader className="space-y-3 pb-3">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <CardTitle className="text-lg">Audit log</CardTitle>
                    <CardDescription>
                      {filteredAudit.length} event{filteredAudit.length === 1 ? "" : "s"}
                      {auditSearch ? ` matching “${auditSearch}”` : " shown"}
                    </CardDescription>
                  </div>
                  <div className="relative w-full sm:w-72">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      className="pl-8"
                      placeholder="Search activity or partner…"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                    />
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-0 space-y-3">
                <div className="space-y-3 md:hidden">
                  {filteredAudit.slice(0, 80).map((a) => {
                    const friendly = auditActionLabel(a.action);
                    const actor = actorLabel(a.actorType);
                    const ActorIcon = actor.icon;
                    const partner = a.partnerId ? partnerById.get(a.partnerId) : null;
                    return (
                      <div key={a.id} className="rounded-xl border p-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold leading-snug">{friendly.title}</p>
                            <p className="mt-0.5 text-xs text-muted-foreground">{friendly.detail}</p>
                          </div>
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
                              actor.className,
                            )}
                          >
                            <ActorIcon className="h-3 w-3" />
                            {actor.label}
                          </span>
                        </div>
                        {partner ? (
                          <div className="rounded-lg bg-muted/50 px-3 py-2 text-sm">
                            <span className="text-muted-foreground">Partner </span>
                            <span className="font-medium">{partner.legalName}</span>
                            {partner.publicCode ? (
                              <span className="text-xs text-muted-foreground"> · {partner.publicCode}</span>
                            ) : null}
                          </div>
                        ) : null}
                        <p className="text-xs text-muted-foreground">{formatAuditWhen(a.createdAt)}</p>
                      </div>
                    );
                  })}
                  {!filteredAudit.length ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                      {audit.length ? "No matches for your search." : "No activity yet."}
                    </p>
                  ) : null}
                </div>

                <div className="hidden md:block overflow-x-auto rounded-xl border">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40 hover:bg-muted/40">
                        <TableHead className="w-[12rem]">When</TableHead>
                        <TableHead>What happened</TableHead>
                        <TableHead>Partner</TableHead>
                        <TableHead>Who</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredAudit.slice(0, 100).map((a) => {
                        const friendly = auditActionLabel(a.action);
                        const actor = actorLabel(a.actorType);
                        const ActorIcon = actor.icon;
                        const partner = a.partnerId ? partnerById.get(a.partnerId) : null;
                        return (
                          <TableRow key={a.id}>
                            <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                              {formatAuditWhen(a.createdAt)}
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="outline" className={cn("border", friendly.tone)}>
                                  {friendly.title}
                                </Badge>
                              </div>
                              <p className="mt-1 text-xs text-muted-foreground">{friendly.detail}</p>
                            </TableCell>
                            <TableCell>
                              {partner ? (
                                <div>
                                  <p className="font-medium leading-snug">{partner.legalName}</p>
                                  {partner.publicCode ? (
                                    <p className="text-xs text-muted-foreground">
                                      Code {partner.publicCode}
                                    </p>
                                  ) : null}
                                </div>
                              ) : (
                                <span className="text-sm text-muted-foreground">Programme-wide</span>
                              )}
                            </TableCell>
                            <TableCell>
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
                                  actor.className,
                                )}
                              >
                                <ActorIcon className="h-3.5 w-3.5" />
                                {actor.label}
                              </span>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                      {!filteredAudit.length ? (
                        <TableRow>
                          <TableCell colSpan={4} className="h-24 text-center text-muted-foreground">
                            {audit.length
                              ? "No matches for your search."
                              : "No activity yet — actions appear here as the programme is used."}
                          </TableCell>
                        </TableRow>
                      ) : null}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      )}

      <Sheet
        open={!!selectedApplicationId}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedApplicationId(null);
            setReviewNote("");
          }
        }}
      >
        <SheetContent className="w-[min(92vw,36rem)] sm:max-w-xl overflow-y-auto">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-teal-700" />
              {selectedApplication?.organization?.name ||
                selectedApplication?.legalName ||
                "Application"}
            </SheetTitle>
            <SheetDescription>
              Review the organisation and accept or reject this Partner Programme request.
            </SheetDescription>
          </SheetHeader>

          {selectedApplication ? (
            <div className="mt-4 space-y-5">
              <div className="rounded-lg border p-3 space-y-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Status</span>
                  <Badge
                    className={
                      selectedApplication.status === "pending"
                        ? "bg-amber-500/15 text-amber-900 border-amber-500/25"
                        : selectedApplication.status === "accepted"
                          ? "bg-emerald-600/15 text-emerald-800 border-emerald-600/20"
                          : "bg-rose-600/15 text-rose-800 border-rose-600/20"
                    }
                  >
                    {selectedApplication.status}
                  </Badge>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Legal name</span>
                  <span className="font-medium text-right">{selectedApplication.legalName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Contact email</span>
                  <span className="font-medium break-all text-right">
                    {selectedApplication.contactEmail}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Applicant</span>
                  <span className="font-medium text-right">
                    {[selectedApplication.applicant?.firstName, selectedApplication.applicant?.lastName]
                      .filter(Boolean)
                      .join(" ")
                      .trim() ||
                      selectedApplication.applicant?.email ||
                      "—"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Submitted</span>
                  <span>
                    {selectedApplication.createdAt
                      ? new Date(selectedApplication.createdAt).toLocaleString("en-GB", DATE_TIME)
                      : "—"}
                  </span>
                </div>
                {selectedApplication.message ? (
                  <div className="pt-2 border-t">
                    <p className="text-xs text-muted-foreground mb-1">Applicant message</p>
                    <p className="text-sm whitespace-pre-wrap">{selectedApplication.message}</p>
                  </div>
                ) : null}
              </div>

              <div>
                <h3 className="font-semibold text-sm mb-2">Organisation detail</h3>
                <div className="rounded-lg border p-3 space-y-2 text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Name</span>
                    <span className="font-medium text-right">
                      {applicationOrgDetail?.name ||
                        selectedApplication.organization?.name ||
                        "—"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Branding</span>
                    <span className="font-medium text-right">
                      {applicationOrgDetail?.brandingName ||
                        selectedApplication.organization?.brandingName ||
                        "—"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Subscription</span>
                    <span className="capitalize font-medium">
                      {applicationOrgDetail?.subscriptionStatus ||
                        selectedApplication.organization?.subscriptionStatus ||
                        "—"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Country / currency</span>
                    <span className="font-medium">
                      {(applicationOrgDetail?.countryCode ||
                        selectedApplication.organization?.countryCode ||
                        "—") +
                        " · " +
                        (applicationOrgDetail?.preferredCurrency ||
                          selectedApplication.organization?.preferredCurrency ||
                          "—")}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Org ID</span>
                    <code className="text-xs break-all text-right">
                      {selectedApplication.organizationId}
                    </code>
                  </div>
                  <div className="pt-1">
                    <Link href="/admin/dashboard" className="text-sm text-primary underline">
                      Open Admin Dashboard to manage this organisation
                    </Link>
                  </div>
                </div>
              </div>

              {selectedApplication.status === "pending" ? (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="application-review-note">Note to applicant (optional)</Label>
                    <Textarea
                      id="application-review-note"
                      rows={3}
                      value={reviewNote}
                      onChange={(e) => setReviewNote(e.target.value)}
                      placeholder="Included in the accept/reject email…"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      
                      onClick={() =>
                        selectedApplicationId &&
                        acceptApplication.mutate({
                          id: selectedApplicationId,
                          reviewNote,
                        })
                      }
                      disabled={acceptApplication.isPending || rejectApplication.isPending}
                    >
                      <Check className="mr-1.5 h-4 w-4" />
                      {acceptApplication.isPending ? "Accepting…" : "Accept"}
                    </Button>
                    <Button
                      variant="destructive"
                      onClick={() =>
                        selectedApplicationId &&
                        rejectApplication.mutate({
                          id: selectedApplicationId,
                          reviewNote,
                        })
                      }
                      disabled={acceptApplication.isPending || rejectApplication.isPending}
                    >
                      <X className="mr-1.5 h-4 w-4" />
                      {rejectApplication.isPending ? "Rejecting…" : "Reject"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                  This application was already {selectedApplication.status}
                  {selectedApplication.reviewedAt
                    ? ` on ${new Date(selectedApplication.reviewedAt).toLocaleString("en-GB", DATE_TIME)}`
                    : ""}
                  {selectedApplication.reviewNote ? `. Note: ${selectedApplication.reviewNote}` : "."}
                </div>
              )}
            </div>
          ) : null}
        </SheetContent>
      </Sheet>

      <Sheet
        open={!!selectedPartnerId}
        onOpenChange={(open) => {
          if (!open) setSelectedPartnerId(null);
        }}
      >
        <SheetContent className="w-[min(92vw,36rem)] sm:max-w-xl overflow-y-auto">
          <SheetHeader>
            <SheetTitle>
              {partnerDetail?.partner?.legalName ||
                partnerById.get(selectedPartnerId || "")?.legalName ||
                "Partner"}
            </SheetTitle>
            <SheetDescription>
              Partner details, bank info, payouts owed/paid, and referrals
            </SheetDescription>
          </SheetHeader>

          {partnerDetailLoading ? (
            <div className="mt-8 flex justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : partnerDetailError ? (
            <p className="mt-6 text-sm text-destructive">
              {(partnerDetailErr as Error)?.message || "Failed to load partner details."}
            </p>
          ) : partnerDetail?.partner ? (
            <div className="mt-4 space-y-5">
              <div className="rounded-lg border p-3 space-y-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Status</span>
                  {statusBadge(partnerDetail.partner.status)}
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Type</span>
                  <span className="capitalize font-medium">
                    {partnerDetail.partner.partnerType || "influencer"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Email</span>
                  <span className="font-medium break-all text-right">
                    {partnerDetail.partner.email}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Referral code</span>
                  <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
                    {partnerDetail.partner.publicCode}
                  </code>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Organisation</span>
                  <span className="font-medium text-right">
                    {orgLabel(partnerDetail.partner.organizationId)}
                  </span>
                </div>
                <div className="pt-1">
                  <p className="text-xs text-muted-foreground mb-1">Referral link</p>
                  <p className="text-xs break-all font-mono bg-muted/50 rounded px-2 py-1.5">
                    {typeof window !== "undefined"
                      ? `${window.location.origin}/register?ref=${partnerDetail.partner.publicCode}`
                      : `/register?ref=${partnerDetail.partner.publicCode}`}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="font-semibold text-sm mb-2">Bank details</h3>
                <div className="rounded-lg border p-3 space-y-2 text-sm">
                  {partnerDetail.partner.bankDetailsJson ? (
                    <>
                      <div className="flex justify-between gap-2">
                        <span className="text-muted-foreground">Account name</span>
                        <span className="font-medium">
                          {partnerDetail.partner.bankDetailsJson.accountName || "—"}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-muted-foreground">Account</span>
                        <span className="font-mono text-xs">
                          ••••{partnerDetail.partner.bankDetailsJson.accountLast4 || "————"}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-muted-foreground">Sort code</span>
                        <span className="font-mono text-xs">
                          ••••{partnerDetail.partner.bankDetailsJson.sortCodeLast4 || "————"}
                        </span>
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">No bank details on file yet.</p>
                  )}
                  <div className="flex justify-between gap-2 pt-1 border-t">
                    <span className="text-muted-foreground">Payout verified</span>
                    <span className="font-medium">
                      {partnerDetail.partner.payoutVerified ? "Yes" : "No"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Hold</span>
                    <span className="font-medium">
                      {partnerDetail.partner.payoutHold ? "Yes" : "No"}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <h3 className="font-semibold text-sm mb-2">Payments</h3>
                <div className="rounded-lg border p-3 space-y-2 text-sm mb-3">
                  <div className="flex justify-between">
                    <span>Owed (unpaid ledger)</span>
                    <b>{formatGbp(partnerDetail.stats?.accruedUnpaidMinor)}</b>
                  </div>
                  <div className="flex justify-between">
                    <span>In payout batches</span>
                    <b>{formatGbp(partnerDetail.stats?.owedInPayoutsMinor)}</b>
                  </div>
                  <div className="flex justify-between">
                    <span>Already paid</span>
                    <b>{formatGbp(partnerDetail.stats?.paidOutMinor)}</b>
                  </div>
                  <div className="flex justify-between">
                    <span>Lifetime earned</span>
                    <b>{formatGbp(partnerDetail.stats?.lifetimeEarnedMinor)}</b>
                  </div>
                </div>
                <div className="space-y-1 max-h-48 overflow-auto">
                  {(partnerDetail.payouts || []).length ? (
                    (partnerDetail.payouts || []).map((item: any) => (
                      <div
                        key={item.id}
                        className="flex justify-between text-xs border-b py-1.5 gap-2"
                      >
                        <span>
                          {item.paidAt
                            ? String(item.paidAt).slice(0, 10)
                            : String(item.createdAt || "").slice(0, 10)}{" "}
                          · {item.paymentStatus || "—"}
                        </span>
                        <b>{formatGbp(item.netCommissionMinor)}</b>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-muted-foreground">No payout batch history yet.</p>
                  )}
                </div>
                {(partnerDetail.ledger || []).length ? (
                  <div className="mt-3">
                    <p className="text-xs font-medium text-muted-foreground mb-1">Recent ledger</p>
                    <div className="space-y-1 max-h-40 overflow-auto">
                      {(partnerDetail.ledger || []).slice(0, 20).map((row: any) => (
                        <div
                          key={row.id}
                          className="flex justify-between text-xs border-b py-1.5 gap-2"
                        >
                          <span>
                            {row.earningPeriodYm} · {row.entryType} ·{" "}
                            {allocationLabel(row.allocationStatus).label}
                          </span>
                          <b>{formatGbp(row.commissionMinor)}</b>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>

              <div>
                <h3 className="font-semibold text-sm mb-2">
                  Referrals ({partnerDetail.stats?.referralCount ?? 0})
                </h3>
                <div className="space-y-1 max-h-56 overflow-auto">
                  {(partnerDetail.referrals || []).length ? (
                    (partnerDetail.referrals || []).map((r: any) => (
                      <div
                        key={r.customerOrganizationId}
                        className="rounded-lg border px-3 py-2 text-sm"
                      >
                        <p className="font-medium">{orgLabel(r.customerOrganizationId)}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {r.eligibilityStatus}
                          {r.registeredAt
                            ? ` · ${new Date(r.registeredAt).toLocaleDateString("en-GB", SHORT_DATE)}`
                            : ""}
                          {r.sourceCode ? ` · code ${r.sourceCode}` : ""}
                        </p>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-muted-foreground">No referrals yet.</p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {partnerDetail.partner.status === "active" ? (
                  <Button
                    variant="outline"
                    className="text-amber-800"
                    onClick={() =>
                      setStatus.mutate(
                        { id: partnerDetail.partner.id, status: "suspended" },
                        { onSuccess: () => setSelectedPartnerId(null) },
                      )
                    }
                  >
                    <PauseCircle className="mr-1 h-3.5 w-3.5" />
                    Suspend
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    onClick={() =>
                      setStatus.mutate({
                        id: partnerDetail.partner.id,
                        status: "active",
                      })
                    }
                  >
                    Reactivate
                  </Button>
                )}
                {!partnerDetail.partner.payoutVerified ? (
                  <Button
                    variant="outline"
                    onClick={async () => {
                      try {
                        await apiRequest(
                          "POST",
                          `/api/admin/partner-programme/partners/${partnerDetail.partner.id}/verify-payout`,
                        );
                        queryClient.invalidateQueries({
                          queryKey: [
                            "/api/admin/partner-programme/partner-detail",
                            selectedPartnerId,
                          ],
                        });
                        queryClient.invalidateQueries({
                          queryKey: ["/api/admin/partner-programme/partners"],
                        });
                        toast({ title: "Payout verified" });
                      } catch (e: any) {
                        toast({
                          title: "Verify failed",
                          description: e.message,
                          variant: "destructive",
                        });
                      }
                    }}
                  >
                    <ShieldCheck className="mr-1 h-3.5 w-3.5" />
                    Verify payout
                  </Button>
                ) : null}
              </div>
            </div>
          ) : selectedPartnerId ? (
            <p className="mt-6 text-sm text-muted-foreground">Partner not found.</p>
          ) : null}
        </SheetContent>
      </Sheet>


      <Sheet
        open={!!selectedPendingId}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedPendingId(null);
            setPayoutProofUrl("");
            setPayoutComment("");
          }
        }}
      >
        <SheetContent className="w-[min(92vw,36rem)] sm:max-w-xl overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Pay commission</SheetTitle>
            <SheetDescription>
              {selectedPending?.partner?.legalName || "Partner"} ·{" "}
              {selectedPending ? formatGbp(selectedPending.commissionMinor) : ""}
            </SheetDescription>
          </SheetHeader>

          {selectedPending ? (
            <div className="mt-4 space-y-4">
              <div className="rounded-lg border p-3 space-y-3 text-sm">
                <ReferredCustomerCell row={selectedPending} fallbackOrgLabel={orgLabel} />
                <div className="border-t pt-2 space-y-2">
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Period</span>
                    <span className="font-medium">
                      {formatPeriodYm(selectedPending.earningPeriodYm)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Type</span>
                    <span className="capitalize font-medium">{selectedPending.entryType}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Amount</span>
                    <span className="font-semibold text-teal-800">
                      {formatGbp(selectedPending.commissionMinor)}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <h3 className="font-semibold text-sm mb-2">Pay to this bank account</h3>
                <div className="rounded-lg border p-3 space-y-2 text-sm">
                  {selectedPending.partner?.bankDetailsJson ? (
                    <>
                      <div className="flex justify-between gap-2">
                        <span className="text-muted-foreground">Account name</span>
                        <span className="font-medium">
                          {selectedPending.partner.bankDetailsJson.accountName || "—"}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-muted-foreground">Account</span>
                        <span className="font-mono text-xs">
                          ••••{selectedPending.partner.bankDetailsJson.accountLast4 || "————"}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-muted-foreground">Sort code</span>
                        <span className="font-mono text-xs">
                          ••••{selectedPending.partner.bankDetailsJson.sortCodeLast4 || "————"}
                        </span>
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Partner has not saved bank details yet.
                    </p>
                  )}
                </div>
              </div>

              {!selectedPending.payoutApprovedByAdminId ? (
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">
                    Check the amount and bank details. After you approve, a different admin pays it and marks it as paid.
                  </p>
                  <Button
                    className="w-full"
                    onClick={() => approvePayment.mutate(selectedPending.id)}
                    disabled={approvePayment.isPending}
                    data-testid="button-approve-commission"
                  >
                    {approvePayment.isPending ? "Saving…" : "Approve for payment"}
                  </Button>
                </div>
              ) : selectedPending.payoutApprovedByAdminId === me?.id ? (
                <p className="rounded-lg border p-3 text-sm" data-testid="text-needs-second-admin">
                  You approved this. A different admin must pay it and mark it as paid.
                </p>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">
                    Approved by {selectedPending.payoutApprovedByName || "another admin"}. Pay the partner, then mark it as paid.
                  </p>
                  <div className="space-y-2">
                    <Label>Proof (optional)</Label>
                    {payoutProofUrl ? (
                      <div className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
                        <Upload className="h-4 w-4 text-primary shrink-0" />
                        <a
                          href={payoutProofUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="truncate text-primary underline"
                        >
                          View uploaded proof
                        </a>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setPayoutProofUrl("")}
                        >
                          Remove
                        </Button>
                      </div>
                    ) : (
                      <ObjectUploader
                        maxNumberOfFiles={1}
                        accept={COMPLIANCE_DOCUMENT_ACCEPT}
                        buttonClassName="w-full"
                        onGetUploadParameters={async () => {
                          const response = await fetch("/api/objects/upload", {
                            method: "POST",
                            credentials: "include",
                          });
                          if (!response.ok) throw new Error("Failed to get upload URL");
                          const { uploadURL } = await response.json();
                          return { method: "PUT", url: uploadURL };
                        }}
                        onComplete={async (result) => {
                          const file = result.successful?.[0];
                          if (!file) return;
                          let url = extractFileUrlFromUploadResponse(file as any, null);
                          if (!url && file.uploadURL) {
                            try {
                              url = new URL(file.uploadURL).pathname;
                            } catch {
                              url = file.uploadURL;
                            }
                          }
                          if (!url) return;
                          try {
                            await fetch("/api/objects/set-acl", {
                              method: "POST",
                              credentials: "include",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ objectURL: url, visibility: "private" }),
                            });
                          } catch {
                            /* best-effort ACL */
                          }
                          setPayoutProofUrl(url);
                        }}
                      >
                        <Upload className="w-4 h-4 mr-2" />
                        Upload proof
                      </ObjectUploader>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="payout-comment">Comment (shown to partner)</Label>
                    <Textarea
                      id="payout-comment"
                      value={payoutComment}
                      onChange={(e) => setPayoutComment(e.target.value)}
                      placeholder="e.g. Paid via bank transfer on 6 Dec"
                      rows={3}
                    />
                  </div>

                  <Button
                    className="w-full"
                    onClick={() => markPaid.mutate()}
                    data-testid="button-mark-paid"
                    disabled={markPaid.isPending}
                  >
                    {markPaid.isPending ? "Saving…" : "Mark as paid"}
                  </Button>
                </>
              )}
            </div>
          ) : null}
        </SheetContent>
      </Sheet>

      <p className="text-xs text-muted-foreground">
        <Link href="/admin/dashboard" className="underline underline-offset-2">
          Back to admin dashboard
        </Link>
      </p>
    </div>
  );
}
