import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Settings, Loader2, Download } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { IvyCharacter } from "@/components/ivy/IvyCharacter";
import { ivyShellCard, ivyShellHeader } from "@/components/ivy/ivyChrome";
import { pagePad } from "@/lib/responsive";
import { cn } from "@/lib/utils";

type ActionMeta = {
  type: string;
  label: string;
  description: string;
  risk: string;
};

export default function IvySettings() {
  const { toast } = useToast();
  const { user } = useAuth();
  const isOwner = user?.role === "owner";

  const { data: status, refetch: refetchStatus } = useQuery<{ enabled: boolean; policy?: any }>({
    queryKey: ["/api/ivy/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/status")).json(),
  });

  const { data: actionsData } = useQuery<{ actions: ActionMeta[] }>({
    queryKey: ["/api/ivy/actions"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/actions")).json(),
    enabled: !!status?.enabled,
  });

  const [autonomy, setAutonomy] = useState("employee");
  const [briefingHour, setBriefingHour] = useState(8);
  const [briefingMinute, setBriefingMinute] = useState(30);
  const [maxSpend, setMaxSpend] = useState(0);
  const [hourlyCost, setHourlyCost] = useState<string>("");
  const [retentionDays, setRetentionDays] = useState(365);
  const [workingHoursStart, setWorkingHoursStart] = useState(8);
  const [workingHoursEnd, setWorkingHoursEnd] = useState(18);
  const [escalationHours, setEscalationHours] = useState(48);
  const [channelsEnabled, setChannelsEnabled] = useState("email,portal");
  const [approvalChainNote, setApprovalChainNote] = useState("");
  const [paused, setPaused] = useState(false);
  const [permitted, setPermitted] = useState<string[]>([]);
  const [reminderWindows, setReminderWindows] = useState("30,14,7,3,0");
  const [staleTaskDays, setStaleTaskDays] = useState(7);
  const [quietHoursStart, setQuietHoursStart] = useState(22);
  const [quietHoursEnd, setQuietHoursEnd] = useState(7);
  const [notifyCriticalInApp, setNotifyCriticalInApp] = useState(true);
  const [notifyBriefingInApp, setNotifyBriefingInApp] = useState(true);

  const { data: channelStatus } = useQuery<any>({
    queryKey: ["/api/ivy/channels/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/channels/status")).json(),
    enabled: !!status?.enabled,
  });

  useEffect(() => {
    const p = status?.policy;
    if (!p) return;
    setAutonomy(p.autonomyLevel || "employee");
    setBriefingHour(p.briefingHour ?? 8);
    setBriefingMinute(p.briefingMinute ?? 30);
    setMaxSpend(p.maxSpendMinor ?? 0);
    setHourlyCost(p.hourlyCostMinor != null ? String(p.hourlyCostMinor) : "");
    const rules = (p.rulesJson as any) || {};
    setRetentionDays(Number(rules.retentionDays) || 365);
    setWorkingHoursStart(Number(rules.workingHoursStart) || 8);
    setWorkingHoursEnd(Number(rules.workingHoursEnd) || 18);
    setEscalationHours(Number(rules.escalationHours) || 48);
    setChannelsEnabled(
      Array.isArray(rules.channelsEnabled)
        ? rules.channelsEnabled.join(",")
        : String(rules.channelsEnabled || "email,portal"),
    );
    setApprovalChainNote(String(rules.approvalChainNote || ""));
    setPaused(!!p.pauseAutomation);
    setPermitted(Array.isArray(p.permittedActionsJson) ? [...p.permittedActionsJson] : []);
    setReminderWindows(
      Array.isArray(rules.reminderWindowsDays)
        ? rules.reminderWindowsDays.join(",")
        : String(rules.reminderWindowsDays || "30,14,7,3,0"),
    );
    setStaleTaskDays(Number(rules.staleTaskDays) || 7);
    setQuietHoursStart(
      Number.isFinite(Number(rules.quietHoursStart)) ? Number(rules.quietHoursStart) : 22,
    );
    setQuietHoursEnd(
      Number.isFinite(Number(rules.quietHoursEnd)) ? Number(rules.quietHoursEnd) : 7,
    );
    setNotifyCriticalInApp(rules.notifyCriticalInApp !== false);
    setNotifyBriefingInApp(rules.notifyBriefingInApp !== false);
  }, [status?.policy]);

  const actions = actionsData?.actions || [];
  const permittedSet = useMemo(() => new Set(permitted), [permitted]);

  const enableMut = useMutation({
    mutationFn: async (enabled: boolean) =>
      (await apiRequest("POST", "/api/ivy/org/enable", { enabled })).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/status"] });
      refetchStatus();
      toast({ title: "IVY flag updated" });
    },
    onError: (e: any) => toast({ variant: "destructive", title: "Failed", description: e.message }),
  });

  const saveMut = useMutation({
    mutationFn: async () =>
      (
        await apiRequest("PUT", "/api/ivy/policies", {
          autonomyLevel: autonomy,
          briefingHour,
          briefingMinute,
          maxSpendMinor: maxSpend,
          hourlyCostMinor: hourlyCost === "" ? null : Number(hourlyCost),
          pauseAutomation: paused,
          permittedActionsJson: permitted,
          rulesJson: {
            ...((status?.policy?.rulesJson as Record<string, unknown>) || {}),
            retentionDays,
            workingHoursStart,
            workingHoursEnd,
            escalationHours,
            channelsEnabled: channelsEnabled
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
            approvalChainNote,
            reminderWindowsDays: reminderWindows
              .split(",")
              .map((s) => Number(s.trim()))
              .filter((n) => Number.isFinite(n) && n >= 0),
            staleTaskDays,
            quietHoursStart,
            quietHoursEnd,
            notifyCriticalInApp,
            notifyBriefingInApp,
          },
        })
      ).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/status"] });
      toast({ title: "Policy saved (new version)" });
    },
    onError: (e: any) => toast({ variant: "destructive", title: "Save failed", description: e.message }),
  });

  const pauseMut = useMutation({
    mutationFn: async (next: boolean) =>
      (await apiRequest("POST", "/api/ivy/automation/pause", { paused: next })).json(),
    onSuccess: (policy) => {
      setPaused(!!policy.pauseAutomation);
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/status"] });
      toast({ title: policy.pauseAutomation ? "Automation paused" : "Automation resumed" });
    },
  });

  const simulateMut = useMutation({
    mutationFn: async () =>
      (
        await apiRequest("POST", "/api/ivy/policies/simulate", {
          autonomyLevel: autonomy,
          maxSpendMinor: maxSpend,
          permittedActionsJson: permitted,
        })
      ).json(),
    onSuccess: (data) => {
      const changed = (data.diff || []).filter((d: any) => d.changed).map((d: any) => d.field);
      toast({
        title: "Simulation",
        description: changed.length ? `Would change: ${changed.join(", ")}` : "No policy fields would change",
      });
    },
  });

  const toggleAction = (type: string, on: boolean) => {
    setPermitted((prev) => {
      const set = new Set(prev);
      if (on) set.add(type);
      else set.delete(type);
      return [...set];
    });
  };

  return (
    <div className={cn("container mx-auto space-y-4", pagePad)} data-testid="ivy-settings">
      <div className={cn(ivyShellCard)}>
        <div className={cn(ivyShellHeader, "flex flex-wrap items-start justify-between gap-3 px-4 py-3")}>
          <div className="flex items-start gap-3 min-w-0">
            <IvyCharacter state={paused ? "paused" : status?.enabled ? "idle" : "paused"} size="lg" />
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-primary">Digital Employee</p>
              <PageHeader
                icon={Settings}
                title="Manage IVY"
                description="Employee default, action allowlist, spend limits, pause, audit export"
              />
              <p className="text-[11px] text-muted-foreground -mt-1">Looking at: Manage IVY</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" className="rounded-full" asChild>
              <Link href="/ivy">Workspace</Link>
            </Button>
            <Button variant="outline" className="rounded-full" asChild>
              <Link href="/ivy/watch">Portfolio Watch</Link>
            </Button>
          </div>
        </div>
      </div>

      <Card className={ivyShellCard}>
        <CardHeader>
          <CardTitle className="text-base">Outbound channels</CardTitle>
          <CardDescription>
            Crew dispatch / SMS via HeyTeam stays gated until the API contract is verified (Wave D). No fake live send.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>
            <span className="font-medium">HeyTeam:</span>{" "}
            {channelStatus?.heyteam?.connected
              ? "Connected"
              : channelStatus?.summary ||
                channelStatus?.heyteam?.note ||
                "Not connected — connect when API contract verified."}
          </p>
          <p>
            <span className="font-medium">SMS:</span>{" "}
            {channelStatus?.sms?.connected
              ? "Connected"
              : channelStatus?.sms?.note || "Hard-blocked until verified contract."}
          </p>
          <p className="text-xs text-muted-foreground">
            {channelStatus?.note ||
              "Employee-directed: silent auto-send remains disabled. Inbound triage stays suggestion-only."}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Organisation flag</CardTitle>
          <CardDescription>On by default for new organisations — owners can still disable</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">IVY enabled</p>
            <p className="text-xs text-muted-foreground">{status?.enabled ? "On" : "Off"}</p>
          </div>
          <Switch
            checked={!!status?.enabled}
            disabled={!isOwner || enableMut.isPending}
            onCheckedChange={(v) => enableMut.mutate(v)}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Policy</CardTitle>
          <CardDescription>
            Employee = user-directed Act for low-risk allowlisted actions. Money / legal / safety always need Decision Centre.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 max-w-xl">
          <div className="space-y-2">
            <Label>Autonomy</Label>
            <Select value={autonomy} onValueChange={setAutonomy} disabled={!isOwner || !status?.enabled}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="observer">Observer</SelectItem>
                <SelectItem value="assistant">Assistant</SelectItem>
                <SelectItem value="employee">Employee (default)</SelectItem>
                <SelectItem value="autopilot">Autopilot</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>Briefing hour</Label>
              <Input
                type="number"
                min={0}
                max={23}
                value={briefingHour}
                onChange={(e) => setBriefingHour(Number(e.target.value))}
                disabled={!isOwner || !status?.enabled}
              />
            </div>
            <div className="space-y-2">
              <Label>Briefing minute</Label>
              <Input
                type="number"
                min={0}
                max={59}
                value={briefingMinute}
                onChange={(e) => setBriefingMinute(Number(e.target.value))}
                disabled={!isOwner || !status?.enabled}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Max spend (minor units)</Label>
            <Input
              type="number"
              min={0}
              value={maxSpend}
              onChange={(e) => setMaxSpend(Number(e.target.value))}
              disabled={!isOwner || !status?.enabled}
            />
          </div>
          <div className="space-y-2">
            <Label>Hourly admin cost (minor units, optional — ROI N/A until set)</Label>
            <Input
              type="number"
              min={0}
              value={hourlyCost}
              onChange={(e) => setHourlyCost(e.target.value)}
              disabled={!isOwner || !status?.enabled}
              placeholder="Leave blank for N/A"
            />
          </div>
          <div className="space-y-2">
            <Label>Retention days (audit / IVY logs — purge is stub only)</Label>
            <Input
              type="number"
              min={30}
              value={retentionDays}
              onChange={(e) => setRetentionDays(Number(e.target.value) || 365)}
              disabled={!isOwner || !status?.enabled}
            />
            <p className="text-[11px] text-muted-foreground">
              Stored in policy rulesJson. Full UK GDPR DSAR product is out of wave — purge endpoint is a no-delete stub.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>Working hours start</Label>
              <Input
                type="number"
                min={0}
                max={23}
                value={workingHoursStart}
                onChange={(e) => setWorkingHoursStart(Number(e.target.value))}
                disabled={!isOwner || !status?.enabled}
              />
            </div>
            <div className="space-y-2">
              <Label>Working hours end</Label>
              <Input
                type="number"
                min={0}
                max={23}
                value={workingHoursEnd}
                onChange={(e) => setWorkingHoursEnd(Number(e.target.value))}
                disabled={!isOwner || !status?.enabled}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Escalation timer (hours)</Label>
            <Input
              type="number"
              min={1}
              value={escalationHours}
              onChange={(e) => setEscalationHours(Number(e.target.value) || 48)}
              disabled={!isOwner || !status?.enabled}
            />
          </div>
          <div className="space-y-2">
            <Label>Channels enabled (comma-separated)</Label>
            <Input
              value={channelsEnabled}
              onChange={(e) => setChannelsEnabled(e.target.value)}
              disabled={!isOwner || !status?.enabled}
              placeholder="email,portal,whatsapp"
            />
            {channelStatus ? (
              <p className="text-[11px] text-muted-foreground">
                Live status: email {channelStatus.providers?.email?.outbound}; WhatsApp{" "}
                {channelStatus.providers?.whatsapp?.outbound}; SMS/HeyTeam hard-blocked. Auto-send:{" "}
                {String(channelStatus.autoSend)}.
              </p>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label>Approval chain note</Label>
            <Input
              value={approvalChainNote}
              onChange={(e) => setApprovalChainNote(e.target.value)}
              disabled={!isOwner || !status?.enabled}
              placeholder="e.g. Owner → Compliance for spend &gt; limit"
            />
          </div>
          <div className="rounded border p-3 space-y-3">
            <div>
              <p className="text-sm font-medium">Monitor &amp; notifications</p>
              <p className="text-xs text-muted-foreground">
                Reminder windows, stale thresholds, quiet hours — audited on each policy save.
              </p>
            </div>
            <div className="space-y-2">
              <Label>Reminder windows (days, comma-separated)</Label>
              <Input
                value={reminderWindows}
                onChange={(e) => setReminderWindows(e.target.value)}
                disabled={!isOwner || !status?.enabled}
                placeholder="30,14,7,3,0"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-2">
                <Label>Stale task days</Label>
                <Input
                  type="number"
                  min={1}
                  value={staleTaskDays}
                  onChange={(e) => setStaleTaskDays(Number(e.target.value) || 7)}
                  disabled={!isOwner || !status?.enabled}
                />
              </div>
              <div className="space-y-2">
                <Label>Quiet hours start</Label>
                <Input
                  type="number"
                  min={0}
                  max={23}
                  value={quietHoursStart}
                  onChange={(e) => setQuietHoursStart(Number(e.target.value))}
                  disabled={!isOwner || !status?.enabled}
                />
              </div>
              <div className="space-y-2">
                <Label>Quiet hours end</Label>
                <Input
                  type="number"
                  min={0}
                  max={23}
                  value={quietHoursEnd}
                  onChange={(e) => setQuietHoursEnd(Number(e.target.value))}
                  disabled={!isOwner || !status?.enabled}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={notifyCriticalInApp}
                  onCheckedChange={setNotifyCriticalInApp}
                  disabled={!isOwner || !status?.enabled}
                />
                Critical alert notifications
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={notifyBriefingInApp}
                  onCheckedChange={setNotifyBriefingInApp}
                  disabled={!isOwner || !status?.enabled}
                />
                Briefing ready notifications
              </label>
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground rounded border p-2">
            Autonomy default is <strong>Employee</strong> (locked product model). Feature-list “Assistant
            default” is superseded — Observer → Assistant → Employee → Autopilot remain selectable;
            money/legal/safety still require Decision Centre. Employee-directed: no silent auto-send.
          </p>
          <div className="flex items-center justify-between rounded border p-3">
            <div>
              <p className="text-sm font-medium">Global pause / kill switch</p>
              <p className="text-xs text-muted-foreground">Stops all Act adapters; Ask still available</p>
            </div>
            <Switch
              checked={paused}
              disabled={!isOwner || !status?.enabled || pauseMut.isPending}
              onCheckedChange={(v) => pauseMut.mutate(v)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => saveMut.mutate()} disabled={!isOwner || !status?.enabled || saveMut.isPending}>
              {saveMut.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
              Save policy version
            </Button>
            <Button variant="outline" onClick={() => simulateMut.mutate()} disabled={!status?.enabled}>
              Simulate diff
            </Button>
            <Button variant="outline" asChild disabled={!status?.enabled}>
              <a href="/api/ivy/audit.csv">
                <Download className="h-4 w-4 mr-1" />
                Export audit CSV
              </a>
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Permitted actions</CardTitle>
          <CardDescription>
            Allowlist enforced on preview and execute. High-risk actions still require Decision Centre even when listed.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 max-h-[420px] overflow-auto">
          {!status?.enabled ? (
            <p className="text-sm text-muted-foreground">Enable IVY to manage the allowlist.</p>
          ) : actions.length === 0 ? (
            <p className="text-sm text-muted-foreground">Loading actions…</p>
          ) : (
            actions.map((a) => (
              <div
                key={a.type}
                className="flex items-start justify-between gap-3 rounded border px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {a.label}{" "}
                    <span className="text-xs font-normal text-muted-foreground">({a.type})</span>
                  </p>
                  <p className="text-xs text-muted-foreground">{a.description}</p>
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground mt-0.5">
                    risk: {a.risk}
                  </p>
                </div>
                <Switch
                  checked={permittedSet.has(a.type)}
                  disabled={!isOwner}
                  onCheckedChange={(v) => toggleAction(a.type, v)}
                />
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
