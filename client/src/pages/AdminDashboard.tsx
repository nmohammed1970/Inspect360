import { DATE_TIME } from "@/lib/dates";
import { useQuery, useMutation } from "@tanstack/react-query";
import { daysRemainingUntil, EXPIRY_WARNING_DAYS, toUtcDate } from "@shared/entitlements";
import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import {
  Building2,
  Search,
  CreditCard,
  Package,
  Loader2,
  AlertCircle,
  CheckCircle2,
  XCircle,
  RefreshCw,
  History,
  Sparkles,
  Banknote,
  MessageSquare,
  ClipboardList,
  Settings2,
} from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { reportTableClass } from "@/components/data-table";
import { pagePad, textBreak, textTruncate, formGrid2, tabsListScroll, dialogContentBase, dialogFooterSticky } from "@/lib/responsive";
import { PageHeader } from "@/components/PageHeader";
import { LocaleDateInput } from "@/components/LocaleDateInput";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { format } from "date-fns";
import { formatEnumLabel } from "@shared/inspectionLabels";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

type CreditBalance = {
  total: number;
  current: number;
  rolled: number;
  expiresOn?: string | null;
};

type InstanceUnitPricing = {
  source: "instance" | "default";
  pricePerUnitMonthly: string;
  pricePerUnitAnnual: string;
  currencyCode: string;
  featuresIncluded?: string;
  updatedAt?: string | null;
  id?: string | null;
  organizationId?: string;
};

type InstanceRow = {
  id: string;
  name: string;
  brandingName?: string | null;
  isActive?: boolean;
  preferredCurrency?: string;
  updatedAt?: string;
  createdAt?: string;
  owner?: { id?: string; email?: string; firstName?: string; lastName?: string };
  creditBalance?: CreditBalance;
  smsBalance?: number;
  enabledModuleCount?: number;
  unitPricing?: InstanceUnitPricing;
  entitlement?: {
    code: string;
    label: string;
    locked: boolean;
    daysRemaining: number | null;
    trialStartAt: string | null;
    trialEndAt: string | null;
    creditExpiryAt: string | null;
    paidCredits: number;
  };
};

function formatUtcDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return `${date.toLocaleString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })} UTC`;
}

function formatInclusiveExpiry(iso?: string | null): string {
  if (!iso) return "—";
  const date = new Date(new Date(iso).getTime() - 1);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function trialPanel(entitlement?: { trialEndAt?: string | null } | null): { status: string; days: string } {
  const end = toUtcDate(entitlement?.trialEndAt);
  if (!end) return { status: "Not started", days: "—" };
  const days = daysRemainingUntil(end, new Date());
  if (days === 0) return { status: "Ended", days: "0" };
  if (days <= EXPIRY_WARNING_DAYS) return { status: "Expiring soon", days: String(days) };
  return { status: "Active", days: String(days) };
}

function looksLikeEmail(value?: string | null): boolean {
  if (!value) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function isRealCompanyName(value?: string | null): boolean {
  const v = value?.trim();
  return !!v && !looksLikeEmail(v);
}

/** Prefer branding/company name; if none, fall back to owner email. */
function getOrganizationLabel(instance: InstanceRow): string {
  if (isRealCompanyName(instance.brandingName)) return instance.brandingName!.trim();
  if (isRealCompanyName(instance.name)) return instance.name.trim();
  return instance.owner?.email?.trim() || instance.brandingName?.trim() || instance.name?.trim() || "Unnamed";
}

type AccountFilter = "all" | "trial" | "expiring" | "expired" | "disabled";

const ACCOUNT_FILTERS: { id: AccountFilter; label: string; hint: string }[] = [
  { id: "all", label: "All accounts", hint: "Every company" },
  { id: "trial", label: "On trial", hint: "Trial still running" },
  { id: "expiring", label: "Expiring soon", hint: "Trial or credits end shortly" },
  { id: "expired", label: "Expired", hint: "Locked until renewed" },
  { id: "disabled", label: "Disabled", hint: "Switched off by an admin" },
];

function matchesAccountFilter(instance: InstanceRow, filter: AccountFilter): boolean {
  const code = instance.entitlement?.code ?? "";
  switch (filter) {
    case "trial":
      return code === "TRIAL_ACTIVE" || code === "TRIAL_EXPIRING";
    case "expiring":
      return code.endsWith("_EXPIRING");
    case "expired":
      return instance.entitlement?.locked === true || code.endsWith("_EXPIRED");
    case "disabled":
      return instance.isActive === false;
    default:
      return true;
  }
}

export default function AdminDashboard() {
  const { toast } = useToast();
  const [searchQuery, setSearchQuery] = useState("");
  const [accountFilter, setAccountFilter] = useState<AccountFilter>("all");
  const [selectedInstance, setSelectedInstance] = useState<InstanceRow | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("credits");

  const [creditsTarget, setCreditsTarget] = useState("");
  const [creditsDelta, setCreditsDelta] = useState("");
  const [smsCreditsTarget, setSmsCreditsTarget] = useState("");
  const [smsCreditsDelta, setSmsCreditsDelta] = useState("");
  const [creditReason, setCreditReason] = useState("");
  const [creditExpiresAt, setCreditExpiresAt] = useState("");
  const [trialDays, setTrialDays] = useState("7");
  const [defaultTrialDays, setDefaultTrialDays] = useState("7");
  const [confirmExtend, setConfirmExtend] = useState(false);
  const [enabledModules, setEnabledModules] = useState<string[]>([]);
  const [confirmDisableModuleId, setConfirmDisableModuleId] = useState<string | null>(null);
  const [unitPricingForm, setUnitPricingForm] = useState({
    pricePerUnitMonthly: "0",
    pricePerUnitAnnual: "0",
    currencyCode: "GBP",
    featuresIncluded: "",
  });
  const [unitPricingSource, setUnitPricingSource] = useState<"instance" | "default">("default");
  const [unitPricingUpdatedAt, setUnitPricingUpdatedAt] = useState<string | null>(null);

  const {
    data: instances = [],
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useQuery<InstanceRow[]>({
    queryKey: ["/api/admin/instances"],
    retry: false,
    refetchInterval: manageOpen ? 30000 : false,
  });

  const { data: trialSetting } = useQuery<{ days: number }>({
    queryKey: ["/api/admin/settings/trial"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/admin/settings/trial");
      return res.json();
    },
    retry: false,
  });

  useEffect(() => {
    if (trialSetting?.days) setDefaultTrialDays(String(trialSetting.days));
  }, [trialSetting?.days]);

  const saveDefaultTrialMutation = useMutation({
    mutationFn: async (days: number) => {
      const res = await apiRequest("PATCH", "/api/admin/settings/trial", { days });
      return res.json();
    },
    onSuccess: (body: { days: number }) => {
      setDefaultTrialDays(String(body.days));
      queryClient.invalidateQueries({ queryKey: ["/api/admin/settings/trial"] });
      toast({ title: "Trial length saved", description: `New organizations receive a ${body.days}-day trial.` });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: "Could not save trial length", description: err.message });
    },
  });

  const {
    data: allModules = [],
    isLoading: modulesLoading,
    error: modulesError,
  } = useQuery<any[]>({
    queryKey: ["/api/admin/modules"],
    queryFn: async () => {
      const response = await fetch("/api/admin/modules", { credentials: "include" });
      if (!response.ok) throw new Error("Failed to load modules catalogue");
      return response.json();
    },
    enabled: manageOpen,
    retry: false,
  });

  const {
    data: ledger = [],
    isLoading: ledgerLoading,
    refetch: refetchLedger,
  } = useQuery<any[]>({
    queryKey: ["/api/admin/instances", selectedInstance?.id, "credits-ledger"],
    queryFn: async () => {
      if (!selectedInstance?.id) return [];
      const res = await apiRequest("GET", `/api/admin/instances/${selectedInstance.id}/credits/ledger?limit=40`);
      return res.json();
    },
    enabled: manageOpen && !!selectedInstance?.id && activeTab === "credits",
    refetchInterval: manageOpen ? 30000 : false,
  });

  // Hide orphan orgs with no owner account (e.g. leftover Acme Property test rows)
  const ownedInstances = useMemo(
    () => instances.filter((instance) => !!instance.owner?.id || !!instance.owner?.email),
    [instances],
  );
  const filterCounts = useMemo(
    () =>
      Object.fromEntries(
        ACCOUNT_FILTERS.map((f) => [f.id, ownedInstances.filter((instance) => matchesAccountFilter(instance, f.id)).length]),
      ) as Record<AccountFilter, number>,
    [ownedInstances],
  );

  const filteredInstances = useMemo(() => {
    const withOwner = ownedInstances.filter((instance) => matchesAccountFilter(instance, accountFilter));
    const q = searchQuery.trim().toLowerCase();
    if (!q) return withOwner;
    return withOwner.filter(
      (instance) =>
        getOrganizationLabel(instance).toLowerCase().includes(q) ||
        instance.name?.toLowerCase().includes(q) ||
        instance.brandingName?.toLowerCase().includes(q) ||
        instance.owner?.email?.toLowerCase().includes(q) ||
        instance.owner?.firstName?.toLowerCase().includes(q) ||
        instance.owner?.lastName?.toLowerCase().includes(q)
    );
  }, [ownedInstances, accountFilter, searchQuery]);

  const liveBalance = selectedInstance
    ? instances.find((i) => i.id === selectedInstance.id)?.creditBalance ?? selectedInstance.creditBalance
    : undefined;
  const liveSmsBalance = selectedInstance
    ? instances.find((i) => i.id === selectedInstance.id)?.smsBalance ?? selectedInstance.smsBalance ?? 0
    : 0;
  const liveEntitlement = selectedInstance
    ? instances.find((i) => i.id === selectedInstance.id)?.entitlement ?? selectedInstance.entitlement
    : undefined;
  const trial = trialPanel(liveEntitlement);

  const openManage = async (instance: InstanceRow) => {
    setSelectedInstance(instance);
    setCreditsTarget(String(instance.creditBalance?.total ?? 0));
    setCreditsDelta("");
    setSmsCreditsTarget(String(instance.smsBalance ?? 0));
    setSmsCreditsDelta("");
    setCreditReason("");
    setCreditExpiresAt("");
    setTrialDays("7");
    setConfirmExtend(false);
    setActiveTab("credits");
    setConfirmDisableModuleId(null);

    let enabledIds: string[] = [];
    try {
      const modulesResponse = await fetch(`/api/admin/instances/${instance.id}/modules`, {
        credentials: "include",
      });
      if (modulesResponse.ok) {
        const modulesData = await modulesResponse.json();
        enabledIds = (modulesData || [])
          .filter((im: any) => im.isEnabled)
          .map((im: any) => im.moduleId);
      }
    } catch {
      toast({
        variant: "destructive",
        title: "Could not load modules",
        description: "Opened with empty module selection. Refresh and try again if needed.",
      });
    }
    setEnabledModules(enabledIds);

    const pricingSeed = instance.unitPricing;
    setUnitPricingForm({
      pricePerUnitMonthly: String(pricingSeed?.pricePerUnitMonthly ?? "0"),
      pricePerUnitAnnual: String(pricingSeed?.pricePerUnitAnnual ?? "0"),
      currencyCode: pricingSeed?.currencyCode || "GBP",
      featuresIncluded: "",
    });
    setUnitPricingSource(pricingSeed?.source || "default");
    setUnitPricingUpdatedAt(null);

    try {
      const pricingResponse = await fetch(`/api/admin/instances/${instance.id}/unit-pricing`, {
        credentials: "include",
      });
      if (pricingResponse.ok) {
        const pricing = await pricingResponse.json();
        setUnitPricingForm({
          pricePerUnitMonthly: String(pricing.pricePerUnitMonthly ?? "0"),
          pricePerUnitAnnual: String(pricing.pricePerUnitAnnual ?? "0"),
          currencyCode: pricing.currencyCode || "GBP",
          featuresIncluded: pricing.featuresIncluded ?? "",
        });
        setUnitPricingSource(pricing.source === "instance" ? "instance" : "default");
        setUnitPricingUpdatedAt(pricing.updatedAt ?? null);
      }
    } catch {
      // List already seeded prices; detail fetch failure is non-blocking.
    }

    setManageOpen(true);
  };

  useEffect(() => {
    if (!manageOpen || !selectedInstance) return;
    const refreshed = instances.find((i) => i.id === selectedInstance.id);
    if (refreshed && (refreshed.creditBalance || refreshed.smsBalance !== undefined)) {
      setSelectedInstance((prev) =>
        prev && prev.id === refreshed.id
          ? {
              ...prev,
              creditBalance: refreshed.creditBalance ?? prev.creditBalance,
              smsBalance: refreshed.smsBalance ?? prev.smsBalance,
              enabledModuleCount: refreshed.enabledModuleCount,
            }
          : prev
      );
      if (refreshed.smsBalance !== undefined) {
        setSmsCreditsTarget(String(refreshed.smsBalance));
      }
    }
  }, [instances, manageOpen, selectedInstance?.id]);

  const invalidateAll = () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/instances"] });
    queryClient.invalidateQueries({ queryKey: ["/api/billing/subscription"] });
    queryClient.invalidateQueries({ queryKey: ["/api/billing/inspection-balance"] });
    queryClient.invalidateQueries({ queryKey: ["/api/marketplace/my-modules"] });
    if (selectedInstance?.id) {
      queryClient.invalidateQueries({
        queryKey: ["/api/admin/instances", selectedInstance.id, "credits-ledger"],
      });
    }
  };

  const updateMutation = useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      if (!selectedInstance) throw new Error("No instance selected");
      const response = await fetch(`/api/admin/instances/${selectedInstance.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        credentials: "include",
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body.message || "Failed to update instance");
      }
      return body;
    },
    onSuccess: (body) => {
      invalidateAll();
      if (selectedInstance) {
        setSelectedInstance({
          ...selectedInstance,
          ...(body?.creditBalance ? { creditBalance: body.creditBalance } : {}),
          ...(body?.smsBalance !== undefined ? { smsBalance: body.smsBalance } : {}),
        });
      }
      if (body?.creditBalance) {
        setCreditsTarget(String(body.creditBalance.total ?? 0));
      }
      if (body?.smsBalance !== undefined) {
        setSmsCreditsTarget(String(body.smsBalance));
      }
      setCreditsDelta("");
      setSmsCreditsDelta("");
      setCreditReason("");
      setConfirmDisableModuleId(null);
      toast({
        title: "Saved",
        description: "Instance updated. Operator Modules page will reflect these changes.",
      });
      refetchLedger();
    },
    onError: (err: Error) => {
      toast({
        variant: "destructive",
        title: "Update failed",
        description: err.message || "Could not save changes",
      });
    },
  });

  const grantMutation = useMutation({
    mutationFn: async ({
      quantity,
      reason,
      expiresAt,
      kind,
    }: {
      quantity: number;
      reason: string;
      expiresAt: string;
      kind?: "inspection" | "sms";
    }) => {
      if (!selectedInstance) throw new Error("No instance selected");
      const res = await apiRequest("POST", "/api/admin/credits/grant", {
        organizationId: selectedInstance.id,
        quantity,
        reason,
        expiresAt,
        kind: kind || "inspection",
      });
      return res.json();
    },
    onSuccess: (body) => {
      invalidateAll();
      if (selectedInstance) {
        setSelectedInstance({
          ...selectedInstance,
          ...(body?.creditBalance ? { creditBalance: body.creditBalance } : {}),
          ...(body?.smsBalance !== undefined ? { smsBalance: body.smsBalance } : {}),
        });
      }
      if (body?.creditBalance) {
        setCreditsTarget(String(body.creditBalance.total ?? 0));
      }
      if (body?.smsBalance !== undefined) {
        setSmsCreditsTarget(String(body.smsBalance));
      }
      setCreditsDelta("");
      setSmsCreditsDelta("");
      setCreditReason("");
      const label = body?.kind === "sms" ? "SMS credits" : "credits";
      toast({ title: "Credits granted", description: `Granted ${body.granted} ${label}.` });
      refetchLedger();
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: "Grant failed", description: err.message });
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(`/api/admin/instances/${id}/toggle-status`, {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || "Failed to toggle status");
      }
      return response.json();
    },
    onSuccess: () => {
      invalidateAll();
      toast({ title: "Status updated" });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: "Status update failed", description: err.message });
    },
  });

  const extendTrialMutation = useMutation({
    mutationFn: async (additionalDays: number) => {
      if (!selectedInstance) throw new Error("No instance selected");
      const res = await apiRequest("POST", `/api/admin/instances/${selectedInstance.id}/extend-trial`, {
        additionalDays,
      });
      return res.json();
    },
    onSuccess: () => {
      invalidateAll();
      setConfirmExtend(false);
      toast({ title: "Trial extended" });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: "Could not extend trial", description: err.message });
    },
  });

  const saveCreditsAbsolute = () => {
    const target = Number(creditsTarget);
    if (!Number.isFinite(target) || target < 0) {
      toast({ variant: "destructive", title: "Invalid credits", description: "Enter a non-negative number." });
      return;
    }
    if (!creditReason.trim()) {
      toast({ variant: "destructive", title: "Reason required", description: "Add a short note for the credit change." });
      return;
    }
    const current = liveBalance?.total ?? 0;
    if (target > current && !creditExpiresAt) {
      toast({ variant: "destructive", title: "Expiration date required", description: "Choose when these credits expire." });
      return;
    }
    updateMutation.mutate({
      credits: target,
      creditReason: creditReason.trim(),
      ...(creditExpiresAt ? { creditExpiresAt } : {}),
      isActive: selectedInstance?.isActive !== false,
      enabledModules,
    });
  };

  const applyDelta = () => {
    const delta = Number(creditsDelta);
    if (!Number.isFinite(delta) || delta === 0) {
      toast({ variant: "destructive", title: "Invalid amount", description: "Enter a non-zero credit amount." });
      return;
    }
    if (!creditReason.trim()) {
      toast({ variant: "destructive", title: "Reason required", description: "Add a short note for the credit change." });
      return;
    }
    const current = liveBalance?.total ?? 0;
    if (delta > 0) {
      if (!creditExpiresAt) {
        toast({ variant: "destructive", title: "Expiration date required", description: "Choose when these credits expire." });
        return;
      }
      grantMutation.mutate({
        quantity: delta,
        reason: creditReason.trim(),
        expiresAt: creditExpiresAt,
        kind: "inspection",
      });
      return;
    }
    const target = Math.max(0, current + delta);
    updateMutation.mutate({
      credits: target,
      creditReason: creditReason.trim(),
      ...(creditExpiresAt ? { creditExpiresAt } : {}),
      isActive: selectedInstance?.isActive !== false,
      enabledModules,
    });
  };

  const saveSmsCreditsAbsolute = () => {
    const target = Number(smsCreditsTarget);
    if (!Number.isFinite(target) || target < 0) {
      toast({ variant: "destructive", title: "Invalid SMS credits", description: "Enter a non-negative number." });
      return;
    }
    if (!creditReason.trim()) {
      toast({ variant: "destructive", title: "Reason required", description: "Add a short note for the credit change." });
      return;
    }
    const current = liveSmsBalance;
    if (target > current && !creditExpiresAt) {
      toast({ variant: "destructive", title: "Expiration date required", description: "Choose when these SMS credits expire." });
      return;
    }
    updateMutation.mutate({
      smsCredits: target,
      creditReason: creditReason.trim(),
      ...(creditExpiresAt ? { creditExpiresAt } : {}),
      isActive: selectedInstance?.isActive !== false,
      enabledModules,
    });
  };

  const applySmsDelta = () => {
    const delta = Number(smsCreditsDelta);
    if (!Number.isFinite(delta) || delta === 0) {
      toast({ variant: "destructive", title: "Invalid amount", description: "Enter a non-zero SMS credit amount." });
      return;
    }
    if (!creditReason.trim()) {
      toast({ variant: "destructive", title: "Reason required", description: "Add a short note for the credit change." });
      return;
    }
    const current = liveSmsBalance;
    if (delta > 0) {
      if (!creditExpiresAt) {
        toast({ variant: "destructive", title: "Expiration date required", description: "Choose when these SMS credits expire." });
        return;
      }
      grantMutation.mutate({
        quantity: delta,
        reason: creditReason.trim(),
        expiresAt: creditExpiresAt,
        kind: "sms",
      });
      return;
    }
    const target = Math.max(0, current + delta);
    updateMutation.mutate({
      smsCredits: target,
      creditReason: creditReason.trim(),
      ...(creditExpiresAt ? { creditExpiresAt } : {}),
      isActive: selectedInstance?.isActive !== false,
      enabledModules,
    });
  };

  const saveModules = () => {
    updateMutation.mutate({
      enabledModules,
      isActive: selectedInstance?.isActive !== false,
    });
  };

  const saveUnitPricingMutation = useMutation({
    mutationFn: async () => {
      if (!selectedInstance) throw new Error("No instance selected");
      const response = await fetch(`/api/admin/instances/${selectedInstance.id}/unit-pricing`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(unitPricingForm),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.message || "Failed to save unit pricing");
      }
      return response.json() as Promise<InstanceUnitPricing>;
    },
    onSuccess: (pricing) => {
      setUnitPricingForm({
        pricePerUnitMonthly: String(pricing.pricePerUnitMonthly ?? "0"),
        pricePerUnitAnnual: String(pricing.pricePerUnitAnnual ?? "0"),
        currencyCode: pricing.currencyCode || "GBP",
        featuresIncluded: pricing.featuresIncluded ?? "",
      });
      setUnitPricingSource("instance");
      setUnitPricingUpdatedAt(pricing.updatedAt ?? null);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/instances"] });
      toast({
        title: "Unit pricing saved",
        description: `Saved for ${getOrganizationLabel(selectedInstance!)}.`,
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Save failed",
        description: error.message,
      });
    },
  });

  const toggleModule = (moduleId: string, enable: boolean) => {
    if (!enable) {
      setConfirmDisableModuleId(moduleId);
      return;
    }
    setEnabledModules((prev) => (prev.includes(moduleId) ? prev : [...prev, moduleId]));
  };

  const confirmDisable = () => {
    if (!confirmDisableModuleId) return;
    setEnabledModules((prev) => prev.filter((id) => id !== confirmDisableModuleId));
    setConfirmDisableModuleId(null);
  };

  if (isLoading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <div className="text-center space-y-3">
          <Loader2 className="h-10 w-10 animate-spin mx-auto text-primary" />
          <p className="text-muted-foreground">Loading accounts…</p>
        </div>
      </div>
    );
  }

  if (isError) {
  return (
      <div className={cn("container mx-auto min-w-0", pagePad)}>
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Could not load accounts</AlertTitle>
          <AlertDescription className="flex items-center justify-between gap-4 flex-wrap">
            <span className={textBreak}>{(error as Error)?.message || "Something went wrong."}</span>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              <RefreshCw className="h-4 w-4 mr-2" />
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className={cn("container mx-auto min-w-0 space-y-4 md:space-y-6", pagePad)}>
      <PageHeader
        icon={Building2}
        title="Customer accounts"
        description="Every company using Inspect360. Open Manage to change its credits, trial, modules or pricing."
        actions={
          <>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" data-testid="button-trial-settings">
                  <Settings2 className="h-4 w-4 mr-2" />
                  Trial length: {trialSetting?.days ?? defaultTrialDays} days
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 space-y-3">
                <div>
                  <p className="text-sm font-semibold">Default trial length</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    New companies start with this many days. To change one company, open Manage and add the days you want.
                  </p>
                </div>
                <div className="flex items-end gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="default-trial-days">Trial days</Label>
                    <Input
                      id="default-trial-days"
                      type="number"
                      min={1}
                      max={365}
                      value={defaultTrialDays}
                      onChange={(e) => setDefaultTrialDays(e.target.value)}
                      className="w-28"
                      data-testid="input-default-trial-days"
                    />
                  </div>
                  <Button
                    type="button"
                    disabled={saveDefaultTrialMutation.isPending}
                    onClick={() => {
                      const days = Number(defaultTrialDays);
                      if (!Number.isInteger(days) || days < 1 || days > 365) {
                        toast({ variant: "destructive", title: "Invalid trial length", description: "Enter a whole number from 1 to 365." });
                        return;
                      }
                      saveDefaultTrialMutation.mutate(days);
                    }}
                    data-testid="button-save-default-trial-days"
                  >
                    {saveDefaultTrialMutation.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                    Save
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
            <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
              {isFetching ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
              Refresh
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" role="group" aria-label="Show accounts by status">
        {ACCOUNT_FILTERS.map((f) => {
          const selected = accountFilter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={selected}
              onClick={() => setAccountFilter(f.id)}
              data-testid={`filter-accounts-${f.id}`}
              className={cn(
                "surface-glass rounded-xl border p-4 text-left shadow-card outline-none transition-colors hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring",
                selected ? "border-primary bg-primary/5" : "border-border",
              )}
            >
              <div className="text-2xl font-semibold tabular-nums text-foreground">{filterCounts[f.id]}</div>
              <div className="mt-1 text-sm font-medium text-foreground">{f.label}</div>
              <div className="text-xs text-muted-foreground">{f.hint}</div>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search by company, owner name or email"
            aria-label="Search customer accounts"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10"
            data-testid="input-search-instances"
          />
        </div>
        <p className="text-sm text-muted-foreground" data-testid="text-account-count">
          Showing {filteredInstances.length} of {ownedInstances.length}
        </p>
      </div>

      <Card className="surface-glass-panel shadow-card overflow-hidden">
          <CardContent className="p-0">
          {filteredInstances.length === 0 ? (
            <div className="text-center py-16 text-muted-foreground space-y-2">
              <Sparkles className="h-8 w-8 mx-auto opacity-40" />
              <p>No accounts match. Try another search or status.</p>
              {searchQuery || accountFilter !== "all" ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearchQuery("");
                    setAccountFilter("all");
                  }}
                >
                  Clear search and filter
                </Button>
              ) : null}
              </div>
            ) : (
            <Table className={cn(reportTableClass, "min-w-[960px]")}>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead>Organization</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead>Entitlement</TableHead>
                  <TableHead className="whitespace-nowrap text-left">Trial end</TableHead>
                  <TableHead className="whitespace-nowrap text-left">Credits</TableHead>
                  <TableHead className="whitespace-nowrap text-left">Credit expiry</TableHead>
                  <TableHead className="whitespace-nowrap text-left">Modules on</TableHead>
                  <TableHead className="whitespace-nowrap text-left">Unit pricing</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredInstances.map((instance) => {
                  const ownerName = [instance.owner?.firstName, instance.owner?.lastName]
                    .filter(Boolean)
                    .join(" ");
                  const active = instance.isActive !== false;
                  const entitlementExpired =
                    instance.entitlement?.locked === true ||
                    instance.entitlement?.code === "TRIAL_EXPIRED" ||
                    instance.entitlement?.code === "CREDITS_EXPIRED";
                  return (
                    <TableRow key={instance.id} className="hover:bg-muted/30">
                      <TableCell className="font-medium">{getOrganizationLabel(instance)}</TableCell>
                      <TableCell>
                        <div className="text-sm">{ownerName || "—"}</div>
                        <div className="text-xs text-muted-foreground">{instance.owner?.email || ""}</div>
                      </TableCell>
                      <TableCell>
                        {active ? (
                          <Badge className="bg-emerald-600/15 text-emerald-700 hover:bg-emerald-600/15 border-0">
                            <CheckCircle2 className="h-3 w-3 mr-1" />
                            Active
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="text-muted-foreground">
                            <XCircle className="h-3 w-3 mr-1" />
                            Inactive
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        <div
                          className={cn(
                            "text-sm font-medium",
                            entitlementExpired && "text-destructive",
                          )}
                        >
                          {instance.entitlement?.label || "—"}
                        </div>
                        {instance.entitlement?.daysRemaining != null && instance.entitlement.daysRemaining > 0 && (
                          <div className="text-xs text-muted-foreground">{instance.entitlement.daysRemaining} days left</div>
                        )}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "whitespace-nowrap text-left text-sm",
                          entitlementExpired && instance.entitlement?.code === "TRIAL_EXPIRED" && "text-destructive",
                        )}
                      >
                        <span className="block text-left">{formatUtcDateTime(instance.entitlement?.trialEndAt)}</span>
                      </TableCell>
                      <TableCell
                        className={cn(
                          "whitespace-nowrap text-left font-semibold tabular-nums",
                          entitlementExpired && "text-destructive",
                        )}
                      >
                        <span className="block text-left">{instance.creditBalance?.total ?? 0}</span>
                      </TableCell>
                      <TableCell
                        className={cn(
                          "whitespace-nowrap text-left text-sm",
                          entitlementExpired && instance.entitlement?.code === "CREDITS_EXPIRED" && "text-destructive",
                        )}
                      >
                        <span className="block text-left">{formatInclusiveExpiry(instance.entitlement?.creditExpiryAt || instance.creditBalance?.expiresOn)}</span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-left tabular-nums">
                        <span className="block text-left">{instance.enabledModuleCount ?? 0}</span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-left text-sm">
                        {instance.unitPricing ? (
                          <div>
                            <div className="font-medium tabular-nums">
                              {instance.unitPricing.currencyCode} {instance.unitPricing.pricePerUnitMonthly}
                              <span className="text-muted-foreground font-normal"> /mo</span>
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {instance.unitPricing.pricePerUnitAnnual} /yr
                              {instance.unitPricing.source === "default" ? " · not set" : ""}
                            </div>
                          </div>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell className="text-right space-x-2">
                        <Button size="sm" onClick={() => openManage(instance)} data-testid={`manage-instance-${instance.id}`}>
                          Manage
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={toggleStatusMutation.isPending}
                          onClick={() => toggleStatusMutation.mutate(instance.id)}
                        >
                          {active ? "Disable" : "Enable"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            )}
          </CardContent>
        </Card>

      <Dialog open={manageOpen} onOpenChange={setManageOpen}>
        <DialogContent className={cn(dialogContentBase, "max-w-4xl")}>
          <DialogHeader className="space-y-1.5">
            <DialogTitle className="flex items-center gap-2 min-w-0 text-xl">
              <Building2 className="h-5 w-5 shrink-0" />
              <span className={textTruncate}>{selectedInstance?.name || "Instance"}</span>
            </DialogTitle>
            <DialogDescription>
              Manage credits, modules, and unit pricing for this organization.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border bg-muted/20 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                      <ClipboardList className="h-4 w-4 shrink-0" />
                      Inspection credits
                    </div>
                    <div className="mt-1 text-3xl font-semibold tabular-nums tracking-tight">
                      {liveBalance?.total ?? 0}
                    </div>
                  </div>
                  <Badge variant="secondary" className="shrink-0">
                    Batch {liveBalance?.current ?? 0}
                  </Badge>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Expires{" "}
                  {liveBalance?.expiresOn
                    ? format(new Date(liveBalance.expiresOn), "d MMM yyyy")
                    : "— no date set"}
                </p>
              </div>
              <div className="rounded-xl border bg-muted/20 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                      <MessageSquare className="h-4 w-4 shrink-0" />
                      SMS credits
                    </div>
                    <div className="mt-1 text-3xl font-semibold tabular-nums tracking-tight">
                      {liveSmsBalance}
                    </div>
                  </div>
                  <Badge variant="outline" className="shrink-0">
                    {enabledModules.length} modules on
                  </Badge>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Used for outbound SMS. Separate from inspection balance.
                </p>
              </div>
            </div>

            <div className="rounded-xl border p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-medium">Trial</div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Extend access if this organization is still evaluating.
                  </p>
                </div>
                <Badge variant={trial.status === "Active" ? "default" : "secondary"}>
                  {trial.status}
                  {trial.days !== "—" ? ` · ${trial.days}d left` : ""}
                </Badge>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg bg-muted/30 px-3 py-2">
                  <div className="text-xs text-muted-foreground">Trial start</div>
                  <div className="mt-0.5 font-medium">{formatUtcDateTime(liveEntitlement?.trialStartAt)}</div>
                </div>
                <div className="rounded-lg bg-muted/30 px-3 py-2">
                  <div className="text-xs text-muted-foreground">Trial end</div>
                  <div className="mt-0.5 font-medium">{formatUtcDateTime(liveEntitlement?.trialEndAt)}</div>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
                <div className="space-y-1.5 flex-1 min-w-0">
                  <Label htmlFor="trial-days">Days to add</Label>
                  <Input
                    id="trial-days"
                    type="number"
                    min={1}
                    max={365}
                    value={trialDays}
                    onChange={(e) => {
                      setTrialDays(e.target.value);
                      setConfirmExtend(false);
                    }}
                    data-testid="input-trial-days"
                  />
                  <p className="text-xs text-muted-foreground">
                    If there is no trial yet, it starts today and lasts this many days.
                  </p>
                </div>
                <Button
                  type="button"
                  variant={confirmExtend ? "default" : "secondary"}
                  disabled={extendTrialMutation.isPending}
                  className="sm:mb-0.5"
                  onClick={() => {
                    const days = Number(trialDays);
                    if (!Number.isInteger(days) || days <= 0 || days > 365) {
                      toast({ variant: "destructive", title: "Invalid days", description: "Enter a whole number from 1 to 365." });
                      return;
                    }
                    if (!confirmExtend) {
                      setConfirmExtend(true);
                      return;
                    }
                    extendTrialMutation.mutate(days);
                  }}
                  data-testid="button-extend-trial"
                >
                  {extendTrialMutation.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                  {confirmExtend ? `Confirm +${trialDays} days` : "Extend trial"}
                </Button>
              </div>
            </div>
          </div>

          <Tabs value={activeTab} onValueChange={setActiveTab} className="mt-1">
            <TabsList className={tabsListScroll}>
              <TabsTrigger value="credits" className="gap-1.5 shrink-0">
                <CreditCard className="h-3.5 w-3.5" />
                Credits
              </TabsTrigger>
              <TabsTrigger value="modules" className="gap-1.5 shrink-0">
                <Package className="h-3.5 w-3.5" />
                Modules
              </TabsTrigger>
              <TabsTrigger value="unit-pricing" className="gap-1.5 shrink-0">
                <Banknote className="h-3.5 w-3.5" />
                Unit pricing
              </TabsTrigger>
            </TabsList>

            <TabsContent value="credits" className="space-y-5 pt-4">
              <div className="rounded-xl border bg-muted/15 p-4 space-y-4">
                <div>
                  <div className="font-medium">Before you change credits</div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Reason is required for every change. Expiry is required when adding credits.
                  </p>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="credit-reason">Reason</Label>
                    <Textarea
                      id="credit-reason"
                      placeholder="e.g. Pilot allocation for March, goodwill top-up…"
                      value={creditReason}
                      onChange={(e) => setCreditReason(e.target.value)}
                      rows={3}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="credit-expiry">Expiration date</Label>
                    <LocaleDateInput
                      id="credit-expiry"
                      value={creditExpiresAt || null}
                      onChange={(ymd) => setCreditExpiresAt(ymd || "")}
                      disablePast
                      data-testid="input-credit-expiry"
                    />
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Selected day is usable in full. Access ends at 00:00 UTC the next day.
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border overflow-hidden">
                <div className="flex items-center justify-between gap-3 px-4 py-3 border-b bg-muted/30">
                  <div className="flex items-center gap-2 min-w-0">
                    <ClipboardList className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <div className="font-medium text-sm">Inspection credits</div>
                      <div className="text-xs text-muted-foreground">Reports and inspection usage</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs text-muted-foreground">Live</div>
                    <div className="text-lg font-semibold tabular-nums">{liveBalance?.total ?? 0}</div>
                  </div>
                </div>
                <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-3 rounded-lg border bg-background p-3.5">
                    <div>
                      <Label htmlFor="credits-target">Set balance to</Label>
                      <p className="text-xs text-muted-foreground mt-0.5">Replace the current total</p>
                    </div>
                    <Input
                      id="credits-target"
                      type="number"
                      min={0}
                      value={creditsTarget}
                      onChange={(e) => setCreditsTarget(e.target.value)}
                      data-testid="input-credits-target"
                    />
                    <Button
                      className="w-full"
                      onClick={saveCreditsAbsolute}
                      disabled={updateMutation.isPending || grantMutation.isPending}
                    >
                      {updateMutation.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                      Set balance
                    </Button>
                  </div>
                  <div className="space-y-3 rounded-lg border bg-background p-3.5">
                    <div>
                      <Label htmlFor="credits-delta">Add or remove</Label>
                      <p className="text-xs text-muted-foreground mt-0.5">Use +50 or -20</p>
                    </div>
                    <Input
                      id="credits-delta"
                      type="number"
                      placeholder="e.g. 50 or -20"
                      value={creditsDelta}
                      onChange={(e) => setCreditsDelta(e.target.value)}
                      data-testid="input-credits-delta"
                    />
                    <Button
                      className="w-full"
                      variant="secondary"
                      onClick={applyDelta}
                      disabled={updateMutation.isPending || grantMutation.isPending}
                    >
                      {grantMutation.isPending || updateMutation.isPending ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : null}
                      Apply change
                    </Button>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border overflow-hidden">
                <div className="flex items-center justify-between gap-3 px-4 py-3 border-b bg-muted/30">
                  <div className="flex items-center gap-2 min-w-0">
                    <MessageSquare className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <div className="font-medium text-sm">SMS credits</div>
                      <div className="text-xs text-muted-foreground">Outbound text messages</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs text-muted-foreground">Live</div>
                    <div className="text-lg font-semibold tabular-nums">{liveSmsBalance}</div>
                  </div>
                </div>
                <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-3 rounded-lg border bg-background p-3.5">
                    <div>
                      <Label htmlFor="sms-credits-target">Set balance to</Label>
                      <p className="text-xs text-muted-foreground mt-0.5">Replace the current total</p>
                    </div>
                    <Input
                      id="sms-credits-target"
                      type="number"
                      min={0}
                      value={smsCreditsTarget}
                      onChange={(e) => setSmsCreditsTarget(e.target.value)}
                      data-testid="input-sms-credits-target"
                    />
                    <Button
                      className="w-full"
                      onClick={saveSmsCreditsAbsolute}
                      disabled={updateMutation.isPending || grantMutation.isPending}
                    >
                      {updateMutation.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                      Set balance
                    </Button>
                  </div>
                  <div className="space-y-3 rounded-lg border bg-background p-3.5">
                    <div>
                      <Label htmlFor="sms-credits-delta">Add or remove</Label>
                      <p className="text-xs text-muted-foreground mt-0.5">Use +50 or -20</p>
                    </div>
                    <Input
                      id="sms-credits-delta"
                      type="number"
                      placeholder="e.g. 50 or -20"
                      value={smsCreditsDelta}
                      onChange={(e) => setSmsCreditsDelta(e.target.value)}
                      data-testid="input-sms-credits-delta"
                    />
                    <Button
                      className="w-full"
                      variant="secondary"
                      onClick={applySmsDelta}
                      disabled={updateMutation.isPending || grantMutation.isPending}
                    >
                      {grantMutation.isPending || updateMutation.isPending ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : null}
                      Apply change
                    </Button>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 border-b bg-muted/30">
                  <div className="flex items-center gap-2 font-medium text-sm">
                    <History className="h-4 w-4 text-muted-foreground" />
                    Recent ledger
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => refetchLedger()}>
                    <RefreshCw className="h-3.5 w-3.5" />
                  </Button>
                </div>
                {ledgerLoading ? (
                  <div className="p-6 text-center text-muted-foreground text-sm">
                    <Loader2 className="h-5 w-5 animate-spin mx-auto mb-2" />
                    Loading ledger…
                  </div>
                ) : ledger.length === 0 ? (
                  <div className="p-6 text-center text-muted-foreground text-sm">No ledger entries yet.</div>
                ) : (
                  <div className="max-h-56 overflow-x-auto overflow-y-auto min-w-0">
                    <Table className={cn(reportTableClass, "min-w-[480px]")}>
                      <TableHeader>
                        <TableRow>
                          <TableHead>When</TableHead>
                          <TableHead>Source</TableHead>
                          <TableHead className="text-right">Qty</TableHead>
                          <TableHead>Notes</TableHead>
                          <TableHead>Changed by</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {ledger.map((entry) => (
                          <TableRow key={entry.id} data-testid={`row-ledger-${entry.id}`}>
                            <TableCell className="text-xs whitespace-nowrap">
                              {entry.createdAt
                                ? format(new Date(entry.createdAt), "d MMM yyyy, HH:mm")
                                : "—"}
                            </TableCell>
                            <TableCell className="text-xs">{formatEnumLabel(entry.source)}</TableCell>
                            <TableCell
                              className={`text-right tabular-nums font-medium ${
                                entry.quantity >= 0 ? "text-emerald-600" : "text-destructive"
                              }`}
                            >
                              {entry.quantity >= 0 ? `+${entry.quantity}` : entry.quantity}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground max-w-[240px] break-words">
                              {entry.notes || "—"}
                            </TableCell>
                            <TableCell className="text-xs">{entry.changedBy || "—"}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            </TabsContent>

            <TabsContent value="modules" className="space-y-4 pt-2">
              {modulesError ? (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>Modules catalogue unavailable</AlertTitle>
                  <AlertDescription>Could not load marketplace modules. Try closing and reopening.</AlertDescription>
                </Alert>
              ) : modulesLoading ? (
                <div className="py-8 text-center text-muted-foreground">
                  <Loader2 className="h-6 w-6 animate-spin mx-auto mb-2" />
                  Loading modules…
                </div>
              ) : allModules.length === 0 ? (
                <div className="py-8 text-center text-muted-foreground text-sm">
                  No modules in catalogue. Add modules under Eco Admin → Modules first.
              </div>
              ) : (
                <div className="space-y-2">
                  {allModules.map((mod: any) => {
                    const on = enabledModules.includes(mod.id);
                    return (
                      <div
                        key={mod.id}
                        className="flex items-center justify-between gap-4 rounded-lg border px-4 py-3"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-sm">{mod.name}</div>
                          <div className="text-xs text-muted-foreground truncate">
                            {mod.moduleKey}
                            {mod.description ? ` · ${mod.description}` : ""}
            </div>
                    </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <Badge variant={on ? "default" : "secondary"}>{on ? "On" : "Off"}</Badge>
                          <Switch
                            checked={on}
                            onCheckedChange={(checked) => toggleModule(mod.id, checked)}
                            data-testid={`switch-module-${mod.moduleKey || mod.id}`}
                          />
                  </div>
                </div>
                    );
                  })}
              </div>
              )}

              {confirmDisableModuleId && (
                <Alert>
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>Disable this module?</AlertTitle>
                  <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <span>Operators will lose access until you enable it again.</span>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => setConfirmDisableModuleId(null)}>
                        Cancel
                      </Button>
                      <Button size="sm" variant="destructive" onClick={confirmDisable}>
                        Disable
                      </Button>
              </div>
                  </AlertDescription>
                </Alert>
              )}

                <Button
                className="w-full"
                onClick={saveModules}
                disabled={updateMutation.isPending || !!confirmDisableModuleId}
              >
                {updateMutation.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                Save module access
                </Button>
            </TabsContent>

            <TabsContent value="unit-pricing" className="space-y-4 pt-2">
              <Alert>
                <Banknote className="h-4 w-4" />
                <AlertTitle>
                  {unitPricingSource === "instance" ? "Saved for this instance" : "Not saved yet"}
                </AlertTitle>
                <AlertDescription>
                  {unitPricingSource === "instance"
                    ? "These rates apply only to this organization."
                    : "Enter rates and save to store unit pricing for this organization."}
                </AlertDescription>
              </Alert>

              <div className={formGrid2}>
                <div className="space-y-2">
                  <Label htmlFor="instance-unit-monthly">Per unit / month</Label>
                  <Input
                    id="instance-unit-monthly"
                    type="number"
                    min="0"
                    step="0.01"
                    value={unitPricingForm.pricePerUnitMonthly}
                    onChange={(e) =>
                      setUnitPricingForm((prev) => ({ ...prev, pricePerUnitMonthly: e.target.value }))
                    }
                    data-testid="input-instance-unit-price-monthly"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="instance-unit-annual">Per unit / annum</Label>
                  <Input
                    id="instance-unit-annual"
                    type="number"
                    min="0"
                    step="0.01"
                    value={unitPricingForm.pricePerUnitAnnual}
                    onChange={(e) =>
                      setUnitPricingForm((prev) => ({ ...prev, pricePerUnitAnnual: e.target.value }))
                    }
                    data-testid="input-instance-unit-price-annual"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="instance-unit-currency">Currency</Label>
                <Input
                  id="instance-unit-currency"
                  value={unitPricingForm.currencyCode}
                  maxLength={3}
                  onChange={(e) =>
                    setUnitPricingForm((prev) => ({
                      ...prev,
                      currencyCode: e.target.value.toUpperCase().slice(0, 3),
                    }))
                  }
                  data-testid="input-instance-unit-currency"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="instance-unit-features">Features included</Label>
                <Textarea
                  id="instance-unit-features"
                  rows={6}
                  placeholder="List included features for this instance…"
                  value={unitPricingForm.featuresIncluded}
                  onChange={(e) =>
                    setUnitPricingForm((prev) => ({ ...prev, featuresIncluded: e.target.value }))
                  }
                  data-testid="textarea-instance-unit-features"
                />
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-muted-foreground min-w-0">
                  {unitPricingUpdatedAt
                    ? `Last updated ${new Date(unitPricingUpdatedAt).toLocaleString("en-GB", DATE_TIME)}`
                    : unitPricingSource === "default"
                      ? "Not customized yet"
                      : "Saved for this instance"}
                </p>
                <Button
                  className="w-full sm:w-auto shrink-0"
                  onClick={() => saveUnitPricingMutation.mutate()}
                  disabled={saveUnitPricingMutation.isPending}
                  data-testid="button-save-instance-unit-pricing"
                >
                  {saveUnitPricingMutation.isPending ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : null}
                  Save for this instance
                </Button>
              </div>
            </TabsContent>
          </Tabs>

          <DialogFooter className={dialogFooterSticky}>
            <Button variant="outline" onClick={() => setManageOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
              </div>
  );
}
