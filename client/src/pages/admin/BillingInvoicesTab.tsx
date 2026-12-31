import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatGbp, minorToPounds, plural } from "@/lib/billing";
import { downloadCsv } from "@/lib/csv";
import type { ApiError } from "@/lib/queryClient";

type Invoice = {
  id: string;
  number: string | null;
  date: string;
  organizationId: string | null;
  customer: string | null;
  status: string | null;
  currency: string;
  netMinor: number;
  vatMinor: number;
  totalMinor: number;
  refundedMinor: number;
  url: string | null;
};

const STATUS: Record<string, string> = { paid: "Paid", open: "Unpaid", void: "Cancelled", uncollectible: "Written off" };

function statusOf({ status, refundedMinor, totalMinor }: Invoice) {
  if (status === "paid" && refundedMinor > 0) return refundedMinor >= totalMinor ? "Refunded" : "Partly refunded";
  return STATUS[status ?? ""] ?? "Unknown";
}

const customerOf = (invoice: Invoice) => invoice.customer ?? "Unknown customer";

export function BillingInvoicesTab() {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [search, setSearch] = useState("");
  const { data, error, isFetching } = useQuery<{ month: string; truncated: boolean; invoices: Invoice[] }, ApiError>({
    queryKey: [`/api/admin/billing/invoices?month=${month}`],
    enabled: Boolean(month),
  });

  const wanted = search.trim().toLowerCase();
  const rows = (data?.invoices ?? []).filter((i) => `${customerOf(i)} ${i.number ?? ""}`.toLowerCase().includes(wanted));
  const paid = rows.filter((i) => i.status === "paid" && i.currency === "gbp");
  const sum = (list: Invoice[], key: "netMinor" | "vatMinor" | "totalMinor" | "refundedMinor") => list.reduce((n, i) => n + i[key], 0);
  const totals = [
    ["Paid before VAT", sum(paid, "netMinor")],
    ["VAT", sum(paid, "vatMinor")],
    ["Paid in total", sum(paid, "totalMinor")],
    ["Refunded", sum(paid, "refundedMinor")],
    ["Still unpaid", sum(rows.filter((i) => i.status === "open" && i.currency === "gbp"), "totalMinor")],
  ] as const;

  const download = () =>
    downloadCsv(`inspect360-invoices-${month}.csv`, [
      ["Date", "Customer", "Invoice number", "Currency", "Before VAT", "VAT", "Total", "Refunded", "Status"],
      ...rows.map((i) => [
        i.date.slice(0, 10),
        customerOf(i),
        i.number ?? i.id,
        i.currency.toUpperCase(),
        ...[i.netMinor, i.vatMinor, i.totalMinor, i.refundedMinor].map((minor) => Number(minorToPounds(minor))),
        statusOf(i),
      ]),
    ]);

  return (
    <div className="space-y-4 text-sm">
      <p className="text-muted-foreground">Read from Stripe. A refund is shown on the invoice it belongs to, even when it was made in a later month.</p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="invoice-month">Month</Label>
          <Input id="invoice-month" type="month" className="w-44" value={month} onChange={(e) => setMonth(e.target.value)} />
        </div>
        <div className="min-w-0 flex-1 space-y-1 sm:max-w-xs">
          <Label htmlFor="invoice-search">Customer or invoice number</Label>
          <Input id="invoice-search" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Button variant="outline" disabled={!rows.length} onClick={download}>
          <Download className="mr-2 h-4 w-4" aria-hidden="true" />
          Download CSV
        </Button>
      </div>

      {error ? <p role="alert" className="text-destructive">{error.message}</p> : null}
      {isFetching && !data ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" /> : null}
      {data?.truncated ? <p role="alert" className="text-destructive">This month has too many invoices or refunds to show in full, so the totals are not complete.</p> : null}
      {data && !rows.length ? (
        <p className="py-8 text-center text-muted-foreground">{data.invoices.length ? "No invoice matches your search." : "No invoices in this month."}</p>
      ) : null}

      {rows.length ? (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {totals.map(([label, minor]) => (
              <div key={label} className="rounded-md border p-3">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-lg font-semibold tabular-nums">{formatGbp(minor)}</dd>
              </div>
            ))}
          </dl>
          <p className="text-muted-foreground">
            {plural(rows.length, "invoice")}
            {rows.some((i) => i.currency !== "gbp") ? ". The totals above cover invoices in pounds only." : ""}
          </p>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Invoice</TableHead>
                  <TableHead className="text-right">Before VAT</TableHead>
                  <TableHead className="text-right">VAT</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right">Refunded</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="whitespace-nowrap">{formatDate(i.date)}</TableCell>
                    <TableCell className="min-w-40">
                      {customerOf(i)}
                      {i.organizationId ? null : <span className="block text-xs text-muted-foreground">Not linked to a workspace</span>}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {i.url ? (
                        <a href={i.url} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">{i.number ?? "Open"}</a>
                      ) : (
                        i.number ?? "—"
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatGbp(i.netMinor, i.currency)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatGbp(i.vatMinor, i.currency)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatGbp(i.totalMinor, i.currency)}</TableCell>
                    <TableCell className="text-right tabular-nums">{i.refundedMinor ? formatGbp(i.refundedMinor, i.currency) : "—"}</TableCell>
                    <TableCell className="whitespace-nowrap">{statusOf(i)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}
    </div>
  );
}
