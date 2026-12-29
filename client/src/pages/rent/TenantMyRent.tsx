import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CircleCheck,
  Clock,
  Gauge,
  Info,
  List,
  PoundSterling,
  Receipt,
  Send,
  Wallet,
} from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { formatGbpMinor } from "@shared/rentSchema";
import {
  chargeWhenLabel,
  dueDayHint,
  formatHandoffDate,
  nextDueHint,
  nextDueProgress,
  rentChargeTitle,
  tenantRentBucket,
} from "@/lib/tenantPortalRent";
import {
  TenantBand,
  TenantEmpty,
  TenantFilterTiles,
  TenantKpi,
  TenantLoading,
  TenantPage,
  TenantPageHeader,
} from "@/components/tenant/tenantUi";

function money(minor: number | null | undefined) {
  return formatGbpMinor(Number(minor) || 0);
}

type RentFilter = "all" | "overdue" | "scheduled" | "paid";

const STATUS_UI: Record<
  string,
  { label: string; bg: string; fg: string; Icon: typeof Clock }
> = {
  overdue: { label: "Overdue", bg: "#FCDDDF", fg: "#A81E24", Icon: Clock },
  scheduled: { label: "Scheduled", bg: "#CFF4F1", fg: "#025E59", Icon: Calendar },
  paid: { label: "Paid", bg: "#E6F6EC", fg: "#1F6B3A", Icon: CircleCheck },
  other: { label: "Adjusted", bg: "#E3E8EF", fg: "#3E5372", Icon: Receipt },
};

export default function TenantMyRent() {
  const { toast } = useToast();
  const [ref, setRef] = useState("");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState("");
  const [filter, setFilter] = useState<RentFilter>("all");

  const { data, isLoading, error, refetch } = useQuery<any>({
    queryKey: ["/api/tenant/me/rent"],
    queryFn: async () => (await apiRequest("GET", "/api/tenant/me/rent")).json(),
  });

  const discrepancyMutation = useMutation({
    mutationFn: async () =>
      (
        await apiRequest("POST", "/api/tenant/me/rent/discrepancy", {
          reference: ref,
          note,
          amount,
        })
      ).json(),
    onSuccess: (r) => {
      toast({ title: r.message || "Discrepancy submitted" });
      setRef("");
      setNote("");
      setAmount("");
    },
    onError: (e: Error) => toast({ variant: "destructive", title: e.message }),
  });

  const charges = data?.charges || [];
  const buckets = useMemo(() => {
    const grouped = {
      all: charges,
      overdue: charges.filter((c: any) => tenantRentBucket(c.status, c.dueDate) === "overdue"),
      scheduled: charges.filter((c: any) => tenantRentBucket(c.status, c.dueDate) === "scheduled"),
      paid: charges.filter((c: any) => tenantRentBucket(c.status, c.dueDate) === "paid"),
    };
    return grouped;
  }, [charges]);

  if (isLoading) {
    return <TenantLoading variant="rent" onRetry={() => refetch()} />;
  }

  if (error) {
    return (
      <TenantPage>
        <TenantPageHeader title="My Rent" />
        <TenantEmpty
          title="Could not load rent"
          description={(error as Error).message}
          action={
            <Button variant="outline" onClick={() => refetch()}>
              Try again
            </Button>
          }
        />
      </TenantPage>
    );
  }

  const balances = data?.balances || {};
  const visible = buckets[filter];
  const titles: Record<RentFilter, string> = {
    all: "All charges",
    overdue: "Overdue charges",
    scheduled: "Scheduled charges",
    paid: "Paid charges",
  };
  const nextDue = balances.nextDueDate || data?.nextDueDate;
  const dueHintDate = nextDue || visible[0]?.dueDate || charges[0]?.dueDate;
  const overdueSorted = [...buckets.overdue].sort(
    (a: any, b: any) => String(a.dueDate).localeCompare(String(b.dueDate)),
  );
  const firstOverdue = overdueSorted[0]?.dueDate
    ? formatHandoffDate(overdueSorted[0].dueDate)
    : "";
  const lastOverdue = overdueSorted.at(-1)?.dueDate
    ? formatHandoffDate(overdueSorted.at(-1).dueDate)
    : "";
  const amountValue = Number(String(amount).replace(/[£,]/g, ""));
  const canSubmit = Boolean(ref.trim()) && amountValue > 0;
  const paidTotal = visible.reduce((sum: number, c: any) => sum + (Number(c.allocatedMinor) || 0), 0);
  const dueTotal = visible.reduce((sum: number, c: any) => {
    const remaining = Math.max(0, (Number(c.amountMinor) || 0) - (Number(c.allocatedMinor) || 0));
    return sum + (tenantRentBucket(c.status, c.dueDate) === "paid" ? 0 : remaining || Number(c.amountMinor) || 0);
  }, 0);

  return (
    <TenantPage testId="page-tenant-rent">
      <TenantPageHeader
        title="My Rent"
        icon={<PoundSterling className="h-5 w-5" />}
        subtitle={`${data?.property?.name || "Your property"} · Reference ${data?.account?.payerReference || "—"}`}
        actions={
          <Button
            onClick={() => {
              const target = document.getElementById("dispute");
              const scroller = target?.closest(".tenant-portal");
              if (target && scroller instanceof HTMLElement) {
                const top =
                  target.getBoundingClientRect().top -
                  scroller.getBoundingClientRect().top +
                  scroller.scrollTop -
                  16;
                scroller.scrollTo({ top, behavior: "smooth" });
                return;
              }
              target?.scrollIntoView({ behavior: "smooth" });
            }}
          >
            <Receipt className="h-4 w-4" />
            Report a discrepancy
          </Button>
        }
      />

      <TenantBand
        icon={<Gauge className="h-5 w-5" />}
        title="Rent summary"
        subtitle="Your rent account today"
        tone="teal"
      >
        <div className="tp-kgrid">
          <TenantKpi
            label="Monthly rent"
            value={money(data?.monthlyRentMinor)}
            hint={dueDayHint(dueHintDate)}
            icon={<PoundSterling className="h-4 w-4" />}
            tone="navy"
          />
          <TenantKpi
            label="Next due"
            value={nextDue ? formatHandoffDate(nextDue) : "—"}
            hint={nextDue ? nextDueHint(nextDue) : "No upcoming charge"}
            icon={<Calendar className="h-4 w-4" />}
            tone="teal"
            progress={nextDue ? nextDueProgress(nextDue) : undefined}
          />
          <TenantKpi
            label="Overdue balance"
            value={money(balances.arrearsMinor)}
            hint={`${buckets.overdue.length} charge${buckets.overdue.length === 1 ? "" : "s"} unpaid`}
            icon={<AlertCircle className="h-4 w-4" />}
            critical={Number(balances.arrearsMinor) > 0}
            progress={Number(balances.arrearsMinor) > 0 ? 100 : 0}
            testId="rent-overdue-balance"
            tone="pink"
          />
          <TenantKpi
            label="Credit (unapplied)"
            value={money(data?.account?.unappliedCreditMinor)}
            hint={Number(data?.account?.unappliedCreditMinor) > 0 ? "Available to apply" : "No credit to apply"}
            icon={<Wallet className="h-4 w-4" />}
            tone="slate"
          />
        </div>
        {Number(balances.arrearsMinor) > 0 ? (
          <div className="tp-insight">
            <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: "#B91C22" }} />
            <p>
              {buckets.overdue.length > 1 && firstOverdue && lastOverdue
                ? `Every charge from ${firstOverdue} to ${lastOverdue} shows as unpaid. If you've already paid, report a discrepancy so staff can check it.`
                : "You have an overdue balance. If you have already paid, report a discrepancy so staff can check it."}
            </p>
          </div>
        ) : null}
      </TenantBand>

      <TenantBand
        icon={<List className="h-5 w-5" />}
        title="Charge history"
        subtitle="Every rent charge on your tenancy"
        tone="navy"
      >
        <TenantFilterTiles
          value={filter}
          onChange={(id) => setFilter(id as RentFilter)}
          tiles={[
            { id: "all", label: "All charges", sub: "Whole tenancy", count: buckets.all.length, icon: <List className="h-4 w-4" />, tone: "navy" },
            { id: "overdue", label: "Overdue", sub: "Unpaid and past due", count: buckets.overdue.length, icon: <Clock className="h-4 w-4" />, tone: "pink", countColor: buckets.overdue.length ? "#C42127" : undefined },
            { id: "scheduled", label: "Scheduled", sub: "Not due yet", count: buckets.scheduled.length, icon: <Calendar className="h-4 w-4" />, tone: "teal", countColor: "#027A74" },
            { id: "paid", label: "Paid", sub: "Confirmed by staff", count: buckets.paid.length, icon: <CircleCheck className="h-4 w-4" />, tone: "green", countColor: "#1F6B3A" },
          ]}
        />
        <div className="tp-card">
          <div className="tp-card-head">
            <div className="tp-card-icon tone-navy">
              <Receipt className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="tp-card-title">{titles[filter]}</p>
              <p className="tp-subtitle">Oldest first</p>
            </div>
            <span className="tp-pill tp-pill-navy">
              {visible.length} charge{visible.length === 1 ? "" : "s"}
            </span>
          </div>
          {visible.length === 0 ? (
            <TenantEmpty
              icon={<Receipt className="h-5 w-5" />}
              title={filter === "paid" ? "No paid charges yet" : "No charges in this filter"}
              description={
                filter === "paid"
                  ? "Charges move here once staff confirm your payment."
                  : "Charges appear here when they are raised on your tenancy."
              }
            />
          ) : (
            <div className="tp-table tp-rent-table">
              <div className="tp-rent-row is-head">
                <span>Charge</span>
                <span className="cstat">Status</span>
                <span className="cpaid tp-money">Paid</span>
                <span className="camt tp-money">Amount due</span>
              </div>
              {visible.map((c: any) => {
                const bucket = tenantRentBucket(c.status, c.dueDate);
                const ui = STATUS_UI[bucket] || STATUS_UI.other;
                const remaining = Math.max(0, (Number(c.amountMinor) || 0) - (Number(c.allocatedMinor) || 0));
                const dueMinor = bucket === "paid" ? 0 : remaining || Number(c.amountMinor) || 0;
                const Icon = ui.Icon;
                return (
                  <div key={c.id} className="tp-rent-row">
                    <div className="tp-charge">
                      <div className="tp-charge-icon" style={{ background: ui.bg, color: ui.fg }}>
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">{rentChargeTitle(c.dueDate, c.type)}</p>
                        <p className="tp-subtitle">Due {formatHandoffDate(c.dueDate)}</p>
                      </div>
                    </div>
                    <div className="cstat">
                      <span className="tp-pill" style={{ background: ui.bg, color: ui.fg }}>
                        {ui.label}
                      </span>
                      <p className="tp-late">{chargeWhenLabel(bucket, c.dueDate)}</p>
                    </div>
                    <span className="cpaid tp-money" style={{ color: "#4B5D75" }}>
                      {money(c.allocatedMinor)}
                    </span>
                    <span className="camt tp-money" style={{ color: bucket === "overdue" ? "#B91C22" : "#013765" }}>
                      {money(dueMinor)}
                    </span>
                  </div>
                );
              })}
              <div className="tp-rent-row is-total">
                <span>Total · {visible.length} charge{visible.length === 1 ? "" : "s"}</span>
                <span className="cstat" />
                <span className="cpaid tp-money">{money(paidTotal)}</span>
                <span className="camt tp-money">{money(dueTotal)}</span>
              </div>
            </div>
          )}
        </div>
      </TenantBand>

      <TenantBand
        id="dispute"
        icon={<Receipt className="h-5 w-5" />}
        title="Payments and receipts"
        subtitle="Confirmed receipts, and how to report a payment we have missed"
        tone="amber"
      >
        <div className="tp-pay">
          <div className="tp-card">
            <div className="tp-card-head">
              <div className="tp-card-icon tone-green">
                <Receipt className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="tp-card-title">Receipts</p>
                <p className="tp-subtitle">Confirmed by staff</p>
              </div>
              <span className="tp-pill tp-pill-slate">
                {(data?.receipts || []).length} receipt{(data?.receipts || []).length === 1 ? "" : "s"}
              </span>
            </div>
            {(data?.receipts || []).length === 0 ? (
              <TenantEmpty
                icon={<Receipt className="h-5 w-5" />}
                title="No confirmed receipts"
                description="Receipts appear here once staff confirm a payment."
              />
            ) : (
              <div className="tp-table">
                {(data?.receipts || []).map((r: any) => (
                  <div key={r.id} className="tp-row">
                    <span className="text-sm">
                      {formatHandoffDate(r.receivedAt)} · {r.reference || r.id.slice(0, 8)}
                    </span>
                    <span />
                    <b className="text-sm">{money(r.amountMinor)}</b>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="tp-card">
            <div className="tp-card-head">
              <div className="tp-card-icon tone-amber">
                <AlertCircle className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="tp-card-title">Report a payment discrepancy</p>
                <p className="tp-subtitle">Paid but still showing as overdue? Tell us here.</p>
              </div>
            </div>
            <div className="tp-info">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              <span>This does not mark rent as paid. Staff will review your evidence before updating the ledger.</span>
            </div>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (canSubmit) discrepancyMutation.mutate();
              }}
            >
              <div className="tp-form-grid">
                <div className="tp-fld">
                  <label htmlFor="rent-ref">
                    Payment reference <span className="tp-req">*</span>
                  </label>
                  <Input
                    id="rent-ref"
                    value={ref}
                    placeholder="e.g. bank transfer reference"
                    onChange={(e) => setRef(e.target.value)}
                  />
                  <p className="tp-help">As shown on your bank statement</p>
                </div>
                <div className="tp-fld">
                  <label htmlFor="rent-amt">
                    Amount you paid (£) <span className="tp-req">*</span>
                  </label>
                  <div className="tp-pre">
                    <span>£</span>
                    <Input
                      id="rent-amt"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                  </div>
                  <p className="tp-help">The total amount of this payment</p>
                </div>
                <div className="tp-fld full">
                  <label htmlFor="rent-note">Notes</label>
                  <Textarea
                    id="rent-note"
                    rows={3}
                    placeholder="Which months this payment covers, and the date you paid"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>
              </div>
              <div className="tp-form-foot">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setRef("");
                    setNote("");
                    setAmount("");
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={discrepancyMutation.isPending || !canSubmit}>
                  <Send className="h-4 w-4" />
                  Submit for review
                </Button>
              </div>
            </form>
          </div>
        </div>
      </TenantBand>
    </TenantPage>
  );
}
