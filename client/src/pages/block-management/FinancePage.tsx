import { MetricSummaryCard } from "@/components/workspace/MetricSummaryCard";
import { SHORT_DATE } from "@/lib/dates";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useState } from "react";
import { useSearch } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PoundSterling, Plus, Trash2 } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { ContextualLink } from "@/navigation/ContextualLink";
import { canViewBmFinance } from "@shared/blockManagementSchema";
import { scrollToIvyRecord } from "@/lib/ivyRecordFocus";
import { SearchableSelect } from "@/components/SearchableSelect";
import { BmRecordPicker } from "./BmRecordPicker";
import { BmEmptyState, BmMetaChip, BmPanel, BmSection } from "./BmSection";
import { BmBlockSelect, useBmBlockLabelMap, useBmBlocks } from "./BmBlockSelect";

type BudgetLineDraft = {
  key: string;
  blockId: string;
  periodLabel: string;
  category: string;
  scheduleCode: string;
  budgetAmount: string;
  actualAmount: string;
  committedAmount: string;
  currency: string;
  sourceId: string;
  sourceVersion: string;
};

type BalanceLineDraft = {
  key: string;
  blockId: string;
  accountRef: string;
  balanceType: "arrears" | "reserve" | "operating" | "invoice";
  amount: string;
  outstandingAmount: string;
  asOf: string;
  dueAt: string;
  disputeFlag: boolean;
  hubCaseId: string;
  supplierInvoiceRef: string;
  costScheduleCode: string;
  projectId: string;
  maintenanceRequestId: string;
  sourceId: string;
  sourceVersion: string;
};

type FinanceSummary = {
  budgetVarianceStatus: "Unavailable" | "draft" | "reconciled" | "masked";
  budgetVariance: number | null;
  annualBudget: number | null;
  actualYtd: number | null;
  reserveBalance: number | null;
  arrears: number | null;
  committedTotal: number | null;
  financeMasked?: boolean;
  canViewFinance?: boolean;
  lines: Array<{
    category: string;
    budget: number;
    actual: number;
    committed: number;
    variance: number;
  }>;
};

function newBudgetLine(blockId = ""): BudgetLineDraft {
  return {
    key: `budget-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    blockId,
    periodLabel: "FY2026",
    category: "",
    scheduleCode: "",
    budgetAmount: "",
    actualAmount: "",
    committedAmount: "",
    currency: "GBP",
    sourceId: "",
    sourceVersion: "1",
  };
}

function newBalanceLine(blockId = ""): BalanceLineDraft {
  return {
    key: `balance-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    blockId,
    accountRef: "",
    balanceType: "arrears",
    amount: "",
    outstandingAmount: "",
    asOf: new Date().toISOString().slice(0, 10),
    dueAt: "",
    disputeFlag: false,
    hubCaseId: "",
    supplierInvoiceRef: "",
    costScheduleCode: "",
    projectId: "",
    maintenanceRequestId: "",
    sourceId: "",
    sourceVersion: "1",
  };
}

function formatMoney(value: string | number | null | undefined, masked?: boolean) {
  if (masked) return "••••";
  if (value == null || value === "") return "—";
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return String(value);
  return n.toLocaleString(undefined, {
    style: "currency",
    currency: "GBP",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function formatDate(value?: string | null) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", SHORT_DATE);
}

function KpiCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
   return <MetricSummaryCard label={label} value={value} subLabel={hint} tone="primary" />;
}

export default function FinancePage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const formId = useId();
  const canViewFinance = canViewBmFinance(user?.role);
  const searchParams = useSearch();
  const urlTab = new URLSearchParams(searchParams).get("tab");
  const urlDrawdownId = new URLSearchParams(searchParams).get("drawdownId");
  const urlBalanceId = new URLSearchParams(searchParams).get("balanceId");
  const [financeTab, setFinanceTab] = useState(urlTab || "budgets");
  const [filterBlockId, setFilterBlockId] = useState("");
  const [periodLabel, setPeriodLabel] = useState("");
  const [budgetLines, setBudgetLines] = useState<BudgetLineDraft[]>([newBudgetLine()]);
  const [balanceLines, setBalanceLines] = useState<BalanceLineDraft[]>([newBalanceLine()]);
  const [budgetExpectedTotal, setBudgetExpectedTotal] = useState("");
  const [balanceExpectedTotal, setBalanceExpectedTotal] = useState("");
  const [lastBatchId, setLastBatchId] = useState<string | null>(null);
  const [commitmentBlockId, setCommitmentBlockId] = useState("");
  const [commitmentAmount, setCommitmentAmount] = useState("");
  const [commitmentCategory, setCommitmentCategory] = useState("");
  const [correctionBatchId, setCorrectionBatchId] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");

  // Apportionment
  const [apBlockId, setApBlockId] = useState("");
  const [apSchedule, setApSchedule] = useState("");
  const [apUnit, setApUnit] = useState("");
  const [apBasis, setApBasis] = useState<"percentage" | "fixed" | "area">("percentage");
  const [apPercent, setApPercent] = useState("");
  const [apAmount, setApAmount] = useState("");
  const [apClause, setApClause] = useState("");
  const [apFrom, setApFrom] = useState("");
  const [apTo, setApTo] = useState("");
  const [apNotes, setApNotes] = useState("");
  const [demandBlockId, setDemandBlockId] = useState("");
  const [demandPeriod, setDemandPeriod] = useState("FY2026");
  const [demandAccount, setDemandAccount] = useState("");
  const [demandSchedule, setDemandSchedule] = useState("");
  const [demandAmount, setDemandAmount] = useState("");
  const [demandExternalRef, setDemandExternalRef] = useState("");
  const [demandApportionmentId, setDemandApportionmentId] = useState("");

  // Reserves
  const [reserveBlockId, setReserveBlockId] = useState("");
  const [reserveName, setReserveName] = useState("");
  const [reservePurpose, setReservePurpose] = useState("");
  const [reserveBalance, setReserveBalance] = useState("");
  const [reserveForecast, setReserveForecast] = useState("");
  const [drawdownReserveId, setDrawdownReserveId] = useState("");
  const [drawdownBlockId, setDrawdownBlockId] = useState("");
  const [drawdownAmount, setDrawdownAmount] = useState("");
  const [drawdownPurpose, setDrawdownPurpose] = useState("");
  const [drawdownProjectId, setDrawdownProjectId] = useState("");

  // Year-end
  const [yeBlockId, setYeBlockId] = useState("");
  const [yePeriod, setYePeriod] = useState("FY2026");
  const [yeTitle, setYeTitle] = useState("");

  useEffect(() => {
    if (urlTab) setFinanceTab(urlTab);
  }, [urlTab]);

  useEffect(() => {
    const target = urlDrawdownId
      ? `bm-drawdown-${urlDrawdownId}`
      : urlBalanceId
        ? `bm-balance-${urlBalanceId}`
        : "";
    if (!target) return;
    const timer = window.setTimeout(() => scrollToIvyRecord(target), 80);
    return () => window.clearTimeout(timer);
  }, [urlDrawdownId, urlBalanceId, financeTab]);

  // Hub link
  const [hubLinkBalanceId, setHubLinkBalanceId] = useState("");
  const [hubCaseId, setHubCaseId] = useState("");

  const { data: blocks = [] } = useBmBlocks();
  const blockLabels = useBmBlockLabelMap(blocks);

  const queryFilters = useMemo(() => {
    const params = new URLSearchParams();
    if (filterBlockId) params.set("blockId", filterBlockId);
    if (periodLabel.trim()) params.set("periodLabel", periodLabel.trim());
    const qs = params.toString();
    return qs ? `?${qs}` : "";
  }, [filterBlockId, periodLabel]);

  const blockOnlyQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (filterBlockId) params.set("blockId", filterBlockId);
    const qs = params.toString();
    return qs ? `?${qs}` : "";
  }, [filterBlockId]);

  const balanceQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (filterBlockId) params.set("blockId", filterBlockId);
    return `?${params.toString()}`;
  }, [filterBlockId]);

  const invalidateFinance = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/block-management/finance"] });
  };

  const { data: summary } = useQuery<FinanceSummary>({
    queryKey: ["/api/block-management/finance/summary", filterBlockId, periodLabel],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/finance/summary${queryFilters}`)).json(),
  });

  const { data: budgets = [] } = useQuery<any[]>({
    queryKey: ["/api/block-management/finance/budgets", filterBlockId, periodLabel],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/finance/budgets${queryFilters}`)).json(),
  });

  const { data: balances = [] } = useQuery<any[]>({
    queryKey: ["/api/block-management/finance/balances", filterBlockId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/finance/balances${balanceQuery}`)).json(),
  });

  const { data: commitments = [], refetch: refetchCommitments } = useQuery<any[]>({
    queryKey: ["/api/block-management/finance/commitments", filterBlockId],
    queryFn: async () =>
      (
        await apiRequest("GET", `/api/block-management/finance/commitments${blockOnlyQuery}`)
      ).json(),
  });

  const { data: batches = [] } = useQuery<any[]>({
    queryKey: ["/api/block-management/finance/batches", filterBlockId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/finance/batches${blockOnlyQuery}`)).json(),
  });

  const { data: apportionments = [], refetch: refetchApportionment } = useQuery<any[]>({
    queryKey: ["/api/block-management/finance/apportionment", filterBlockId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/finance/apportionment${blockOnlyQuery}`)).json(),
  });

  const { data: demandPreviews = [], refetch: refetchDemands } = useQuery<any[]>({
    queryKey: ["/api/block-management/finance/demand-previews", filterBlockId],
    queryFn: async () =>
      (
        await apiRequest("GET", `/api/block-management/finance/demand-previews${blockOnlyQuery}`)
      ).json(),
  });

  const { data: reserves = [], refetch: refetchReserves } = useQuery<any[]>({
    queryKey: ["/api/block-management/finance/reserves", filterBlockId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/finance/reserves${blockOnlyQuery}`)).json(),
  });

  const { data: drawdowns = [], refetch: refetchDrawdowns } = useQuery<any[]>({
    queryKey: ["/api/block-management/finance/reserve-drawdowns", filterBlockId],
    queryFn: async () =>
      (
        await apiRequest("GET", `/api/block-management/finance/reserve-drawdowns${blockOnlyQuery}`)
      ).json(),
  });

  const { data: yearEnds = [], refetch: refetchYearEnds } = useQuery<any[]>({
    queryKey: ["/api/block-management/finance/year-end", filterBlockId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/finance/year-end${blockOnlyQuery}`)).json(),
  });

  const masked = !canViewFinance || summary?.financeMasked === true;
  const unavailable =
    !summary || summary.budgetVarianceStatus === "Unavailable" || summary.budgetVarianceStatus === "masked";

  const updateBudgetLine = (key: string, patch: Partial<BudgetLineDraft>) => {
    setBudgetLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
  };

  const updateBalanceLine = (key: string, patch: Partial<BalanceLineDraft>) => {
    setBalanceLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
  };

  const importBudgetsMutation = useMutation({
    mutationFn: async () => {
      const invalid = budgetLines.find(
        (line) =>
          !line.blockId ||
          !line.periodLabel.trim() ||
          !line.category.trim() ||
          !line.budgetAmount.trim() ||
          !line.sourceId.trim() ||
          !line.sourceVersion.trim(),
      );
      if (invalid) {
        throw new Error("Fill block, period, category, budget, and source on every budget line.");
      }
      const payload = budgetLines.map((line) => ({
        blockId: line.blockId,
        periodLabel: line.periodLabel.trim(),
        category: line.category.trim(),
        scheduleCode: line.scheduleCode.trim() || null,
        budgetAmount: line.budgetAmount.trim(),
        actualAmount: line.actualAmount.trim() || null,
        committedAmount: line.committedAmount.trim() || null,
        currency: line.currency.trim() || "GBP",
        sourceId: line.sourceId.trim(),
        sourceVersion: line.sourceVersion.trim(),
      }));
      return (
        await apiRequest("POST", "/api/block-management/finance/import-budgets", {
          lines: payload,
          expectedTotal: budgetExpectedTotal.trim() || null,
          periodLabel: periodLabel.trim() || payload[0]?.periodLabel || null,
        })
      ).json();
    },
    onSuccess: (r) => {
      setLastBatchId(r.batchId);
      invalidateFinance();
      toast({
        title: r.quarantined ? "Budget import quarantined" : "Budget import staged",
        description: r.outOfBalance
          ? "Out-of-balance vs expected total — quarantined."
          : `Inserted ${r.inserted}${r.errors?.length ? `, errors ${r.errors.length}` : ""}.`,
        variant: r.quarantined ? "destructive" : "default",
      });
    },
    onError: (e: Error) =>
      toast({ title: "Could not stage budgets", description: e.message, variant: "destructive" }),
  });

  const importBalancesMutation = useMutation({
    mutationFn: async () => {
      const invalid = balanceLines.find(
        (line) =>
          !line.blockId ||
          !line.accountRef.trim() ||
          !line.amount.trim() ||
          !line.asOf ||
          !line.sourceId.trim() ||
          !line.sourceVersion.trim(),
      );
      if (invalid) {
        throw new Error("Fill block, account, amount, as-of, and source on every balance line.");
      }
      const payload = balanceLines.map((line) => ({
        blockId: line.blockId,
        accountRef: line.accountRef.trim(),
        balanceType: line.balanceType,
        amount: line.amount.trim(),
        outstandingAmount: line.outstandingAmount.trim() || line.amount.trim(),
        asOf: line.asOf,
        dueAt: line.dueAt || null,
        disputeFlag: line.disputeFlag,
        hubCaseId: line.hubCaseId.trim() || null,
        supplierInvoiceRef: line.supplierInvoiceRef.trim() || null,
        costScheduleCode: line.costScheduleCode.trim() || null,
        projectId: line.projectId.trim() || null,
        maintenanceRequestId: line.maintenanceRequestId.trim() || null,
        sourceId: line.sourceId.trim(),
        sourceVersion: line.sourceVersion.trim(),
      }));
      return (
        await apiRequest("POST", "/api/block-management/finance/import-balances", {
          lines: payload,
          expectedTotal: balanceExpectedTotal.trim() || null,
          periodLabel: periodLabel.trim() || null,
        })
      ).json();
    },
    onSuccess: (r) => {
      setLastBatchId(r.batchId);
      invalidateFinance();
      toast({
        title: r.quarantined ? "Balance import quarantined" : "Balance import staged",
        description: r.outOfBalance
          ? "Out-of-balance vs expected total — quarantined."
          : `Inserted ${r.inserted}${r.errors?.length ? `, errors ${r.errors.length}` : ""}.`,
        variant: r.quarantined ? "destructive" : "default",
      });
    },
    onError: (e: Error) =>
      toast({ title: "Could not stage balances", description: e.message, variant: "destructive" }),
  });

  const commitMutation = useMutation({
    mutationFn: async (batchId: string) =>
      apiRequest("POST", `/api/block-management/finance/batches/${batchId}/commit`, {}),
    onSuccess: () => {
      invalidateFinance();
      refetchCommitments();
      toast({ title: "Batch committed" });
    },
    onError: (e: Error) =>
      toast({ title: "Commit failed", description: e.message, variant: "destructive" }),
  });

  const lockMutation = useMutation({
    mutationFn: async (batchId: string) =>
      apiRequest("POST", `/api/block-management/finance/batches/${batchId}/lock`, {}),
    onSuccess: () => {
      invalidateFinance();
      toast({ title: "Period locked" });
    },
    onError: (e: Error) =>
      toast({ title: "Lock failed", description: e.message, variant: "destructive" }),
  });

  const correctionMutation = useMutation({
    mutationFn: async () => {
      if (!correctionBatchId || !correctionReason.trim()) {
        throw new Error("Batch and correction reason are required.");
      }
      return apiRequest(
        "POST",
        `/api/block-management/finance/batches/${correctionBatchId}/authorise-correction`,
        { reason: correctionReason.trim() },
      );
    },
    onSuccess: () => {
      setCorrectionReason("");
      invalidateFinance();
      toast({ title: "Correction authorised — period unlocked" });
    },
    onError: (e: Error) =>
      toast({ title: "Correction failed", description: e.message, variant: "destructive" }),
  });

  const commitmentMutation = useMutation({
    mutationFn: async () => {
      if (!commitmentBlockId || !commitmentAmount.trim()) {
        throw new Error("Block and amount are required.");
      }
      return apiRequest("POST", "/api/block-management/finance/commitments", {
        blockId: commitmentBlockId,
        amount: commitmentAmount.trim(),
        category: commitmentCategory.trim() || null,
      });
    },
    onSuccess: () => {
      setCommitmentAmount("");
      setCommitmentCategory("");
      invalidateFinance();
      refetchCommitments();
      toast({ title: "Commitment added" });
    },
    onError: (e: Error) =>
      toast({ title: "Could not add commitment", description: e.message, variant: "destructive" }),
  });

  const apportionmentMutation = useMutation({
    mutationFn: async () => {
      if (!apBlockId || !apSchedule.trim()) throw new Error("Block and schedule code are required.");
      return apiRequest("POST", "/api/block-management/finance/apportionment", {
        blockId: apBlockId,
        scheduleCode: apSchedule.trim(),
        unitLabel: apUnit.trim() || null,
        shareBasis: apBasis,
        sharePercent: apPercent.trim() || null,
        shareAmount: apAmount.trim() || null,
        sourceClause: apClause.trim() || null,
        effectiveFrom: apFrom || null,
        effectiveTo: apTo || null,
        notes: apNotes.trim() || null,
      });
    },
    onSuccess: () => {
      refetchApportionment();
      toast({ title: "Apportionment preview saved" });
    },
    onError: (e: Error) =>
      toast({ title: "Could not save apportionment", description: e.message, variant: "destructive" }),
  });

  const validateApportionmentMutation = useMutation({
    mutationFn: async (id: string) =>
      apiRequest("POST", `/api/block-management/finance/apportionment/${id}/validate`, {}),
    onSuccess: () => {
      refetchApportionment();
      toast({ title: "Share validated" });
    },
    onError: (e: Error) =>
      toast({ title: "Validation failed", description: e.message, variant: "destructive" }),
  });

  const demandPreviewMutation = useMutation({
    mutationFn: async () => {
      if (!demandBlockId || !demandPeriod.trim() || !demandAmount.trim()) {
        throw new Error("Block, period, and preview amount are required.");
      }
      return apiRequest("POST", "/api/block-management/finance/demand-previews", {
        blockId: demandBlockId,
        periodLabel: demandPeriod.trim(),
        accountRef: demandAccount.trim() || null,
        scheduleCode: demandSchedule.trim() || null,
        previewAmount: demandAmount.trim(),
        externalDemandRef: demandExternalRef.trim() || null,
        apportionmentPreviewId: demandApportionmentId.trim() || null,
      });
    },
    onSuccess: () => {
      setDemandAmount("");
      refetchDemands();
      toast({ title: "Demand preview reference saved (not issued)" });
    },
    onError: (e: Error) =>
      toast({ title: "Could not save demand preview", description: e.message, variant: "destructive" }),
  });

  const reserveMutation = useMutation({
    mutationFn: async () => {
      if (!reserveBlockId || !reserveName.trim() || !reservePurpose.trim() || !reserveBalance.trim()) {
        throw new Error("Block, fund name, restricted purpose, and balance are required.");
      }
      return apiRequest("POST", "/api/block-management/finance/reserves", {
        blockId: reserveBlockId,
        fundName: reserveName.trim(),
        restrictedPurpose: reservePurpose.trim(),
        balanceAmount: reserveBalance.trim(),
        forecastAmount: reserveForecast.trim() || null,
      });
    },
    onSuccess: () => {
      setReserveName("");
      setReservePurpose("");
      setReserveBalance("");
      setReserveForecast("");
      refetchReserves();
      invalidateFinance();
      toast({ title: "Reserve fund recorded" });
    },
    onError: (e: Error) =>
      toast({ title: "Could not save reserve", description: e.message, variant: "destructive" }),
  });

  const drawdownMutation = useMutation({
    mutationFn: async () => {
      if (!drawdownReserveId || !drawdownBlockId || !drawdownAmount.trim() || !drawdownPurpose.trim()) {
        throw new Error("Reserve, block, amount, and purpose are required.");
      }
      return apiRequest("POST", "/api/block-management/finance/reserve-drawdowns", {
        reserveId: drawdownReserveId,
        blockId: drawdownBlockId,
        requestedAmount: drawdownAmount.trim(),
        purpose: drawdownPurpose.trim(),
        projectId: drawdownProjectId.trim() || null,
      });
    },
    onSuccess: () => {
      setDrawdownAmount("");
      setDrawdownPurpose("");
      refetchDrawdowns();
      toast({ title: "Drawdown approval recorded (not a payment)" });
    },
    onError: (e: Error) =>
      toast({ title: "Could not record drawdown", description: e.message, variant: "destructive" }),
  });

  const decideDrawdownMutation = useMutation({
    mutationFn: async ({ id, decision }: { id: string; decision: "approved" | "rejected" }) =>
      apiRequest("POST", `/api/block-management/finance/reserve-drawdowns/${id}/decide`, { decision }),
    onSuccess: () => {
      refetchDrawdowns();
      toast({ title: "Drawdown decision saved" });
    },
    onError: (e: Error) =>
      toast({ title: "Decision failed", description: e.message, variant: "destructive" }),
  });

  const yearEndMutation = useMutation({
    mutationFn: async () => {
      if (!yeBlockId || !yePeriod.trim() || !yeTitle.trim()) {
        throw new Error("Block, period, and title are required.");
      }
      return apiRequest("POST", "/api/block-management/finance/year-end", {
        blockId: yeBlockId,
        periodLabel: yePeriod.trim(),
        title: yeTitle.trim(),
      });
    },
    onSuccess: () => {
      setYeTitle("");
      refetchYearEnds();
      toast({ title: "Year-end statement drafted" });
    },
    onError: (e: Error) =>
      toast({ title: "Could not create statement", description: e.message, variant: "destructive" }),
  });

  const approveYearEndMutation = useMutation({
    mutationFn: async (id: string) =>
      apiRequest("POST", `/api/block-management/finance/year-end/${id}/approve`, {}),
    onSuccess: () => {
      refetchYearEnds();
      toast({ title: "Statement approved" });
    },
    onError: (e: Error) =>
      toast({ title: "Approve failed", description: e.message, variant: "destructive" }),
  });

  const publishYearEndMutation = useMutation({
    mutationFn: async (id: string) =>
      apiRequest("POST", `/api/block-management/finance/year-end/${id}/publish`, {}),
    onSuccess: () => {
      refetchYearEnds();
      toast({ title: "Published to packs (immutable)" });
    },
    onError: (e: Error) =>
      toast({ title: "Publish failed", description: e.message, variant: "destructive" }),
  });

  const hubLinkMutation = useMutation({
    mutationFn: async () => {
      if (!hubLinkBalanceId || !hubCaseId.trim()) throw new Error("Choose a balance and a case first.");
      return apiRequest("PATCH", `/api/block-management/finance/balances/${hubLinkBalanceId}/hub-case`, {
        hubCaseId: hubCaseId.trim(),
      });
    },
    onSuccess: () => {
      setHubCaseId("");
      invalidateFinance();
      toast({ title: "Case linked" });
    },
    onError: (e: Error) =>
      toast({ title: "Link failed", description: e.message, variant: "destructive" }),
  });

  return (
    <BmSection
      icon={PoundSterling}
      title="Service charge finance"
      description="Import service charge figures from your accounts system, compare them with the budget and prepare year-end statements. This never changes rent records or takes payments."
      testId="page-bm-finance"
    >
      {!canViewFinance ? (
        <Card className="surface-glass-panel shadow-card border-amber-500/40 bg-amber-500/5">
          <CardContent className="p-4 sm:p-5">
            <p className="text-sm font-medium">Finance figures masked</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Your role does not include finance-view permission. Monetary amounts are hidden.
            </p>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <BmBlockSelect
          value={filterBlockId}
          onValueChange={setFilterBlockId}
          label="Filter block"
          optional
        />
        <div className="space-y-2">
          <Label htmlFor={`${formId}-period-filter`}>Filter period</Label>
          <Input
            id={`${formId}-period-filter`}
            value={periodLabel}
            onChange={(e) => setPeriodLabel(e.target.value)}
            placeholder="FY2026"
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Annual budget"
          value={
            masked
              ? "••••"
              : unavailable
                ? "Unavailable"
                : formatMoney(summary?.annualBudget)
          }
          hint={
            masked
              ? "You don’t have permission to see this"
              : unavailable
                ? "Import service charge figures to see this."
                : undefined
          }
        />
        <KpiCard
          label="Actual YTD"
          value={masked ? "••••" : unavailable ? "Unavailable" : formatMoney(summary?.actualYtd)}
        />
        <KpiCard
          label="Reserve balance"
          value={
            masked
              ? "••••"
              : summary?.reserveBalance == null
                ? "Unavailable"
                : formatMoney(summary.reserveBalance)
          }
        />
        <KpiCard
          label="Arrears"
          value={
            masked ? "••••" : summary?.arrears == null ? "Unavailable" : formatMoney(summary.arrears)
          }
        />
      </div>

      {lastBatchId ? (
        <Card className="surface-glass-panel shadow-card">
          <CardContent className="p-4 sm:p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">
                Last staged batch
              </p>
              <p className="mt-1 text-sm font-medium break-all">{lastBatchId}</p>
            </div>
            <Button
              className="shrink-0 self-end sm:self-auto"
              disabled={commitMutation.isPending}
              onClick={() => commitMutation.mutate(lastBatchId)}
            >
              {commitMutation.isPending ? "Committing…" : "Commit batch"}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Tabs value={financeTab} onValueChange={setFinanceTab} className="space-y-4">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="budgets">Budgets & schedules</TabsTrigger>
          <TabsTrigger value="apportionment">Apportionment & demand</TabsTrigger>
          <TabsTrigger value="receipts">Receipts / arrears</TabsTrigger>
          <TabsTrigger value="reserves">Reserves</TabsTrigger>
          <TabsTrigger value="reconciliation">Reconciliation</TabsTrigger>
          <TabsTrigger value="year-end">Year-end</TabsTrigger>
        </TabsList>

        {/* ---- Budgets & schedules ---- */}
        <TabsContent value="budgets" className="space-y-4">
          {!summary?.lines?.length ? (
            <BmEmptyState
              icon={PoundSterling}
              title="No committed budgets"
              description="Import and confirm budget lines to see how each category compares."
            />
          ) : (
            <BmPanel
              title="Budget variance by category"
              description={
                summary.budgetVariance != null && !masked
                  ? `Portfolio variance ${formatMoney(summary.budgetVariance)} · committed ${formatMoney(summary.committedTotal)}`
                  : masked
                    ? "Amounts masked"
                    : undefined
              }
            >
              <div className="overflow-x-auto -mx-1">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Category</th>
                      <th className="px-3 py-2 font-medium text-right">Budget</th>
                      <th className="px-3 py-2 font-medium text-right">Actual</th>
                      <th className="px-3 py-2 font-medium text-right">Committed</th>
                      <th className="px-3 py-2 font-medium text-right">Variance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.lines.map((row) => (
                      <tr key={row.category} className="border-b last:border-0">
                        <td className="px-3 py-2.5 font-medium">{row.category}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(row.budget, masked)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(row.actual, masked)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                          {formatMoney(row.committed, masked)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(row.variance, masked)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </BmPanel>
          )}

          {budgets.length > 0 ? (
            <BmPanel title="Budget lines" description="Schedule, currency, approval and where each figure came from.">
              <div className="overflow-x-auto -mx-1">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Category</th>
                      <th className="px-3 py-2 font-medium">Schedule</th>
                      <th className="px-3 py-2 font-medium">Currency</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium text-right">Budget</th>
                      <th className="px-3 py-2 font-medium text-right">Committed</th>
                      <th className="px-3 py-2 font-medium text-right">Variance</th>
                      <th className="px-3 py-2 font-medium">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {budgets.map((b) => (
                      <tr key={b.id} className="border-b last:border-0">
                        <td className="px-3 py-2.5 font-medium">{b.category}</td>
                        <td className="px-3 py-2.5">{b.scheduleCode || "—"}</td>
                        <td className="px-3 py-2.5">{b.currency || "GBP"}</td>
                        <td className="px-3 py-2.5">
                          <BmMetaChip>{b.approvalStatus}</BmMetaChip>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(b.budgetAmount, masked || b.financeMasked)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(b.committedAmount, masked || b.financeMasked)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(b.variance, masked || b.financeMasked)}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-muted-foreground">
                          {b.sourceId}:{b.sourceVersion}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </BmPanel>
          ) : null}

          <BmPanel
            title="Import budget lines"
            description="Budgets and actual spend from your accounts system. Rent records are not changed."
          >
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 max-w-md">
                <div className="space-y-2">
                  <Label>Expected batch total (optional)</Label>
                  <Input
                    inputMode="decimal"
                    value={budgetExpectedTotal}
                    onChange={(e) => setBudgetExpectedTotal(e.target.value)}
                    placeholder="Quarantine if mismatch"
                  />
                </div>
              </div>
              {budgetLines.map((line, index) => (
                <div
                  key={line.key}
                  className="rounded-lg border border-border/80 bg-muted/10 p-3 sm:p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">Budget line {index + 1}</p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={budgetLines.length <= 1}
                      onClick={() =>
                        setBudgetLines((current) =>
                          current.length <= 1
                            ? current
                            : current.filter((row) => row.key !== line.key),
                        )
                      }
                    >
                      <Trash2 className="h-4 w-4 mr-1.5" />
                      Remove
                    </Button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    <BmBlockSelect
                      value={line.blockId}
                      onValueChange={(blockId) => updateBudgetLine(line.key, { blockId })}
                    />
                    <div className="space-y-2">
                      <Label>Period</Label>
                      <Input
                        value={line.periodLabel}
                        onChange={(e) =>
                          updateBudgetLine(line.key, { periodLabel: e.target.value })
                        }
                        placeholder="FY2026"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Category</Label>
                      <Input
                        value={line.category}
                        onChange={(e) => updateBudgetLine(line.key, { category: e.target.value })}
                        placeholder="Cleaning"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Schedule code</Label>
                      <Input
                        value={line.scheduleCode}
                        onChange={(e) =>
                          updateBudgetLine(line.key, { scheduleCode: e.target.value })
                        }
                        placeholder="SCH-A"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Currency</Label>
                      <Input
                        value={line.currency}
                        onChange={(e) => updateBudgetLine(line.key, { currency: e.target.value })}
                        placeholder="GBP"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Budget amount</Label>
                      <Input
                        inputMode="decimal"
                        value={line.budgetAmount}
                        onChange={(e) =>
                          updateBudgetLine(line.key, { budgetAmount: e.target.value })
                        }
                        placeholder="18000.00"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Actual amount (optional)</Label>
                      <Input
                        inputMode="decimal"
                        value={line.actualAmount}
                        onChange={(e) =>
                          updateBudgetLine(line.key, { actualAmount: e.target.value })
                        }
                        placeholder="17600.00"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Committed amount (optional)</Label>
                      <Input
                        inputMode="decimal"
                        value={line.committedAmount}
                        onChange={(e) =>
                          updateBudgetLine(line.key, { committedAmount: e.target.value })
                        }
                        placeholder="1200.00"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Reference in your accounts system</Label>
                      <Input
                        value={line.sourceId}
                        onChange={(e) => updateBudgetLine(line.key, { sourceId: e.target.value })}
                        placeholder="sc-1"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Source version</Label>
                      <Input
                        value={line.sourceVersion}
                        onChange={(e) =>
                          updateBudgetLine(line.key, { sourceVersion: e.target.value })
                        }
                        placeholder="1"
                      />
                    </div>
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setBudgetLines((current) => [
                      ...current,
                      newBudgetLine(current[0]?.blockId || filterBlockId),
                    ])
                  }
                >
                  <Plus className="h-4 w-4 mr-1.5" />
                  Add budget line
                </Button>
                <Button
                  disabled={importBudgetsMutation.isPending}
                  onClick={() => importBudgetsMutation.mutate()}
                >
                  {importBudgetsMutation.isPending ? "Staging…" : "Stage budget import"}
                </Button>
              </div>
            </div>
          </BmPanel>

          <BmPanel
            title="Add open commitment"
            description="For tracking only. This is not a payment and never moves client money."
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
              <BmBlockSelect value={commitmentBlockId} onValueChange={setCommitmentBlockId} />
              <div className="space-y-2">
                <Label>Amount</Label>
                <Input
                  inputMode="decimal"
                  value={commitmentAmount}
                  onChange={(e) => setCommitmentAmount(e.target.value)}
                  placeholder="1200.00"
                />
              </div>
              <div className="space-y-2">
                <Label>Category (optional)</Label>
                <Input
                  value={commitmentCategory}
                  onChange={(e) => setCommitmentCategory(e.target.value)}
                  placeholder="Lift maintenance"
                />
              </div>
              <Button
                className="w-full"
                disabled={commitmentMutation.isPending}
                onClick={() => commitmentMutation.mutate()}
              >
                {commitmentMutation.isPending ? "Saving…" : "Add commitment"}
              </Button>
            </div>
            {commitments.length > 0 ? (
              <div className="mt-4 overflow-x-auto -mx-1">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Category</th>
                      <th className="px-3 py-2 font-medium">Block</th>
                      <th className="px-3 py-2 font-medium text-right">Amount</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {commitments.map((c) => (
                      <tr key={c.id} className="border-b last:border-0">
                        <td className="px-3 py-2.5 font-medium">{c.category || "Uncategorised"}</td>
                        <td className="px-3 py-2.5 text-muted-foreground">
                          {blockLabels.get(c.blockId) || c.blockId}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(c.amount, masked || c.financeMasked)}
                        </td>
                        <td className="px-3 py-2.5 capitalize">{c.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </BmPanel>
        </TabsContent>

        {/* ---- Apportionment & demand preview ---- */}
        <TabsContent value="apportionment" className="space-y-4">
          <BmPanel
            title="Apportionment preview"
            description="How costs are shared between leases. A reviewer confirms the percentages. No demands are sent."
          >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <BmBlockSelect value={apBlockId} onValueChange={setApBlockId} />
              <div className="space-y-2">
                <Label>Schedule code</Label>
                <Input value={apSchedule} onChange={(e) => setApSchedule(e.target.value)} placeholder="SCH-A" />
              </div>
              <div className="space-y-2">
                <Label>Unit label</Label>
                <Input value={apUnit} onChange={(e) => setApUnit(e.target.value)} placeholder="Flat 12" />
              </div>
              <div className="space-y-2">
                <Label>Share basis</Label>
                <Select value={apBasis} onValueChange={(v: "percentage" | "fixed" | "area") => setApBasis(v)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="percentage">Percentage</SelectItem>
                    <SelectItem value="fixed">Fixed</SelectItem>
                    <SelectItem value="area">Area</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Share %</Label>
                <Input inputMode="decimal" value={apPercent} onChange={(e) => setApPercent(e.target.value)} placeholder="2.5" />
              </div>
              <div className="space-y-2">
                <Label>Share amount</Label>
                <Input inputMode="decimal" value={apAmount} onChange={(e) => setApAmount(e.target.value)} placeholder="450.00" />
              </div>
              <div className="space-y-2">
                <Label>Effective from</Label>
                <Input type="date" value={apFrom} onChange={(e) => setApFrom(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Effective to</Label>
                <Input type="date" value={apTo} onChange={(e) => setApTo(e.target.value)} />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Source clause</Label>
                <Input value={apClause} onChange={(e) => setApClause(e.target.value)} placeholder="Lease sch. 3 cl. 2" />
              </div>
              <div className="space-y-2 sm:col-span-2 xl:col-span-3">
                <Label>Notes</Label>
                <Textarea value={apNotes} onChange={(e) => setApNotes(e.target.value)} rows={2} />
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <Button disabled={apportionmentMutation.isPending} onClick={() => apportionmentMutation.mutate()}>
                {apportionmentMutation.isPending ? "Saving…" : "Save apportionment preview"}
              </Button>
            </div>
          </BmPanel>

          {apportionments.length === 0 ? (
            <BmEmptyState
              icon={PoundSterling}
              title="No apportionment previews"
              description="Add how a cost is shared, ready for review."
            />
          ) : (
            <BmPanel title="Apportionment records">
              <div className="overflow-x-auto -mx-1">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Schedule</th>
                      <th className="px-3 py-2 font-medium">Unit</th>
                      <th className="px-3 py-2 font-medium">Basis</th>
                      <th className="px-3 py-2 font-medium text-right">Share %</th>
                      <th className="px-3 py-2 font-medium text-right">Validated %</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium" />
                    </tr>
                  </thead>
                  <tbody>
                    {apportionments.map((a) => (
                      <tr key={a.id} className="border-b last:border-0">
                        <td className="px-3 py-2.5 font-medium">{a.scheduleCode}</td>
                        <td className="px-3 py-2.5">{a.unitLabel || "—"}</td>
                        <td className="px-3 py-2.5 capitalize">{a.shareBasis}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {masked || a.financeMasked ? "••••" : a.sharePercent ?? "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {masked || a.financeMasked ? "••••" : a.validatedPercent ?? "—"}
                        </td>
                        <td className="px-3 py-2.5">
                          <BmMetaChip>{a.status}</BmMetaChip>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {a.status !== "validated" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={validateApportionmentMutation.isPending}
                              onClick={() => validateApportionmentMutation.mutate(a.id)}
                            >
                              Validate
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">Reviewed</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </BmPanel>
          )}

          <BmPanel
            title="Demand preview reference"
            description="A preview only. Demands and payments are not sent from here."
          >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <BmBlockSelect value={demandBlockId} onValueChange={setDemandBlockId} />
              <div className="space-y-2">
                <Label>Period</Label>
                <Input value={demandPeriod} onChange={(e) => setDemandPeriod(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Account ref</Label>
                <Input value={demandAccount} onChange={(e) => setDemandAccount(e.target.value)} placeholder="ACC-001" />
              </div>
              <div className="space-y-2">
                <Label>Schedule code</Label>
                <Input value={demandSchedule} onChange={(e) => setDemandSchedule(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Preview amount</Label>
                <Input inputMode="decimal" value={demandAmount} onChange={(e) => setDemandAmount(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>External demand ref</Label>
                <Input
                  value={demandExternalRef}
                  onChange={(e) => setDemandExternalRef(e.target.value)}
                  placeholder="EXT-DEM-001"
                />
              </div>
              <div className="space-y-2">
                <Label>Apportionment preview ID (optional)</Label>
                <Input
                  value={demandApportionmentId}
                  onChange={(e) => setDemandApportionmentId(e.target.value)}
                  placeholder="Link to validated share"
                />
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <Button disabled={demandPreviewMutation.isPending} onClick={() => demandPreviewMutation.mutate()}>
                {demandPreviewMutation.isPending ? "Saving…" : "Save demand preview"}
              </Button>
            </div>
            {demandPreviews.length > 0 ? (
              <div className="mt-4 overflow-x-auto -mx-1">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Period</th>
                      <th className="px-3 py-2 font-medium">Account</th>
                      <th className="px-3 py-2 font-medium text-right">Amount</th>
                      <th className="px-3 py-2 font-medium">External ref</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {demandPreviews.map((d) => (
                      <tr key={d.id} className="border-b last:border-0">
                        <td className="px-3 py-2.5">{d.periodLabel}</td>
                        <td className="px-3 py-2.5">{d.accountRef || "—"}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(d.previewAmount, masked || d.financeMasked)}
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground">{d.externalDemandRef || "—"}</td>
                        <td className="px-3 py-2.5">
                          <BmMetaChip>{d.status}</BmMetaChip>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </BmPanel>
        </TabsContent>

        {/* ---- Receipts / arrears & invoices ---- */}
        <TabsContent value="receipts" className="space-y-4">
          <BmPanel
            title="Import balances / invoices"
            description="Arrears, reserves, operating balances and supplier invoices from your accounts system."
          >
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 max-w-md">
                <div className="space-y-2">
                  <Label>Expected batch total (optional)</Label>
                  <Input
                    inputMode="decimal"
                    value={balanceExpectedTotal}
                    onChange={(e) => setBalanceExpectedTotal(e.target.value)}
                    placeholder="Quarantine if mismatch"
                  />
                </div>
              </div>
              {balanceLines.map((line, index) => (
                <div
                  key={line.key}
                  className="rounded-lg border border-border/80 bg-muted/10 p-3 sm:p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">Balance line {index + 1}</p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={balanceLines.length <= 1}
                      onClick={() =>
                        setBalanceLines((current) =>
                          current.length <= 1
                            ? current
                            : current.filter((row) => row.key !== line.key),
                        )
                      }
                    >
                      <Trash2 className="h-4 w-4 mr-1.5" />
                      Remove
                    </Button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    <BmBlockSelect
                      value={line.blockId}
                      onValueChange={(blockId) => updateBalanceLine(line.key, { blockId })}
                    />
                    <div className="space-y-2">
                      <Label>Account reference</Label>
                      <Input
                        value={line.accountRef}
                        onChange={(e) => updateBalanceLine(line.key, { accountRef: e.target.value })}
                        placeholder="RES-001"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Balance type</Label>
                      <Select
                        value={line.balanceType}
                        onValueChange={(
                          value: "arrears" | "reserve" | "operating" | "invoice",
                        ) => updateBalanceLine(line.key, { balanceType: value })}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="arrears">Arrears</SelectItem>
                          <SelectItem value="reserve">Reserve</SelectItem>
                          <SelectItem value="operating">Operating</SelectItem>
                          <SelectItem value="invoice">Supplier invoice</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Amount</Label>
                      <Input
                        inputMode="decimal"
                        value={line.amount}
                        onChange={(e) => updateBalanceLine(line.key, { amount: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Outstanding</Label>
                      <Input
                        inputMode="decimal"
                        value={line.outstandingAmount}
                        onChange={(e) =>
                          updateBalanceLine(line.key, { outstandingAmount: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>As of</Label>
                      <Input
                        type="date"
                        value={line.asOf}
                        onChange={(e) => updateBalanceLine(line.key, { asOf: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Due</Label>
                      <Input
                        type="date"
                        value={line.dueAt}
                        onChange={(e) => updateBalanceLine(line.key, { dueAt: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Supplier invoice ref</Label>
                      <Input
                        value={line.supplierInvoiceRef}
                        onChange={(e) =>
                          updateBalanceLine(line.key, { supplierInvoiceRef: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Cost schedule</Label>
                      <Input
                        value={line.costScheduleCode}
                        onChange={(e) =>
                          updateBalanceLine(line.key, { costScheduleCode: e.target.value })
                        }
                      />
                    </div>
                    <BmRecordPicker
                      source="project"
                      label="Project"
                      blockId={line.blockId}
                      value={line.projectId}
                      onValueChange={(projectId) => updateBalanceLine(line.key, { projectId })}
                    />
                    <BmRecordPicker
                      source="job"
                      label="Maintenance job"
                      blockId={line.blockId}
                      value={line.maintenanceRequestId}
                      onValueChange={(maintenanceRequestId) =>
                        updateBalanceLine(line.key, { maintenanceRequestId })
                      }
                    />
                    <BmRecordPicker
                      source="case"
                      label="Inbox case"
                      value={line.hubCaseId}
                      onValueChange={(hubCaseId) => updateBalanceLine(line.key, { hubCaseId })}
                    />
                    <div className="space-y-2">
                      <Label>Reference in your accounts system</Label>
                      <Input
                        value={line.sourceId}
                        onChange={(e) => updateBalanceLine(line.key, { sourceId: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Source version</Label>
                      <Input
                        value={line.sourceVersion}
                        onChange={(e) =>
                          updateBalanceLine(line.key, { sourceVersion: e.target.value })
                        }
                      />
                    </div>
                    <div className="flex items-center gap-2 pt-6">
                      <Checkbox
                        checked={line.disputeFlag}
                        onCheckedChange={(v) =>
                          updateBalanceLine(line.key, { disputeFlag: !!v })
                        }
                        id={`${line.key}-dispute`}
                      />
                      <Label htmlFor={`${line.key}-dispute`}>Dispute / payment plan flag</Label>
                    </div>
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setBalanceLines((current) => [
                      ...current,
                      newBalanceLine(current[0]?.blockId || filterBlockId),
                    ])
                  }
                >
                  <Plus className="h-4 w-4 mr-1.5" />
                  Add balance line
                </Button>
                <Button
                  disabled={importBalancesMutation.isPending}
                  onClick={() => importBalancesMutation.mutate()}
                >
                  {importBalancesMutation.isPending ? "Staging…" : "Stage balance import"}
                </Button>
              </div>
            </div>
          </BmPanel>

          <BmPanel title="Link an Inbox case to a balance">
            <div className="grid gap-3 sm:grid-cols-3 items-end">
              <div className="space-y-2">
                <Label>Balance</Label>
                <SearchableSelect
                  options={balances.map((b) => ({
                    value: b.id,
                    label: `${b.accountRef} · ${b.balanceType} · ${formatMoney(b.amount, masked || b.financeMasked)}`,
                  }))}
                  value={hubLinkBalanceId}
                  onValueChange={setHubLinkBalanceId}
                  placeholder="Choose a balance"
                  searchPlaceholder="Search by account…"
                  emptyText="No balances yet."
                  data-testid="select-link-balance"
                />
              </div>
              <BmRecordPicker
                source="case"
                label="Inbox case"
                value={hubCaseId}
                onValueChange={setHubCaseId}
                data-testid="select-link-case"
              />
              <Button disabled={hubLinkMutation.isPending} onClick={() => hubLinkMutation.mutate()}>
                {hubLinkMutation.isPending ? "Linking…" : "Link case"}
              </Button>
            </div>
          </BmPanel>

          {balances.length === 0 ? (
            <BmEmptyState
              icon={PoundSterling}
              title="No balances yet"
              description="Import arrears or invoice lines, then confirm the import."
            />
          ) : (
            <BmPanel title="Balances & invoices">
              <div className="overflow-x-auto -mx-1">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Type</th>
                      <th className="px-3 py-2 font-medium">Account</th>
                      <th className="px-3 py-2 font-medium text-right">Amount</th>
                      <th className="px-3 py-2 font-medium text-right">Outstanding</th>
                      <th className="px-3 py-2 font-medium">As of</th>
                      <th className="px-3 py-2 font-medium">Due</th>
                      <th className="px-3 py-2 font-medium">Dispute</th>
                      <th className="px-3 py-2 font-medium">Invoice / job</th>
                      <th className="px-3 py-2 font-medium">Case</th>
                    </tr>
                  </thead>
                  <tbody>
                    {balances.map((b) => (
                      <tr
                        key={b.id}
                        id={`bm-balance-${b.id}`}
                        className={`border-b last:border-0 ${urlBalanceId === b.id ? "bg-amber-50" : ""}`}
                      >
                        <td className="px-3 py-2.5 capitalize">{b.balanceType}</td>
                        <td className="px-3 py-2.5 font-medium">{b.accountRef}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(b.amount, masked || b.financeMasked)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(b.outstandingAmount, masked || b.financeMasked)}
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground">{formatDate(b.asOf)}</td>
                        <td className="px-3 py-2.5 text-muted-foreground">{formatDate(b.dueAt)}</td>
                        <td className="px-3 py-2.5">{b.disputeFlag ? "Yes" : "—"}</td>
                        <td className="px-3 py-2.5 text-xs text-muted-foreground">
                          {[
                            b.supplierInvoiceRef,
                            b.projectId && "Project linked",
                            b.maintenanceRequestId && "Job linked",
                          ]
                            .filter(Boolean)
                            .join(" · ") || "—"}
                        </td>
                        <td className="px-3 py-2.5">
                          {b.hubCaseId ? (
                            <ContextualLink
                              href={`/communications/cases/${b.hubCaseId}`}
                              fromLabel="Service charge finance"
                              trail={[
                                { href: "/block-management", label: "Block Management" },
                                { href: "/block-management/finance", label: "Service charge finance" },
                              ]}
                            >
                              Case
                            </ContextualLink>
                          ) : (
                            <button
                              type="button"
                              className="text-xs text-primary underline-offset-2 hover:underline"
                              onClick={() => setHubLinkBalanceId(b.id)}
                            >
                              Link
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </BmPanel>
          )}
        </TabsContent>

        {/* ---- Reserves ---- */}
        <TabsContent value="reserves" className="space-y-4">
          <BmPanel
            title="Record reserve fund"
            description="What the fund is for and its forecast. Withdrawals here are approval records, not payments."
          >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <BmBlockSelect value={reserveBlockId} onValueChange={setReserveBlockId} />
              <div className="space-y-2">
                <Label>Fund name</Label>
                <Input value={reserveName} onChange={(e) => setReserveName(e.target.value)} placeholder="Sinking fund" />
              </div>
              <div className="space-y-2">
                <Label>Balance</Label>
                <Input inputMode="decimal" value={reserveBalance} onChange={(e) => setReserveBalance(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Forecast</Label>
                <Input inputMode="decimal" value={reserveForecast} onChange={(e) => setReserveForecast(e.target.value)} />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Restricted purpose</Label>
                <Textarea
                  value={reservePurpose}
                  onChange={(e) => setReservePurpose(e.target.value)}
                  rows={2}
                  placeholder="Roof renewals only"
                />
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <Button disabled={reserveMutation.isPending} onClick={() => reserveMutation.mutate()}>
                {reserveMutation.isPending ? "Saving…" : "Save reserve"}
              </Button>
            </div>
          </BmPanel>

          {reserves.length === 0 ? (
            <BmEmptyState icon={PoundSterling} title="No reserves" description="Add a reserve fund to start." />
          ) : (
            <BmPanel title="Reserve funds">
              <div className="overflow-x-auto -mx-1">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Fund</th>
                      <th className="px-3 py-2 font-medium">Purpose</th>
                      <th className="px-3 py-2 font-medium text-right">Balance</th>
                      <th className="px-3 py-2 font-medium text-right">Forecast</th>
                      <th className="px-3 py-2 font-medium">Block</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reserves.map((r) => (
                      <tr key={r.id} className="border-b last:border-0">
                        <td className="px-3 py-2.5 font-medium">{r.fundName}</td>
                        <td className="px-3 py-2.5 text-muted-foreground max-w-xs truncate">
                          {r.restrictedPurpose}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(r.balanceAmount, masked || r.financeMasked)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(r.forecastAmount, masked || r.financeMasked)}
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground">
                          {blockLabels.get(r.blockId) || r.blockId}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </BmPanel>
          )}

          <BmPanel title="Record a withdrawal approval" description="Approval only. No payment is made.">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <div className="space-y-2">
                <Label>Reserve</Label>
                <Select value={drawdownReserveId} onValueChange={setDrawdownReserveId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select reserve" />
                  </SelectTrigger>
                  <SelectContent>
                    {reserves.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.fundName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <BmBlockSelect value={drawdownBlockId} onValueChange={setDrawdownBlockId} />
              <div className="space-y-2">
                <Label>Requested amount</Label>
                <Input
                  inputMode="decimal"
                  value={drawdownAmount}
                  onChange={(e) => setDrawdownAmount(e.target.value)}
                />
              </div>
              <BmRecordPicker
                source="project"
                label="Project (optional)"
                blockId={drawdownBlockId}
                value={drawdownProjectId}
                onValueChange={setDrawdownProjectId}
              />
              <div className="space-y-2 sm:col-span-2">
                <Label>Purpose</Label>
                <Textarea
                  value={drawdownPurpose}
                  onChange={(e) => setDrawdownPurpose(e.target.value)}
                  rows={2}
                />
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <Button disabled={drawdownMutation.isPending} onClick={() => drawdownMutation.mutate()}>
                {drawdownMutation.isPending ? "Saving…" : "Record drawdown approval"}
              </Button>
            </div>
            {drawdowns.length > 0 ? (
              <div className="mt-4 overflow-x-auto -mx-1">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Purpose</th>
                      <th className="px-3 py-2 font-medium text-right">Amount</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium" />
                    </tr>
                  </thead>
                  <tbody>
                    {drawdowns.map((d) => (
                      <tr
                        key={d.id}
                        id={`bm-drawdown-${d.id}`}
                        className={`border-b last:border-0 ${urlDrawdownId === d.id ? "bg-amber-50" : ""}`}
                      >
                        <td className="px-3 py-2.5">{d.purpose}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(d.requestedAmount, masked || d.financeMasked)}
                        </td>
                        <td className="px-3 py-2.5">
                          <BmMetaChip>{d.status}</BmMetaChip>
                        </td>
                        <td className="px-3 py-2.5 text-right space-x-2">
                          {d.status === "pending" ? (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  decideDrawdownMutation.mutate({ id: d.id, decision: "approved" })
                                }
                              >
                                Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  decideDrawdownMutation.mutate({ id: d.id, decision: "rejected" })
                                }
                              >
                                Reject
                              </Button>
                            </>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </BmPanel>
        </TabsContent>

        {/* ---- Reconciliation ---- */}
        <TabsContent value="reconciliation" className="space-y-4">
          <BmPanel
            title="Import batches"
            description="Shows the status of each import. Imports that don’t balance are held back for checking."
          >
            {batches.length === 0 ? (
              <BmEmptyState
                icon={PoundSterling}
                title="No batches"
                description="Import a budget or balances to start."
              />
            ) : (
              <div className="overflow-x-auto -mx-1">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Batch</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Freshness</th>
                      <th className="px-3 py-2 font-medium">Period</th>
                      <th className="px-3 py-2 font-medium text-right">Expected</th>
                      <th className="px-3 py-2 font-medium text-right">Imported</th>
                      <th className="px-3 py-2 font-medium">Locked</th>
                      <th className="px-3 py-2 font-medium" />
                    </tr>
                  </thead>
                  <tbody>
                    {batches.map((b) => (
                      <tr key={b.id} className="border-b last:border-0">
                        <td className="px-3 py-2.5 font-mono text-xs break-all max-w-[10rem]">{b.id}</td>
                        <td className="px-3 py-2.5">
                          <BmMetaChip>{b.status}</BmMetaChip>
                        </td>
                        <td className="px-3 py-2.5">
                          <BmMetaChip>{b.freshnessLabel || b.externalStatus || "—"}</BmMetaChip>
                        </td>
                        <td className="px-3 py-2.5">{b.periodLabel || "—"}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(b.expectedTotal, masked || b.financeMasked)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(b.importedTotal, masked || b.financeMasked)}
                        </td>
                        <td className="px-3 py-2.5">{b.periodLocked ? "Yes" : "—"}</td>
                        <td className="px-3 py-2.5 text-right space-x-1 whitespace-nowrap">
                          {b.status === "staged" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={commitMutation.isPending}
                              onClick={() => commitMutation.mutate(b.id)}
                            >
                              Commit
                            </Button>
                          ) : null}
                          {b.status === "committed" && !b.periodLocked ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={lockMutation.isPending}
                              onClick={() => lockMutation.mutate(b.id)}
                            >
                              Lock period
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setCorrectionBatchId(b.id)}
                          >
                            Correct
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </BmPanel>

          <BmPanel
            title="Correct a locked period"
            description="Unlock a locked or held-back period and record why. Make the correction itself in your accounts system."
          >
            <div className="grid gap-3 sm:grid-cols-2 items-end">
              <div className="space-y-2">
                <Label>Import reference</Label>
                <Input
                  value={correctionBatchId}
                  onChange={(e) => setCorrectionBatchId(e.target.value)}
                  placeholder="Press Correct on an import, or paste its reference"
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Correction reason</Label>
                <Textarea
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                  rows={2}
                  placeholder="Authorised external correction…"
                />
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <Button disabled={correctionMutation.isPending} onClick={() => correctionMutation.mutate()}>
                {correctionMutation.isPending ? "Authorising…" : "Authorise correction"}
              </Button>
            </div>
          </BmPanel>
        </TabsContent>

        {/* ---- Year-end ---- */}
        <TabsContent value="year-end" className="space-y-4">
          <BmPanel
            title="Year-end statement"
            description="Approve, then publish to client reports. Published statements can’t be changed."
          >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <BmBlockSelect value={yeBlockId} onValueChange={setYeBlockId} />
              <div className="space-y-2">
                <Label>Period</Label>
                <Input value={yePeriod} onChange={(e) => setYePeriod(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Title</Label>
                <Input
                  value={yeTitle}
                  onChange={(e) => setYeTitle(e.target.value)}
                  placeholder="FY2026 SC year-end accounts"
                />
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <Button disabled={yearEndMutation.isPending} onClick={() => yearEndMutation.mutate()}>
                {yearEndMutation.isPending ? "Creating…" : "Create draft statement"}
              </Button>
            </div>
          </BmPanel>

          {yearEnds.length === 0 ? (
            <BmEmptyState
              icon={PoundSterling}
              title="No year-end statements"
              description="Create a statement for a period to start."
            />
          ) : (
            <BmPanel title="Statements">
              <div className="overflow-x-auto -mx-1">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Title</th>
                      <th className="px-3 py-2 font-medium">Period</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Published</th>
                      <th className="px-3 py-2 font-medium">Pack</th>
                      <th className="px-3 py-2 font-medium" />
                    </tr>
                  </thead>
                  <tbody>
                    {yearEnds.map((y) => (
                      <tr key={y.id} className="border-b last:border-0">
                        <td className="px-3 py-2.5 font-medium">{y.title}</td>
                        <td className="px-3 py-2.5">{y.periodLabel}</td>
                        <td className="px-3 py-2.5">
                          <BmMetaChip>{y.status}</BmMetaChip>
                          {y.immutable ? <BmMetaChip className="ml-1">Immutable</BmMetaChip> : null}
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground">{formatDate(y.publishedAt)}</td>
                        <td className="px-3 py-2.5 text-xs text-muted-foreground">
                          {y.clientPackId || "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right space-x-1 whitespace-nowrap">
                          {y.status === "draft" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={approveYearEndMutation.isPending}
                              onClick={() => approveYearEndMutation.mutate(y.id)}
                            >
                              Approve
                            </Button>
                          ) : null}
                          {y.status === "approved" ? (
                            <Button
                              size="sm"
                              disabled={publishYearEndMutation.isPending}
                              onClick={() => publishYearEndMutation.mutate(y.id)}
                            >
                              Publish to packs
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </BmPanel>
          )}
        </TabsContent>
      </Tabs>
    </BmSection>
  );
}
