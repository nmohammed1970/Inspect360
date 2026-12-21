import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatGbpMinor } from "@shared/rentSchema";
import { cn } from "@/lib/utils";

type ChargeFilter = "overdue" | "paid" | "all";

type LedgerCharge = {
  id: string;
  dueDate: string;
  status: string;
  amountMinor: number;
  allocatedMinor: number;
  type?: string;
};

type LedgerReceipt = {
  id: string;
  receivedAt: string;
  reference?: string | null;
  amountMinor: number;
  status?: string;
};

type LedgerPayload = {
  account: { id: string; payerReference?: string | null; unappliedCreditMinor?: number | null };
  tenant?: { name?: string | null } | null;
  property?: { name?: string | null; address?: string | null } | null;
  charges: LedgerCharge[];
  receipts: LedgerReceipt[];
  balances: { arrearsMinor?: number | null; upcomingMinor?: number | null };
};

function money(minor: number | null | undefined) {
  return formatGbpMinor(Number(minor) || 0);
}

function formatDay(value: string | Date | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function outstandingMinor(charge: LedgerCharge) {
  return Math.max(0, Number(charge.amountMinor || 0) - Number(charge.allocatedMinor || 0));
}

function isOverdueCharge(charge: LedgerCharge) {
  const status = String(charge.status || "").toLowerCase();
  if (status === "paid" || status === "reversed") return false;
  if (status === "overdue") return true;
  return outstandingMinor(charge) > 0 && new Date(charge.dueDate) < new Date();
}

function isPaidCharge(charge: LedgerCharge) {
  return String(charge.status || "").toLowerCase() === "paid" || outstandingMinor(charge) <= 0;
}

function statusTone(status: string) {
  const value = status.toLowerCase();
  if (value === "paid") return "border-emerald-200 bg-emerald-50 text-emerald-800";
  if (value === "overdue") return "border-red-200 bg-red-50 text-red-800";
  if (value === "part_paid") return "border-amber-200 bg-amber-50 text-amber-900";
  return "border-slate-200 bg-slate-50 text-slate-700";
}

export function TenancyAccountSheet({
  open,
  onOpenChange,
  ledger,
  loading,
  highlightChargeId,
  onRecordReceipt,
  onOpenStatement,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ledger: LedgerPayload | null | undefined;
  loading: boolean;
  highlightChargeId?: string | null;
  onRecordReceipt: (accountId: string) => void;
  onOpenStatement: (accountId: string) => void;
}) {
  const charges = ledger?.charges ?? [];
  const receipts = ledger?.receipts ?? [];
  const overdueCharges = useMemo(() => charges.filter(isOverdueCharge), [charges]);
  const paidCharges = useMemo(() => charges.filter(isPaidCharge), [charges]);
  const [filter, setFilter] = useState<ChargeFilter>("overdue");

  useEffect(() => {
    if (!open) return;
    const highlighted = charges.find((charge) => charge.id === highlightChargeId);
    if (highlighted && !isOverdueCharge(highlighted)) {
      setFilter("all");
      return;
    }
    setFilter(overdueCharges.length > 0 ? "overdue" : "all");
  }, [open, highlightChargeId, charges, overdueCharges.length]);

  const visibleCharges = useMemo(() => {
    const rows =
      filter === "overdue" ? overdueCharges : filter === "paid" ? paidCharges : charges;
    return [...rows].sort((a, b) => new Date(b.dueDate).getTime() - new Date(a.dueDate).getTime());
  }, [charges, filter, overdueCharges, paidCharges]);

  useEffect(() => {
    if (!highlightChargeId) return;
    const node = document.getElementById(`rent-charge-${highlightChargeId}`);
    node?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlightChargeId, filter, visibleCharges.length]);

  const tenantName = ledger?.tenant?.name || "Tenancy account";
  const propertyName = ledger?.property?.name || ledger?.property?.address || "";
  const arrearsMinor = Number(ledger?.balances?.arrearsMinor || 0);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex h-full w-[min(96vw,42rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <SheetHeader className="border-b px-5 py-4 pr-12 text-left">
          <SheetTitle className="text-lg leading-tight">{tenantName}</SheetTitle>
          <SheetDescription className="text-sm">
            {[propertyName, ledger?.account?.payerReference].filter(Boolean).join(" · ") || "Tenancy account"}
          </SheetDescription>
        </SheetHeader>

        {loading ? (
          <div className="flex flex-1 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : ledger ? (
          <>
            <div className="grid grid-cols-2 gap-2 border-b px-5 py-4 sm:grid-cols-4">
              <Metric
                label="Arrears"
                value={money(arrearsMinor)}
                tone={arrearsMinor > 0 ? "danger" : "ok"}
              />
              <Metric label="Overdue charges" value={String(overdueCharges.length)} tone={overdueCharges.length ? "danger" : "ok"} />
              <Metric label="Upcoming" value={money(ledger.balances.upcomingMinor)} />
              <Metric label="Unapplied credit" value={money(ledger.account.unappliedCreditMinor)} />
            </div>

            <div className="flex gap-2 border-b px-5 py-3">
              <Button
                className="flex-1"
                onClick={() => onRecordReceipt(ledger.account.id)}
              >
                Record receipt
              </Button>
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => onOpenStatement(ledger.account.id)}
              >
                Statement
              </Button>
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
              <section>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Charges</h3>
                  <div className="flex rounded-lg border bg-muted/40 p-0.5 text-xs">
                    {(
                      [
                        ["overdue", `Overdue ${overdueCharges.length}`],
                        ["paid", `Paid ${paidCharges.length}`],
                        ["all", `All ${charges.length}`],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setFilter(key)}
                        className={cn(
                          "rounded-md px-2.5 py-1 font-medium",
                          filter === key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {visibleCharges.length === 0 ? (
                  <p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
                    {filter === "overdue" ? "No overdue charges on this account." : "No charges in this view."}
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {visibleCharges.map((charge) => {
                      const outstanding = outstandingMinor(charge);
                      const highlighted = highlightChargeId === charge.id;
                      return (
                        <li
                          key={charge.id}
                          id={`rent-charge-${charge.id}`}
                          className={cn(
                            "rounded-xl border px-3 py-2.5",
                            highlighted && "border-amber-300 bg-amber-50 ring-1 ring-amber-300",
                          )}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-medium">{formatDay(charge.dueDate)}</p>
                              <p className="text-xs text-muted-foreground">
                                {(charge.type || "rent").replaceAll("_", " ")} · due {money(charge.amountMinor)}
                              </p>
                            </div>
                            <span
                              className={cn(
                                "inline-flex rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                                statusTone(charge.status),
                              )}
                            >
                              {charge.status.replaceAll("_", " ")}
                            </span>
                          </div>
                          <div className="mt-2 flex items-center justify-between text-xs">
                            <span className="text-muted-foreground">Paid {money(charge.allocatedMinor)}</span>
                            <span className={cn("font-semibold tabular-nums", outstanding > 0 ? "text-red-700" : "text-emerald-700")}>
                              {outstanding > 0 ? `${money(outstanding)} outstanding` : "Settled"}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section>
                <h3 className="mb-3 text-sm font-semibold">Receipts</h3>
                {receipts.length === 0 ? (
                  <p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
                    No recorded receipts.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {receipts.map((receipt) => (
                      <li key={receipt.id} className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="text-sm font-medium">{formatDay(receipt.receivedAt)}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {receipt.reference || receipt.id.slice(0, 8)}
                          </p>
                        </div>
                        <b className="shrink-0 text-sm tabular-nums">{money(receipt.amountMinor)}</b>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        ) : (
          <p className="px-5 py-8 text-sm text-muted-foreground">This tenancy account could not be loaded.</p>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Metric({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "danger" | "ok";
}) {
  return (
    <div className="rounded-xl border bg-muted/20 px-3 py-2">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 text-sm font-semibold tabular-nums",
          tone === "danger" && "text-red-700",
          tone === "ok" && "text-emerald-700",
        )}
      >
        {value}
      </p>
    </div>
  );
}
