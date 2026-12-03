import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Building2, ShieldCheck, UserRound, Users } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { StatusBadge } from "@/components/StatusBadge";
import type { SemanticTone } from "@shared/statusPriorityStyles";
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
import { ContextualLink } from "@/navigation";
import { useAuth } from "@/hooks/useAuth";

type Stakeholder = {
  id: string;
  blockId: string;
  role: string;
  contactId?: string | null;
  userId?: string | null;
  propertyId?: string | null;
  verificationStatus: string;
  portalScope?: string | null;
  caseCount?: number;
  contactName?: string | null;
  contactEmail?: string | null;
  unitLabel?: string | null;
  effectiveFrom?: string | null;
  allowsCoOwnership?: boolean;
};

type PropertyOption = { id: string; name: string; address?: string; blockId?: string | null };

const ROLE_OPTIONS = [
  { value: "leaseholder", label: "Leaseholder" },
  { value: "occupier", label: "Occupier" },
  { value: "director", label: "Director" },
  { value: "freeholder", label: "Freeholder" },
  { value: "agent", label: "Agent" },
  { value: "other", label: "Other" },
] as const;

function verificationTone(status: string): SemanticTone {
  const s = status.toLowerCase();
  if (s === "verified") return "success";
  if (s === "rejected") return "critical";
  return "warning";
}

function portalLabel(scope?: string | null) {
  if (!scope || scope === "none") return "No portal access";
  if (scope === "unit") return "Property portal";
  if (scope === "block") return "Block portal";
  if (scope === "director") return "Director portal";
  return `${scope} portal`;
}

export default function PeopleDirectoryPage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const [blockId, setBlockId] = useState("");
  const [propertyId, setPropertyId] = useState("");
  const [filterRole, setFilterRole] = useState("");
  const [filterVerification, setFilterVerification] = useState("");
  const [filterPortal, setFilterPortal] = useState("");

  const [linkRoles, setLinkRoles] = useState<string[]>(["leaseholder"]);
  const [contactId, setContactId] = useState("");
  const [linkPropertyId, setLinkPropertyId] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [portalScope, setPortalScope] = useState("none");
  const [allowsCoOwnership, setAllowsCoOwnership] = useState(false);
  const [serviceAddress, setServiceAddress] = useState("");
  const [contactPreferences, setContactPreferences] = useState("");
  const [verificationEvidenceUrl, setVerificationEvidenceUrl] = useState("");

  const [noticeSubject, setNoticeSubject] = useState("");
  const [noticeBody, setNoticeBody] = useState("");
  const [noticePreview, setNoticePreview] = useState<any[] | null>(null);

  const [transferFromContactId, setTransferFromContactId] = useState("");
  const [transferToContactId, setTransferToContactId] = useState("");
  const [transferDate, setTransferDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [transferPropertyId, setTransferPropertyId] = useState("");

  const { data: blocks = [] } = useBmBlocks();
  const blockLabels = useBmBlockLabelMap(blocks);
  const { data: contacts = [] } = useBmContacts();
  const contactLabels = useBmContactLabelMap(contacts);

  const { data: properties = [] } = useQuery<PropertyOption[]>({
    queryKey: ["/api/properties", "bm-people", blockId || "all"],
    queryFn: async () => {
      const res = await fetch("/api/properties", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load properties");
      const rows = (await res.json()) as PropertyOption[];
      return blockId ? rows.filter((p) => p.blockId === blockId) : rows;
    },
    enabled: !!user?.organizationId,
  });

  const propertyLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of properties) map.set(p.id, p.name || p.address || p.id);
    return map;
  }, [properties]);

  const queryKey = [
    "/api/block-management/stakeholders",
    blockId || "all",
    propertyId || "",
    filterRole || "",
    filterVerification || "",
    filterPortal || "",
  ];

  const { data: stakeholders = [], refetch } = useQuery<Stakeholder[]>({
    queryKey,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (blockId) params.set("blockId", blockId);
      if (propertyId) params.set("propertyId", propertyId);
      if (filterRole) params.set("role", filterRole);
      if (filterVerification) params.set("verificationStatus", filterVerification);
      if (filterPortal) params.set("portalScope", filterPortal);
      const q = params.toString() ? `?${params}` : "";
      return (await apiRequest("GET", `/api/block-management/stakeholders${q}`)).json();
    },
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/stakeholders", {
        blockId,
        contactId,
        roles: linkRoles,
        propertyId: linkPropertyId || null,
        effectiveFrom,
        portalScope,
        verificationStatus: "unverified",
        allowsCoOwnership,
        serviceAddress: serviceAddress || null,
        contactPreferences: contactPreferences || null,
        verificationEvidenceUrl: verificationEvidenceUrl || null,
      }),
    onSuccess: () => {
      refetch();
      queryClient.invalidateQueries({ queryKey: ["/api/block-management/stakeholders"] });
      toast({ title: "Stakeholder linked" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const previewNoticeMutation = useMutation({
    mutationFn: async () =>
      (
        await apiRequest("POST", "/api/block-management/people/notice/preview", {
          blockId,
          roles: filterRole ? [filterRole] : undefined,
        })
      ).json(),
    onSuccess: (rows) => setNoticePreview(rows),
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const sendNoticeMutation = useMutation({
    mutationFn: async () =>
      (
        await apiRequest("POST", "/api/block-management/people/notice", {
          blockId,
          subject: noticeSubject,
          body: noticeBody,
          roles: filterRole ? [filterRole] : undefined,
        })
      ).json(),
    onSuccess: (r) => {
      toast({
        title: "Building notice created in Hub",
        description: r?.case?.reference ? `Case ${r.case.reference}` : undefined,
      });
      setNoticeSubject("");
      setNoticeBody("");
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const transferMutation = useMutation({
    mutationFn: async () =>
      (
        await apiRequest("POST", "/api/block-management/stakeholders/transfer", {
          blockId,
          propertyId: transferPropertyId || null,
          fromContactId: transferFromContactId,
          toContactId: transferToContactId,
          effectiveDate: transferDate,
        })
      ).json(),
    onSuccess: () => {
      refetch();
      toast({ title: "Ownership transferred — prior roles ended, portal revoked" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const toggleRole = (role: string, checked: boolean) => {
    setLinkRoles((prev) =>
      checked ? [...new Set([...prev, role])] : prev.filter((r) => r !== role),
    );
  };

  return (
    <BmSection
      icon={Users}
      title="People & stakeholders"
      description="Roles on top of Contacts / tenancies. Cases stay in Communications Hub."
      testId="page-bm-people"
      actions={
        blockId ? (
          <ContextualLink
            href={`/communications?blockId=${encodeURIComponent(blockId)}`}
            fromLabel="People & stakeholders"
            trail={[
              { href: "/block-management", label: "Block Management" },
              { href: "/block-management/people", label: "People & stakeholders" },
            ]}
          >
            <Button variant="outline">Hub cases for block</Button>
          </ContextualLink>
        ) : null
      }
    >
      <BmPanel title="Filters" description="Directory filters by block/unit, role, verification and portal.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <BmBlockSelect value={blockId} onValueChange={(v) => { setBlockId(v); setPropertyId(""); setLinkPropertyId(""); }} optional />
          <div className="space-y-2">
            <Label>Unit</Label>
            <Select
              value={propertyId || "__all"}
              onValueChange={(v) => setPropertyId(v === "__all" ? "" : v)}
              disabled={!blockId}
            >
              <SelectTrigger>
                <SelectValue placeholder="All units" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">All units</SelectItem>
                {properties.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name || p.address}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Role</Label>
            <Select
              value={filterRole || "__all"}
              onValueChange={(v) => setFilterRole(v === "__all" ? "" : v)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">All roles</SelectItem>
                {ROLE_OPTIONS.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Verification</Label>
            <Select
              value={filterVerification || "__all"}
              onValueChange={(v) => setFilterVerification(v === "__all" ? "" : v)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">All</SelectItem>
                <SelectItem value="unverified">Unverified</SelectItem>
                <SelectItem value="verified">Verified</SelectItem>
                <SelectItem value="rejected">Rejected</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Portal</Label>
            <Select
              value={filterPortal || "__all"}
              onValueChange={(v) => setFilterPortal(v === "__all" ? "" : v)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">All</SelectItem>
                <SelectItem value="none">None</SelectItem>
                <SelectItem value="unit">Property</SelectItem>
                <SelectItem value="block">Block</SelectItem>
                <SelectItem value="director">Director</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </BmPanel>

      <BmPanel
        title="Link stakeholder"
        description="Contact-first search. Effective from is required. Multiple roles create separate relationship rows."
      >
        {!blockId ? (
          <p className="text-sm text-muted-foreground">Select a block above to link a contact role.</p>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <BmContactSelect value={contactId} onValueChange={setContactId} />
              <div className="space-y-2">
                <Label>Unit</Label>
                <Select
                  value={linkPropertyId || "__block"}
                  onValueChange={(v) => setLinkPropertyId(v === "__block" ? "" : v)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__block">Block-level</SelectItem>
                    {properties.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name || p.address}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Effective from *</Label>
                <Input
                  type="date"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Portal scope</Label>
                <Select value={portalScope} onValueChange={setPortalScope}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    <SelectItem value="unit">Property</SelectItem>
                    <SelectItem value="block">Block</SelectItem>
                    <SelectItem value="director">Director</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Service address</Label>
                <Input
                  value={serviceAddress}
                  onChange={(e) => setServiceAddress(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Verification evidence URL</Label>
                <Input
                  value={verificationEvidenceUrl}
                  onChange={(e) => setVerificationEvidenceUrl(e.target.value)}
                />
              </div>
              <div className="space-y-2 sm:col-span-2 lg:col-span-3">
                <Label>Contact preferences</Label>
                <Input
                  value={contactPreferences}
                  onChange={(e) => setContactPreferences(e.target.value)}
                  placeholder="e.g. email preferred, no SMS"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Roles *</Label>
              <div className="flex flex-wrap gap-3">
                {ROLE_OPTIONS.map((r) => (
                  <label key={r.value} className="inline-flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={linkRoles.includes(r.value)}
                      onCheckedChange={(c) => toggleRole(r.value, !!c)}
                    />
                    {r.label}
                  </label>
                ))}
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-sm">
              <Checkbox
                checked={allowsCoOwnership}
                onCheckedChange={(c) => setAllowsCoOwnership(!!c)}
              />
              Allow co-ownership (overlapping exclusive roles)
            </label>
            <Button
              disabled={!contactId || !effectiveFrom || linkRoles.length === 0 || createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              Link stakeholder
            </Button>
          </div>
        )}
      </BmPanel>

      {blockId ? (
        <BmPanel
          title="Building notice"
          description="Preview recipients, then create a Hub case with the recipient list attached."
        >
          <div className="space-y-3">
            <div className="space-y-2">
              <Label>Subject</Label>
              <Input value={noticeSubject} onChange={(e) => setNoticeSubject(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Body</Label>
              <Textarea
                value={noticeBody}
                onChange={(e) => setNoticeBody(e.target.value)}
                rows={3}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() => previewNoticeMutation.mutate()}
                disabled={previewNoticeMutation.isPending}
              >
                Preview recipients
              </Button>
              <Button
                disabled={
                  !noticeSubject.trim() ||
                  !noticeBody.trim() ||
                  sendNoticeMutation.isPending
                }
                onClick={() => sendNoticeMutation.mutate()}
              >
                Send via Hub
              </Button>
            </div>
            {noticePreview ? (
              <div className="rounded-md border border-border/80 bg-muted/20 p-3 text-sm space-y-1">
                <div className="font-medium">{noticePreview.length} recipient(s)</div>
                {noticePreview.slice(0, 12).map((r) => (
                  <div key={r.stakeholderId} className="text-muted-foreground">
                    {r.contactName || r.contactId} · {r.role}
                    {r.contactEmail ? ` · ${r.contactEmail}` : ""}
                  </div>
                ))}
                {noticePreview.length > 12 ? (
                  <div className="text-muted-foreground">…and {noticePreview.length - 12} more</div>
                ) : null}
              </div>
            ) : null}
          </div>
        </BmPanel>
      ) : null}

      {blockId ? (
        <BmPanel
          title="Ownership transfer"
          description="Ends prior ownership roles and revokes portal access at the effective date, then links the new contact."
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 items-end">
            <BmContactSelect
              label="From contact"
              value={transferFromContactId}
              onValueChange={setTransferFromContactId}
            />
            <BmContactSelect
              label="To contact"
              value={transferToContactId}
              onValueChange={setTransferToContactId}
            />
            <div className="space-y-2">
              <Label>Effective date *</Label>
              <Input
                type="date"
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Unit (optional)</Label>
              <Select
                value={transferPropertyId || "__block"}
                onValueChange={(v) => setTransferPropertyId(v === "__block" ? "" : v)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__block">Whole block</SelectItem>
                  {properties.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name || p.address}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              disabled={
                !transferFromContactId ||
                !transferToContactId ||
                !transferDate ||
                transferMutation.isPending
              }
              onClick={() => transferMutation.mutate()}
            >
              Transfer ownership
            </Button>
          </div>
        </BmPanel>
      ) : null}

      {stakeholders.length === 0 ? (
        <BmEmptyState
          icon={Users}
          title="No stakeholders yet"
          description={
            blockId
              ? "Link a contact with a role to start the directory for this block."
              : "No stakeholders across blocks yet. Select a block to link the first contact."
          }
        />
      ) : (
        <BmListSection
          title={blockId ? "Block directory" : "All stakeholders"}
          count={stakeholders.length}
        >
          {stakeholders.map((s) => {
            const contactName =
              s.contactName ||
              (s.contactId ? contactLabels.get(s.contactId) || "Linked contact" : "No contact linked");
            return (
              <BmListCard
                key={s.id}
                href={`/block-management/people/${s.id}`}
                icon={UserRound}
                title={<span className="capitalize">{s.role.replace(/_/g, " ")}</span>}
                subtitle={contactName}
                meta={
                  <>
                    <BmMetaChip>
                      <Building2 className="mr-1 h-3 w-3" />
                      {blockLabels.get(s.blockId) || s.blockId}
                    </BmMetaChip>
                    <BmMetaChip>
                      {s.propertyId
                        ? propertyLabels.get(s.propertyId) || s.unitLabel || "Property-linked"
                        : "Block-level"}
                    </BmMetaChip>
                    <BmMetaChip>{portalLabel(s.portalScope)}</BmMetaChip>
                    {typeof s.caseCount === "number" ? (
                      <BmMetaChip>{s.caseCount} open case(s)</BmMetaChip>
                    ) : null}
                  </>
                }
                badges={
                  <StatusBadge tone={verificationTone(s.verificationStatus)} appearance="soft">
                    <span className="inline-flex items-center gap-1 capitalize">
                      <ShieldCheck className="h-3 w-3" />
                      {s.verificationStatus}
                    </span>
                  </StatusBadge>
                }
              />
            );
          })}
        </BmListSection>
      )}
    </BmSection>
  );
}
