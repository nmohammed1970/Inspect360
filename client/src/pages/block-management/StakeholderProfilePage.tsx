import { useMutation, useQuery } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Building2,
  FileText,
  History,
  MessageSquare,
  ShieldCheck,
  UserRound,
  Users,
} from "lucide-react";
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
import { useBmBlockLabelMap, useBmBlocks } from "./BmBlockSelect";
import { ContextualLink } from "@/navigation";

function verificationTone(status: string): SemanticTone {
  const s = status.toLowerCase();
  if (s === "verified") return "success";
  if (s === "rejected") return "critical";
  return "warning";
}

function formatShortDate(value?: string | null) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function portalLabel(scope?: string | null) {
  if (!scope || scope === "none") return "No portal access";
  if (scope === "unit") return "Property portal";
  if (scope === "block") return "Block portal";
  if (scope === "director") return "Director portal";
  return `${scope} portal`;
}

export default function StakeholderProfilePage() {
  const { toast } = useToast();
  const [, params] = useRoute("/block-management/people/:stakeholderId");
  const stakeholderId = params?.stakeholderId || "";
  const [inviteScope, setInviteScope] = useState("unit");
  const { data: blocks = [] } = useBmBlocks();
  const blockLabels = useBmBlockLabelMap(blocks);

  const { data: profile, isLoading, refetch } = useQuery<any>({
    queryKey: ["/api/block-management/stakeholders", stakeholderId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/stakeholders/${stakeholderId}`)).json(),
    enabled: !!stakeholderId,
  });

  const inviteMutation = useMutation({
    mutationFn: async () =>
      (
        await apiRequest(
          "POST",
          `/api/block-management/stakeholders/${stakeholderId}/invite-portal`,
          { portalScope: inviteScope },
        )
      ).json(),
    onSuccess: (r) => {
      refetch();
      toast({ title: "Portal invite", description: r?.message || "Updated" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const revokeMutation = useMutation({
    mutationFn: async () =>
      apiRequest(
        "POST",
        `/api/block-management/stakeholders/${stakeholderId}/revoke-portal`,
        {},
      ),
    onSuccess: () => {
      refetch();
      toast({ title: "Portal access revoked" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const verifyMutation = useMutation({
    mutationFn: async (verificationStatus: string) =>
      apiRequest("PATCH", `/api/block-management/stakeholders/${stakeholderId}`, {
        verificationStatus,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["/api/block-management/stakeholders", stakeholderId],
      });
      toast({ title: "Verification updated" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  if (isLoading || !profile) {
    return (
      <BmSection icon={Users} title="Stakeholder" description="Loading profile…">
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Loading…
          </CardContent>
        </Card>
      </BmSection>
    );
  }

  const contactName = profile.contact
    ? [profile.contact.firstName, profile.contact.lastName].filter(Boolean).join(" ").trim() ||
      profile.contact.companyName ||
      profile.contact.email ||
      "Contact"
    : "No contact linked";

  return (
    <BmSection
      icon={UserRound}
      title={contactName}
      description={`${String(profile.role || "").replace(/_/g, " ")} · ${
        blockLabels.get(profile.blockId) || "Block"
      }`}
      testId="page-bm-stakeholder-profile"
      actions={
        <div className="flex flex-wrap gap-2">
          <ContextualLink
            href={`/communications?blockId=${encodeURIComponent(profile.blockId)}`}
            fromLabel={contactName}
            trail={[
              { href: "/block-management", label: "Block Management" },
              { href: "/block-management/people", label: "People & stakeholders" },
              {
                href: `/block-management/people/${stakeholderId}`,
                label: contactName,
              },
            ]}
          >
            <Button variant="outline">Open Hub</Button>
          </ContextualLink>
          <ContextualLink
            href={`/communications/cases/new?blockId=${encodeURIComponent(profile.blockId)}${
              profile.propertyId ? `&propertyId=${encodeURIComponent(profile.propertyId)}` : ""
            }`}
            fromLabel={contactName}
            trail={[
              { href: "/block-management/people", label: "People & stakeholders" },
              {
                href: `/block-management/people/${stakeholderId}`,
                label: contactName,
              },
            ]}
          >
            <Button>Create case</Button>
          </ContextualLink>
        </div>
      }
    >
      <div className="flex flex-wrap gap-2">
        <StatusBadge tone={verificationTone(profile.verificationStatus)} appearance="soft">
          <span className="inline-flex items-center gap-1 capitalize">
            <ShieldCheck className="h-3 w-3" />
            {profile.verificationStatus}
          </span>
        </StatusBadge>
        <BmMetaChip>{portalLabel(profile.portalScope)}</BmMetaChip>
        <BmMetaChip>
          Invite: {profile.portalInviteStatus || "none"}
        </BmMetaChip>
        {profile.caseCount != null ? (
          <BmMetaChip>{profile.caseCount} open case(s)</BmMetaChip>
        ) : null}
      </div>

      <Tabs defaultValue="summary" className="space-y-4">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="summary">Summary</TabsTrigger>
          <TabsTrigger value="units">Units</TabsTrigger>
          <TabsTrigger value="cases">Cases</TabsTrigger>
          <TabsTrigger value="comms">Comms</TabsTrigger>
          <TabsTrigger value="docs">Docs</TabsTrigger>
          <TabsTrigger value="access">Access</TabsTrigger>
        </TabsList>

        <TabsContent value="summary" className="space-y-4">
          <BmPanel title="Role summary">
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <span className="text-muted-foreground">Role</span>
                <div className="capitalize">{String(profile.role).replace(/_/g, " ")}</div>
              </div>
              <div>
                <span className="text-muted-foreground">Effective</span>
                <div>
                  {formatShortDate(profile.effectiveFrom) || "—"}
                  {profile.effectiveTo
                    ? ` → ${formatShortDate(profile.effectiveTo)}`
                    : " → ongoing"}
                </div>
              </div>
              <div>
                <span className="text-muted-foreground">Unit</span>
                <div>
                  {profile.property?.name || profile.property?.address || "Block-level"}
                </div>
              </div>
              <div>
                <span className="text-muted-foreground">Service address</span>
                <div>{profile.serviceAddress || "—"}</div>
              </div>
              <div className="sm:col-span-2">
                <span className="text-muted-foreground">Preferences</span>
                <div>{profile.contactPreferences || "—"}</div>
              </div>
              <div className="sm:col-span-2">
                <span className="text-muted-foreground">Notes</span>
                <div>{profile.notes || "—"}</div>
              </div>
            </div>
          </BmPanel>

          <BmPanel title="Verification">
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => verifyMutation.mutate("verified")}
              >
                Mark verified
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => verifyMutation.mutate("unverified")}
              >
                Mark unverified
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => verifyMutation.mutate("rejected")}
              >
                Reject
              </Button>
            </div>
          </BmPanel>

          <BmPanel title="Portal access" description="Uses existing auth when a user can be matched by contact email / linked user.">
            <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto] items-end">
              <div className="space-y-2">
                <Label>Invite scope</Label>
                <Select value={inviteScope} onValueChange={setInviteScope}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unit">Property</SelectItem>
                    <SelectItem value="block">Block</SelectItem>
                    <SelectItem value="director">Director</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Button onClick={() => inviteMutation.mutate()} disabled={inviteMutation.isPending}>
                Invite portal
              </Button>
              <Button
                variant="outline"
                onClick={() => revokeMutation.mutate()}
                disabled={revokeMutation.isPending}
              >
                Revoke portal
              </Button>
            </div>
          </BmPanel>
        </TabsContent>

        <TabsContent value="units" className="space-y-3">
          {(profile.relatedRoles || []).length === 0 ? (
            <BmEmptyState icon={Building2} title="No linked roles" description="No other roles for this contact." />
          ) : (
            <BmListSection title="Linked units / roles" count={profile.relatedRoles.length}>
              {profile.relatedRoles.map((r: any) => (
                <BmListCard
                  key={r.id}
                  href={`/block-management/people/${r.id}`}
                  icon={Building2}
                  title={<span className="capitalize">{String(r.role).replace(/_/g, " ")}</span>}
                  subtitle={blockLabels.get(r.blockId) || r.blockId}
                  meta={
                    <>
                      <BmMetaChip>
                        {formatShortDate(r.effectiveFrom) || "—"}
                        {r.effectiveTo ? ` → ${formatShortDate(r.effectiveTo)}` : " → ongoing"}
                      </BmMetaChip>
                      <BmMetaChip>{portalLabel(r.portalScope)}</BmMetaChip>
                    </>
                  }
                  badges={
                    <StatusBadge tone={verificationTone(r.verificationStatus)} appearance="soft">
                      <span className="capitalize">{r.verificationStatus}</span>
                    </StatusBadge>
                  }
                />
              ))}
            </BmListSection>
          )}
        </TabsContent>

        <TabsContent value="cases" className="space-y-3">
          {(profile.cases || []).length === 0 ? (
            <BmEmptyState
              icon={MessageSquare}
              title="No cases"
              description="Hub cases for this block/unit will appear here."
            />
          ) : (
            <BmListSection title="Cases" count={profile.cases.length}>
              {profile.cases.map((c: any) => (
                <BmListCard
                  key={c.id}
                  href={`/communications/cases/${c.id}`}
                  icon={MessageSquare}
                  title={c.subject || c.reference || "Case"}
                  subtitle={c.reference}
                  meta={
                    <>
                      <BmMetaChip>{c.priority}</BmMetaChip>
                      {c.updatedAt ? (
                        <BmMetaChip>Updated {formatShortDate(c.updatedAt)}</BmMetaChip>
                      ) : null}
                    </>
                  }
                  badges={
                    <StatusBadge tone="info" appearance="soft">
                      <span className="capitalize">{String(c.status).replace(/_/g, " ")}</span>
                    </StatusBadge>
                  }
                />
              ))}
            </BmListSection>
          )}
        </TabsContent>

        <TabsContent value="comms" className="space-y-3">
          <BmPanel title="Communications">
            <p className="text-sm text-muted-foreground mb-3">
              Cases stay in Communications Hub. Open the thread or start a new case with this
              block prefilled.
            </p>
            <div className="flex flex-wrap gap-2">
              <ContextualLink
                href={`/communications?blockId=${encodeURIComponent(profile.blockId)}`}
                fromLabel={contactName}
              >
                <Button variant="outline">Block cases</Button>
              </ContextualLink>
              <ContextualLink
                href={`/communications/cases/new?blockId=${encodeURIComponent(profile.blockId)}`}
                fromLabel={contactName}
              >
                <Button>New Hub case</Button>
              </ContextualLink>
            </div>
          </BmPanel>
        </TabsContent>

        <TabsContent value="docs" className="space-y-3">
          {(profile.documents || []).length === 0 ? (
            <BmEmptyState
              icon={FileText}
              title="No documents"
              description="Authorised building documents for this block/unit will list here."
            />
          ) : (
            <BmListSection title="Documents" count={profile.documents.length}>
              {profile.documents.map((d: any) => (
                <BmListCard
                  key={d.id}
                  href="/block-management/documents"
                  icon={FileText}
                  title={d.title}
                  subtitle={d.category}
                  badges={
                    <StatusBadge tone="muted" appearance="soft">
                      <span className="capitalize">{String(d.status).replace(/_/g, " ")}</span>
                    </StatusBadge>
                  }
                />
              ))}
            </BmListSection>
          )}
        </TabsContent>

        <TabsContent value="access" className="space-y-3">
          {(profile.accessHistory || []).length === 0 ? (
            <BmEmptyState
              icon={History}
              title="No access events"
              description="Portal invite/revoke and role changes will appear in access history."
            />
          ) : (
            <BmListSection title="Access history" count={profile.accessHistory.length}>
              {profile.accessHistory.map((e: any) => (
                <BmListCard
                  key={e.id}
                  icon={History}
                  title={e.action}
                  subtitle={e.summary || "—"}
                  meta={
                    e.createdAt ? (
                      <BmMetaChip>{formatShortDate(e.createdAt)}</BmMetaChip>
                    ) : null
                  }
                />
              ))}
            </BmListSection>
          )}
        </TabsContent>
      </Tabs>
    </BmSection>
  );
}
