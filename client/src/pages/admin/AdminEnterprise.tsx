import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Building2, Loader2 } from "lucide-react";
import { ENQUIRY_STATUSES, type EnquiryStatus } from "@shared/billingCatalogSchema";
import { ENTERPRISE_MIN_UNITS } from "@shared/managedUnitPricing";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/PageHeader";
import { SECTOR_LABELS } from "@/components/billing/EnterpriseEnquiryDialog";
import { useToast } from "@/hooks/use-toast";
import { formatCount, formatDate, formatGbp, minorToPounds, perCycle, plural, postJson, poundsToMinor, readable, useDebounced, type BillingCycle } from "@/lib/billing";
import { queryClient, type ApiError } from "@/lib/queryClient";
import { dialogContentBase, dialogFooterSticky, formGrid2, pagePad } from "@/lib/responsive";
import { cn } from "@/lib/utils";

const ENQUIRIES = "/api/admin/billing/enquiries";
const CONTRACTS = "/api/admin/billing/contracts";

type Enquiry = {
  id: string;
  reference: string;
  kind: "units" | "inspection_credits";
  organizationId: string | null;
  name: string;
  company: string;
  email: string;
  phone: string | null;
  jobTitle: string | null;
  units: number;
  sector: keyof typeof SECTOR_LABELS;
  challenges: string | null;
  marketingConsent: boolean;
  status: EnquiryStatus;
  createdAt: string;
};
type EnquiryEvent = { id: string; eventType: string; fromStatus: string | null; toStatus: string | null; note: string | null; createdAt: string; actor: string | null };
type Contract = {
  id: string;
  reference: string;
  version: number;
  organizationId: string;
  organizationName: string | null;
  enquiryId: string | null;
  status: string;
  capacity: number;
  cycle: BillingCycle;
  amountMinor: number;
  inspectionsPerUnitPerYear: number;
  smsPerUnitPerMonth: number;
  paymentTerms: "card" | "invoice";
  invoiceDueDays: number | null;
  termMonths: number;
  customerNotes: string | null;
  internalNotes: string | null;
  validUntil: string | null;
  margin: { revenueMinor: number; costMinor: number; marginPercent: number; belowTarget: boolean };
};
type AdminMe = { canManagePricing: boolean; canManageSales: boolean };

const quantity = (e: Pick<Enquiry, "units" | "kind">) => plural(e.units, e.kind === "units" ? "unit" : "AI credit");

export default function AdminEnterprise() {
  const { data: me } = useQuery<AdminMe>({ queryKey: ["/api/admin/me"] });
  /** An enquiry that a new contract is being written for. */
  const [contractFor, setContractFor] = useState<Enquiry | null>(null);
  const [tab, setTab] = useState<string | null>(null);
  if (!me) return null;
  const current = tab ?? (me.canManageSales ? "enquiries" : "contracts");
  return (
    <div className={cn("mx-auto min-w-0 max-w-6xl space-y-6", pagePad)}>
      <PageHeader icon={Building2} title="Enterprise" description="Enquiries from larger portfolios, and the contracts agreed with them." />
      {!me.canManageSales && !me.canManagePricing ? (
        <p className="text-sm text-muted-foreground">You need sales or pricing access to see this page. Ask an admin with pricing access to add it on the Team page.</p>
      ) : (
        <Tabs value={current} onValueChange={setTab}>
          <TabsList>
            {me.canManageSales ? <TabsTrigger value="enquiries">Enquiries</TabsTrigger> : null}
            {me.canManagePricing ? <TabsTrigger value="contracts">Contracts</TabsTrigger> : null}
          </TabsList>
          <TabsContent value="enquiries" className="mt-4">
            <Enquiries
              onCreateContract={me.canManagePricing ? (enquiry) => { setContractFor(enquiry); setTab("contracts"); } : undefined}
            />
          </TabsContent>
          <TabsContent value="contracts" className="mt-4">
            <Contracts startFrom={contractFor} onStarted={() => setContractFor(null)} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

function Enquiries({ onCreateContract }: { onCreateContract?: (enquiry: Enquiry) => void }) {
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const params = new URLSearchParams({ search: useDebounced(search) });
  if (status !== "all") params.set("status", status);
  const { data, error } = useQuery<Enquiry[], ApiError>({ queryKey: [`${ENQUIRIES}?${params}`] });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <Input className="max-w-xs" placeholder="Search name, company, email or reference" aria-label="Search enquiries" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-44" aria-label="Status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {ENQUIRY_STATUSES.map((s) => <SelectItem key={s} value={s}>{readable(s)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {error ? <p className="text-sm text-destructive">{error.message}</p> : null}
      {data && !data.length ? <p className="py-8 text-center text-sm text-muted-foreground">No enquiries match.</p> : null}
      {data?.length ? (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Company</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead className="text-right">Asked for</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Received</TableHead>
                <TableHead><span className="sr-only">Open</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((e) => (
                <TableRow key={e.id}>
                  <TableCell>
                    <span className="font-medium">{e.company}</span>
                    <span className="block text-xs text-muted-foreground">{e.reference}</span>
                  </TableCell>
                  <TableCell>{e.name}<span className="block text-xs text-muted-foreground">{e.email}</span></TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{quantity(e)}</TableCell>
                  <TableCell><Badge variant="secondary">{readable(e.status)}</Badge></TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(e.createdAt)}</TableCell>
                  <TableCell className="text-right"><Button size="sm" variant="outline" onClick={() => setOpenId(e.id)} aria-label={`Open ${e.reference}`}>Open</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}
      {openId ? <EnquiryDialog id={openId} onClose={() => setOpenId(null)} onCreateContract={onCreateContract} /> : null}
    </div>
  );
}

function EnquiryDialog({ id, onClose, onCreateContract }: { id: string; onClose: () => void; onCreateContract?: (enquiry: Enquiry) => void }) {
  const url = `${ENQUIRIES}/${id}`;
  const { data, error } = useQuery<{ enquiry: Enquiry; events: EnquiryEvent[] }, ApiError>({ queryKey: [url] });
  const [note, setNote] = useState("");
  const [status, setStatus] = useState("");
  const save = useMutation<{ enquiry: Enquiry; events: EnquiryEvent[] }, ApiError>({
    mutationFn: () => postJson(url, { status: status || undefined, note }, "PATCH"),
    onSuccess: (next) => {
      queryClient.setQueryData([url], next);
      void queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith(`${ENQUIRIES}?`) });
      setNote("");
      setStatus("");
    },
  });
  const e = data?.enquiry;
  const details: Array<[string, ReactNode]> = e
    ? [
        ["Contact", `${e.name}${e.jobTitle ? `, ${e.jobTitle}` : ""}`],
        ["Email", <a key="m" className="underline" href={`mailto:${e.email}`}>{e.email}</a>],
        ["Phone", e.phone || "Not given"],
        ["Asked for", quantity(e)],
        ["Sector", SECTOR_LABELS[e.sector] ?? e.sector],
        ["Customer", e.organizationId ? "Signed in when they asked" : "Not signed in"],
        ["Product news", e.marketingConsent ? "Agreed" : "Did not agree"],
      ]
    : [];
  const next = e ? ENQUIRY_STATUSES.filter((s) => (e.status === "closed" ? s === "contacted" : ENQUIRY_STATUSES.indexOf(s) > ENQUIRY_STATUSES.indexOf(e.status))) : [];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={dialogContentBase}>
        <DialogHeader>
          <DialogTitle>{e?.company ?? "Enquiry"}</DialogTitle>
          <DialogDescription>{e ? `${e.reference}, received ${formatDate(e.createdAt)}. ${readable(e.status)}.` : "Loading…"}</DialogDescription>
        </DialogHeader>
        {error ? <p className="text-sm text-destructive">{error.message}</p> : null}
        {e && data ? (
          <div className="space-y-5 text-sm">
            <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
              {details.map(([label, value]) => (
                <div key={label} className="min-w-0"><dt className="text-muted-foreground">{label}</dt><dd className="break-words font-medium">{value}</dd></div>
              ))}
            </dl>
            {e.challenges ? <p className="whitespace-pre-line break-words rounded-md border p-3">{e.challenges}</p> : null}
            <div>
              <h3 className="mb-2 font-medium">History</h3>
              <ul className="space-y-2">
                {data.events.map((event) => (
                  <li key={event.id} className="border-l-2 pl-3">
                    <span className="text-muted-foreground">
                      {formatDate(event.createdAt)}{event.actor ? `, ${event.actor}` : ""}:{" "}
                    </span>
                    {event.eventType === "status_changed" && event.toStatus ? `Moved to ${readable(event.toStatus).toLowerCase()}. ` : event.eventType === "created" ? "Received. " : event.eventType === "notified" ? "Sales team emailed. " : ""}
                    {event.note}
                  </li>
                ))}
              </ul>
            </div>
            <div className="space-y-3 border-t pt-4">
              <div className="space-y-1.5">
                <Label htmlFor="enquiry-status">Move to</Label>
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger id="enquiry-status"><SelectValue placeholder={`Stay at ${readable(e.status).toLowerCase()}`} /></SelectTrigger>
                  <SelectContent>{next.map((s) => <SelectItem key={s} value={s}>{readable(s)}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="enquiry-note">Note</Label>
                <Textarea id="enquiry-note" rows={2} maxLength={4000} value={note} onChange={(ev) => setNote(ev.target.value)} />
              </div>
              {save.isError ? <p role="alert" className="text-destructive">{save.error.message}</p> : null}
            </div>
          </div>
        ) : null}
        <DialogFooter className={dialogFooterSticky}>
          {e && onCreateContract && e.kind === "units" && e.status !== "closed" ? <Button variant="outline" onClick={() => { onClose(); onCreateContract(e); }}>Create contract</Button> : null}
          <Button disabled={(!note.trim() && !status) || save.isPending} onClick={() => save.mutate()}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Contracts({ startFrom, onStarted }: { startFrom: Enquiry | null; onStarted: () => void }) {
  const { toast } = useToast();
  const { data, error } = useQuery<{ contracts: Contract[]; salesGuide: Array<{ units: number; monthlyMinor: number }> }, ApiError>({ queryKey: [CONTRACTS] });
  const [editing, setEditing] = useState<Contract | "new" | null>(null);
  const step = useMutation<unknown, ApiError, { id: string; step: "approve" | "send" | "withdraw"; done: string }>({
    mutationFn: ({ id, step }) => postJson(`${CONTRACTS}/${id}/${step}`),
    onSuccess: (_, { done }) => toast({ title: done }),
    onError: (e) => toast({ title: "That didn't work", description: e.message, variant: "destructive" }),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: [CONTRACTS] }),
  });
  if (error) return <p className="text-sm text-destructive">{error.message}</p>;
  if (!data) return <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" />;
  const act = (c: Contract, name: "approve" | "send" | "withdraw", label: string, done: string) => (
    <Button size="sm" variant={name === "withdraw" ? "ghost" : "default"} disabled={step.isPending} onClick={() => step.mutate({ id: c.id, step: name, done })}>{label}</Button>
  );
  return (
    <div className="space-y-6">
      <Button onClick={() => setEditing("new")}>New contract</Button>
      {data.contracts.length ? (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Contract</TableHead>
                <TableHead className="text-right">Units</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead className="text-right">Estimated margin</TableHead>
                <TableHead>Status</TableHead>
                <TableHead><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.contracts.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>
                    <span className="font-medium">{c.organizationName}</span>
                    <span className="block text-xs text-muted-foreground">{c.reference}, version {c.version}</span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatCount(c.capacity)}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{formatGbp(c.amountMinor)} / {perCycle(c.cycle)}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", c.margin.belowTarget && "text-destructive")}>
                    {c.margin.marginPercent}%{c.margin.belowTarget ? <span className="block text-xs">Below target</span> : null}
                  </TableCell>
                  <TableCell><Badge variant="secondary">{readable(c.status)}</Badge></TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      {c.status === "draft" ? act(c, "approve", "Approve", "Contract approved") : null}
                      {c.status === "approved" ? act(c, "send", "Send to customer", "Offer sent") : null}
                      {["draft", "approved", "sent", "active"].includes(c.status) ? <Button size="sm" variant="outline" onClick={() => setEditing(c)}>{c.status === "draft" ? "Edit" : "New version"}</Button> : null}
                      {["draft", "approved", "sent"].includes(c.status) ? act(c, "withdraw", "Withdraw", "Contract withdrawn") : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : <p className="text-sm text-muted-foreground">No contracts yet.</p>}
      <section className="max-w-md space-y-2">
        <h2 className="font-medium">Negotiating targets</h2>
        <p className="text-sm text-muted-foreground">Confidential. Do not share these with customers. They are a guide only and are never applied for you.</p>
        <div className="rounded-md border">
          <Table>
            <TableHeader><TableRow><TableHead>Units</TableHead><TableHead className="text-right">Monthly</TableHead><TableHead className="text-right">Annual</TableHead></TableRow></TableHeader>
            <TableBody>
              {data.salesGuide.map((g) => (
                <TableRow key={g.units}>
                  <TableCell className="tabular-nums">{formatCount(g.units)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatGbp(g.monthlyMinor)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatGbp(g.monthlyMinor * 12)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
      {editing || startFrom ? (
        <ContractDialog
          contract={editing && editing !== "new" ? editing : null}
          enquiry={startFrom}
          onClose={() => { setEditing(null); onStarted(); }}
        />
      ) : null}
    </div>
  );
}

function ContractDialog({ contract, enquiry, onClose }: { contract: Contract | null; enquiry: Enquiry | null; onClose: () => void }) {
  const { toast } = useToast();
  const [organizationId, setOrganizationId] = useState(contract?.organizationId ?? enquiry?.organizationId ?? "");
  const [search, setSearch] = useState("");
  const settled = useDebounced(search);
  const [cycle, setCycle] = useState<BillingCycle>(contract?.cycle ?? "monthly");
  const [paymentTerms, setPaymentTerms] = useState(contract?.paymentTerms ?? "card");
  const [form, setForm] = useState({
    capacity: String(contract?.capacity ?? enquiry?.units ?? ENTERPRISE_MIN_UNITS),
    amount: contract ? minorToPounds(contract.amountMinor) : "",
    inspectionsPerUnitPerYear: String(contract?.inspectionsPerUnitPerYear ?? 4),
    smsPerUnitPerMonth: String(contract?.smsPerUnitPerMonth ?? 2),
    termMonths: String(contract?.termMonths ?? 12),
    invoiceDueDays: String(contract?.invoiceDueDays ?? 30),
    validUntil: contract?.validUntil?.slice(0, 10) ?? "",
    customerNotes: contract?.customerNotes ?? "",
    internalNotes: contract?.internalNotes ?? "",
  });
  const { data: orgs } = useQuery<Array<{ id: string; name: string }>>({
    queryKey: [`/api/admin/billing/organizations?search=${encodeURIComponent(settled)}`],
    enabled: !contract && settled.trim().length > 1,
  });
  const save = useMutation<Contract, ApiError>({
    mutationFn: () => {
      const terms = {
        capacity: Number(form.capacity),
        cycle,
        amountMinor: poundsToMinor(form.amount) ?? 0,
        inspectionsPerUnitPerYear: Number(form.inspectionsPerUnitPerYear),
        smsPerUnitPerMonth: Number(form.smsPerUnitPerMonth),
        termMonths: Number(form.termMonths),
        paymentTerms,
        invoiceDueDays: paymentTerms === "invoice" ? Number(form.invoiceDueDays) : null,
        validUntil: form.validUntil ? `${form.validUntil}T23:59:59.000Z` : null,
        customerNotes: form.customerNotes || null,
        internalNotes: form.internalNotes || null,
      };
      return contract
        ? postJson(`${CONTRACTS}/${contract.id}`, { terms }, "PUT")
        : postJson(CONTRACTS, { organizationId, enquiryId: enquiry?.id, terms });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [CONTRACTS] });
      toast({ title: "Draft saved", description: "It needs approval before you can send it." });
      onClose();
    },
  });
  const fields = save.error?.fields ?? {};
  const input = (name: keyof typeof form, label: string, props: React.ComponentProps<typeof Input> = {}) => {
    const problem = fields[name === "amount" ? "amountMinor" : name];
    return (
      <div className="space-y-1.5">
        <Label htmlFor={`contract-${name}`}>{label}</Label>
        <Input id={`contract-${name}`} inputMode="numeric" aria-invalid={Boolean(problem)} value={form[name]} onChange={(e) => setForm((f) => ({ ...f, [name]: e.target.value }))} {...props} />
        {problem ? <p className="text-sm text-destructive">{problem}</p> : null}
      </div>
    );
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={dialogContentBase} data-testid="dialog-contract">
        <DialogHeader>
          <DialogTitle>{contract ? `${contract.status === "draft" ? "Edit" : "New version of"} ${contract.reference}` : "New contract"}</DialogTitle>
          <DialogDescription>
            {contract?.organizationName ?? (enquiry ? `For ${enquiry.company}, ${enquiry.reference}` : "Nothing changes for the customer until they accept.")}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          {!contract && !(enquiry?.organizationId && organizationId === enquiry.organizationId) ? (
            <div className="space-y-1.5">
              <Label htmlFor="contract-org">Customer's workspace</Label>
              <Input id="contract-org" placeholder="Search by organisation name" value={search} onChange={(e) => { setSearch(e.target.value); setOrganizationId(""); }} />
              {organizationId ? null : orgs?.length ? (
                <ul className="max-h-40 overflow-auto rounded-md border">
                  {orgs.map((o) => (
                    <li key={o.id}><button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => { setOrganizationId(o.id); setSearch(o.name); }}>{o.name}</button></li>
                  ))}
                </ul>
              ) : orgs ? <p className="text-sm text-muted-foreground">No organisations match. The customer needs an account first.</p> : null}
            </div>
          ) : null}
          <div className={formGrid2}>
            {input("capacity", "Units")}
            <div className="space-y-1.5">
              <Label htmlFor="contract-cycle">Billing</Label>
              <Select value={cycle} onValueChange={(v) => setCycle(v as BillingCycle)}>
                <SelectTrigger id="contract-cycle"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="monthly">Monthly</SelectItem><SelectItem value="yearly">Annual</SelectItem></SelectContent>
              </Select>
            </div>
            {input("amount", `Price per ${perCycle(cycle)} (£, before VAT)`, { inputMode: "decimal" })}
            {input("termMonths", "Minimum term (months)")}
            {input("inspectionsPerUnitPerYear", "AI inspections per unit per year")}
            {input("smsPerUnitPerMonth", "SMS per unit per month")}
            <div className="space-y-1.5">
              <Label htmlFor="contract-payment">Payment</Label>
              <Select value={paymentTerms} onValueChange={(v) => setPaymentTerms(v as "card" | "invoice")}>
                <SelectTrigger id="contract-payment"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="card">Card, starts once paid</SelectItem><SelectItem value="invoice">Invoice, starts on acceptance</SelectItem></SelectContent>
              </Select>
            </div>
            {paymentTerms === "invoice" ? input("invoiceDueDays", "Days to pay") : null}
            {input("validUntil", "Offer open until (optional)", { type: "date" })}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="contract-customer">Notes the customer sees (optional)</Label>
            <Textarea id="contract-customer" rows={3} maxLength={4000} value={form.customerNotes} onChange={(e) => setForm((f) => ({ ...f, customerNotes: e.target.value }))} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="contract-internal">Internal notes (optional)</Label>
            <Textarea id="contract-internal" rows={2} maxLength={4000} value={form.internalNotes} onChange={(e) => setForm((f) => ({ ...f, internalNotes: e.target.value }))} />
          </div>
          {save.isError ? <p role="alert" className="text-sm text-destructive">{save.error.message}</p> : null}
          <DialogFooter className={dialogFooterSticky}>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!organizationId || save.isPending}>Save draft</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
