import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { scrollToIvyRecord } from "@/lib/ivyRecordFocus";
import { useSearch } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Building2, FileText, Scale } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { StatusBadge } from "@/components/StatusBadge";
import type { SemanticTone } from "@shared/statusPriorityStyles";
import { LEGAL_CASE_TYPES } from "@shared/blockManagementSchema";
import {
  BmEmptyState,
  BmListCard,
  BmListSection,
  BmMetaChip,
  BmPanel,
  BmSection,
} from "./BmSection";
import {
  BmBlockSelect,
  BmContactSelect,
  useBmBlockLabelMap,
  useBmBlocks,
  useBmContactLabelMap,
  useBmContacts,
} from "./BmBlockSelect";

function caseTone(status: string): SemanticTone {
  const s = (status || "").toLowerCase();
  if (s === "closed" || s === "communicated") return "success";
  if (s === "open" || s === "new") return "info";
  if (s.includes("review") || s.includes("pending") || s.includes("evidence")) return "warning";
  return "muted";
}

function formatShortDate(value?: string | null) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export default function LegalPage() {
  const { toast } = useToast();
  const searchParams = useSearch();
  const urlTab = new URLSearchParams(searchParams).get("tab");
  const urlFilingId = new URLSearchParams(searchParams).get("filingId");
  const urlKycId = new URLSearchParams(searchParams).get("kycId");
  const [tab, setTab] = useState(urlTab || "leases");
  const [blockId, setBlockId] = useState("");
  const [caseType, setCaseType] = useState<string>("alteration_consent");
  const [unitLabel, setUnitLabel] = useState("");
  const [parties, setParties] = useState("");
  const [demise, setDemise] = useState("");
  const [packTitle, setPackTitle] = useState("");
  const [packLeaseId, setPackLeaseId] = useState("");
  const [includeRestricted, setIncludeRestricted] = useState(false);
  const [coSecTitle, setCoSecTitle] = useState("");
  const [kycContactId, setKycContactId] = useState("");
  const [transferFrom, setTransferFrom] = useState("");
  const [transferTo, setTransferTo] = useState("");
  const [transferDate, setTransferDate] = useState(() => new Date().toISOString().slice(0, 10));

  useEffect(() => {
    if (urlTab) setTab(urlTab);
  }, [urlTab]);

  useEffect(() => {
    const target = urlFilingId
      ? `legal-filing-${urlFilingId}`
      : urlKycId
        ? `legal-kyc-${urlKycId}`
        : "";
    if (!target) return;
    const timer = window.setTimeout(() => scrollToIvyRecord(target), 80);
    return () => window.clearTimeout(timer);
  }, [urlFilingId, urlKycId, tab]);
  const { data: blocks = [] } = useBmBlocks();
  const blockLabels = useBmBlockLabelMap(blocks);
  const { data: contacts = [] } = useBmContacts();
  const contactLabels = useBmContactLabelMap(contacts);

  const q = blockId ? `?blockId=${encodeURIComponent(blockId)}` : "";

  const { data: cases = [], refetch: refetchCases } = useQuery<any[]>({
    queryKey: ["/api/block-management/legal-cases", blockId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/legal-cases${q}`)).json(),
  });

  const { data: leases = [], refetch: refetchLeases } = useQuery<any[]>({
    queryKey: ["/api/block-management/leases", blockId],
    queryFn: async () => (await apiRequest("GET", `/api/block-management/leases${q}`)).json(),
  });

  const { data: packs = [], refetch: refetchPacks } = useQuery<any[]>({
    queryKey: ["/api/block-management/sales-packs", blockId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/sales-packs${q}`)).json(),
  });

  const { data: coSec = [], refetch: refetchCoSec } = useQuery<any[]>({
    queryKey: ["/api/block-management/company-secretarial", blockId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/company-secretarial${q}`)).json(),
  });

  const { data: kyc = [], refetch: refetchKyc } = useQuery<any[]>({
    queryKey: ["/api/block-management/ownership-kyc", blockId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/ownership-kyc${q}`)).json(),
  });

  const createCase = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/legal-cases", { blockId, caseType }),
    onSuccess: () => {
      refetchCases();
      toast({ title: "Legal case created" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const createLease = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/leases", {
        blockId,
        unitLabel: unitLabel || null,
        partiesJson: parties
          ? parties.split(",").map((p) => ({ name: p.trim(), role: "leaseholder" }))
          : [],
        demiseSummary: demise || null,
      }),
    onSuccess: () => {
      refetchLeases();
      toast({ title: "Lease registered" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const exportPack = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/sales-packs/export", {
        blockId,
        leaseRegisterId: packLeaseId || null,
        title: packTitle || "Sales pack",
        includeRestricted,
      }),
    onSuccess: () => {
      refetchPacks();
      toast({ title: "Sales pack exported (restricted data redacted unless authorised)" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const createCoSec = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/company-secretarial", {
        blockId,
        title: coSecTitle,
      }),
    onSuccess: () => {
      refetchCoSec();
      toast({ title: "Board/filing item added" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const createKyc = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/ownership-kyc", {
        blockId,
        contactId: kycContactId || null,
      }),
    onSuccess: () => {
      refetchKyc();
      toast({ title: "KYC review opened" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const transfer = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/stakeholders/transfer", {
        blockId,
        fromContactId: transferFrom,
        toContactId: transferTo,
        effectiveDate: transferDate,
      }),
    onSuccess: () => toast({ title: "Transfer recorded — prior portal access revoked" }),
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  return (
    <BmSection
      icon={Scale}
      title="Lease & legal"
      description="Legal cases and lease details for your blocks. The system never gives legal conclusions."
      testId="page-bm-legal"
    >
      <BmPanel title="Block filter">
        <BmBlockSelect value={blockId} onValueChange={setBlockId} optional />
      </BmPanel>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex h-auto flex-wrap gap-1">
          <TabsTrigger value="leases">Lease register</TabsTrigger>
          <TabsTrigger value="cases">Consents/cases</TabsTrigger>
          <TabsTrigger value="transfers">Transfers/Sales packs</TabsTrigger>
          <TabsTrigger value="cosec">Company secretarial</TabsTrigger>
          <TabsTrigger value="kyc">Ownership/KYC</TabsTrigger>
        </TabsList>

        <TabsContent value="leases" className="space-y-3">
          <BmPanel title="Register lease">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Unit label</Label>
                <Input value={unitLabel} onChange={(e) => setUnitLabel(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Parties (comma-separated)</Label>
                <Input value={parties} onChange={(e) => setParties(e.target.value)} />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Demise summary</Label>
                <Input value={demise} onChange={(e) => setDemise(e.target.value)} />
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <Button disabled={!blockId} onClick={() => createLease.mutate()}>
                Save lease
              </Button>
            </div>
          </BmPanel>
          {leases.length === 0 ? (
            <BmEmptyState icon={FileText} title="No leases" description="Register a lease for this block." />
          ) : (
            <BmListSection title="Lease register" count={leases.length}>
              {leases.map((l) => (
                <BmListCard
                  key={l.id}
                  href={`/block-management/legal/leases/${l.id}`}
                  icon={FileText}
                  title={l.unitLabel || l.demiseSummary || "Lease"}
                  subtitle={
                    <span className="inline-flex items-center gap-1">
                      <Building2 className="h-3 w-3" />
                      {blockLabels.get(l.blockId) || l.blockId}
                    </span>
                  }
                  meta={
                    <>
                      <BmMetaChip>{(l.partiesJson || []).length} parties</BmMetaChip>
                      <BmMetaChip>
                        {(l.verifiedClausesJson || []).filter((c: any) => c.verified).length} verified
                        clauses
                      </BmMetaChip>
                    </>
                  }
                  badges={
                    <StatusBadge tone="info" appearance="soft">
                      {l.status}
                    </StatusBadge>
                  }
                />
              ))}
            </BmListSection>
          )}
        </TabsContent>

        <TabsContent value="cases" className="space-y-3">
          <BmPanel title="New case">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 items-end">
              <div className="space-y-2">
                <Label>Type</Label>
                <Select value={caseType} onValueChange={setCaseType}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LEGAL_CASE_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t.replace(/_/g, " ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button disabled={!blockId} onClick={() => createCase.mutate()} className="w-full sm:w-auto">
                Create case
              </Button>
            </div>
          </BmPanel>
          {cases.length === 0 ? (
            <BmEmptyState icon={Scale} title="No legal cases" description="Create the first case for a block." />
          ) : (
            <BmListSection title="Cases" count={cases.length}>
              {cases.map((c) => {
                const created = formatShortDate(c.createdAt);
                const due = formatShortDate(c.dueAt);
                return (
                  <BmListCard
                    key={c.id}
                    href={`/block-management/legal/${c.id}`}
                    icon={Scale}
                    title={
                      <span className="capitalize">
                        {String(c.caseType || "Case").replace(/_/g, " ")}
                      </span>
                    }
                    subtitle={
                      <span className="inline-flex items-center gap-1">
                        <Building2 className="h-3 w-3" />
                        {blockLabels.get(c.blockId) || c.blockId || "—"}
                      </span>
                    }
                    meta={
                      <>
                        {created ? <BmMetaChip>Opened {created}</BmMetaChip> : null}
                        {due ? <BmMetaChip>Due {due}</BmMetaChip> : null}
                      </>
                    }
                    badges={
                      <StatusBadge tone={caseTone(c.status)} appearance="soft">
                        <span className="capitalize">
                          {String(c.status || "open").replace(/_/g, " ")}
                        </span>
                      </StatusBadge>
                    }
                  />
                );
              })}
            </BmListSection>
          )}
        </TabsContent>

        <TabsContent value="transfers" className="space-y-3">
          <BmPanel title="Ownership transfer" description="Updates who owns what and removes the former owner’s portal access.">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
              <BmContactSelect
                label="From contact *"
                value={transferFrom}
                onValueChange={setTransferFrom}
              />
              <BmContactSelect
                label="To contact *"
                value={transferTo}
                onValueChange={setTransferTo}
              />
              <div className="space-y-2">
                <Label>Effective date</Label>
                <Input type="date" value={transferDate} onChange={(e) => setTransferDate(e.target.value)} />
              </div>
              <Button
                disabled={!blockId || !transferFrom || !transferTo}
                onClick={() => transfer.mutate()}
              >
                Transfer
              </Button>
            </div>
          </BmPanel>
          <BmPanel title="Export sales pack" description="Private documents are hidden unless you’re authorised to include them.">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 items-end">
              <div className="space-y-2">
                <Label>Title</Label>
                <Input value={packTitle} onChange={(e) => setPackTitle(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Lease (optional)</Label>
                <Select
                  value={packLeaseId || "__none"}
                  onValueChange={(v) => setPackLeaseId(v === "__none" ? "" : v)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select lease" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none">None</SelectItem>
                    {leases.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.unitLabel || "Lease"} · {formatShortDate(l.startAt) || l.id.slice(0, 8)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-2 pb-2">
                <Checkbox
                  checked={includeRestricted}
                  onCheckedChange={(v) => setIncludeRestricted(!!v)}
                  id="restr"
                />
                <Label htmlFor="restr">Authorise restricted</Label>
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <Button disabled={!blockId} onClick={() => exportPack.mutate()}>
                Export pack
              </Button>
            </div>
          </BmPanel>
          <BmListSection title="Exports" count={packs.length}>
            {packs.map((p) => (
              <BmListCard
                key={p.id}
                icon={FileText}
                title={p.title}
                meta={
                  <>
                    <BmMetaChip>{(p.redactionsJson || []).length} redactions</BmMetaChip>
                    {p.includeRestricted ? <BmMetaChip>Restricted included</BmMetaChip> : null}
                  </>
                }
              />
            ))}
          </BmListSection>
        </TabsContent>

        <TabsContent value="cosec" className="space-y-3">
          <BmPanel title="Board / filing tracker" description="Track what needs doing. Nothing is filed automatically.">
            <div className="flex gap-2">
              <Input
                value={coSecTitle}
                onChange={(e) => setCoSecTitle(e.target.value)}
                placeholder="Filing / board action"
              />
              <Button disabled={!blockId || !coSecTitle} onClick={() => createCoSec.mutate()}>
                Add
              </Button>
            </div>
          </BmPanel>
          <BmListSection title="Items" count={coSec.length}>
            {coSec.map((i) => (
              <div id={`legal-filing-${i.id}`} key={i.id}>
              <BmListCard
                className={urlFilingId === i.id ? "ring-2 ring-amber-300" : undefined}
                title={i.title}
                meta={<BmMetaChip>{i.status}</BmMetaChip>}
              />
              </div>
            ))}
          </BmListSection>
        </TabsContent>

        <TabsContent value="kyc" className="space-y-3">
          <BmPanel title="Ownership and identity checks" description="Identity documents stay restricted.">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <BmContactSelect
                  label="Contact *"
                  value={kycContactId}
                  onValueChange={setKycContactId}
                />
              </div>
              <Button
                disabled={!blockId || !kycContactId || createKyc.isPending}
                onClick={() => createKyc.mutate()}
              >
                Open review
              </Button>
            </div>
          </BmPanel>
          <BmListSection title="Reviews" count={kyc.length}>
            {kyc.map((r) => (
              <div id={`legal-kyc-${r.id}`} key={r.id}>
              <BmListCard
                className={urlKycId === r.id ? "ring-2 ring-amber-300" : undefined}
                title={
                  (r.contactId && contactLabels.get(r.contactId)) ||
                  r.contactId ||
                  r.id
                }
                meta={<BmMetaChip>{r.status}</BmMetaChip>}
              />
              </div>
            ))}
          </BmListSection>
        </TabsContent>
      </Tabs>
    </BmSection>
  );
}
