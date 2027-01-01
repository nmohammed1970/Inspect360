import { useEffect, useMemo, useState, type ReactNode } from "react";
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
import {
  Settings,
  Loader2,
  Download,
  Shield,
  Radio,
  Bell,
  ListChecks,
  Mail,
  FlaskConical,
  Info,
} from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { IvyCharacter } from "@/components/ivy/IvyCharacter";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ivyShellCard, ivyShellHeader, ivySoftPanel } from "@/components/ivy/ivyChrome";
import { pagePad } from "@/lib/responsive";
import { cn } from "@/lib/utils";

function TipLabel({ label, tip }: { label: string; tip: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="inline-flex max-w-full items-center gap-1 text-left text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <span className="truncate">{label}</span>
          <Info className="h-3 w-3 shrink-0 opacity-70" aria-hidden />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs text-xs leading-relaxed">
        {tip}
      </TooltipContent>
    </Tooltip>
  );
}

function SettingRow({
  title,
  description,
  tip,
  control,
}: {
  title: string;
  description?: string;
  tip?: string;
  control: ReactNode;
}) {
  const hoverTip = tip || description;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="flex cursor-help items-start justify-between gap-4 rounded-2xl border border-border/60 bg-background/80 px-3.5 py-3">
          <div className="min-w-0 space-y-0.5">
            <p className="inline-flex items-center gap-1 text-sm font-semibold text-foreground">
              {title}
              {hoverTip ? <Info className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden /> : null}
            </p>
            {description ? (
              <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
            ) : null}
          </div>
          <div className="shrink-0 pt-0.5" onClick={(e) => e.stopPropagation()}>
            {control}
          </div>
        </div>
      </TooltipTrigger>
      {hoverTip ? (
        <TooltipContent side="top" className="max-w-xs text-xs leading-relaxed">
          {hoverTip}
        </TooltipContent>
      ) : null}
    </Tooltip>
  );
}

function Field({
  label,
  children,
  tip,
  hint,
  className,
}: {
  label: string;
  children: ReactNode;
  tip: string;
  hint?: string;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <TipLabel label={label} tip={tip} />
      {children}
      {hint ? <p className="text-[11px] leading-relaxed text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

type ActionMeta = {
  type: string;
  label: string;
  description: string;
  risk: string;
};

type IvySettingsProps = {
  /** When true, render inside Settings tab (no full-page chrome). */
  embedded?: boolean;
};

export default function IvySettings({ embedded = false }: IvySettingsProps) {
  const { toast } = useToast();
  const { user } = useAuth();
  const isOwner = user?.role === "owner";

  const { data: status } = useQuery<{ enabled: boolean; policy?: any }>({
    queryKey: ["/api/ivy/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/status")).json(),
  });

  const { data: actionsData } = useQuery<{ actions: ActionMeta[] }>({
    queryKey: ["/api/ivy/actions"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/actions")).json(),
    enabled: !!status?.enabled,
  });

  const [autonomy, setAutonomy] = useState("autopilot");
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
  const [designatedCoverUserId, setDesignatedCoverUserId] = useState("");
  const [permitted, setPermitted] = useState<string[]>([]);
  const [reminderWindows, setReminderWindows] = useState("30,14,7,3,0");
  const [staleTaskDays, setStaleTaskDays] = useState(7);
  const [quietHoursStart, setQuietHoursStart] = useState(22);
  const [quietHoursEnd, setQuietHoursEnd] = useState(7);
  const [notifyCriticalInApp, setNotifyCriticalInApp] = useState(true);
  const [notifyBriefingInApp, setNotifyBriefingInApp] = useState(true);
  const [emailDigestsEnabled, setEmailDigestsEnabled] = useState(false);
  const [tenantFollowUp, setTenantFollowUp] = useState(false);
  const [followUpHours, setFollowUpHours] = useState(24);
  const [morningEnabled, setMorningEnabled] = useState(false);
  const [urgentEnabled, setUrgentEnabled] = useState(false);
  const [morningHourEmail, setMorningHourEmail] = useState(8);
  const [morningMinuteEmail, setMorningMinuteEmail] = useState(0);

  const { data: channelStatus } = useQuery<any>({
    queryKey: ["/api/ivy/channels/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/channels/status")).json(),
    enabled: !!status?.enabled,
  });
  const { data: teamMembers = [] } = useQuery<any[]>({
    queryKey: ["/api/team"],
    enabled: !!status?.enabled,
  });

  useEffect(() => {
    const p = status?.policy;
    if (!p) return;
    {
      // Autopilot is the default. Older policies may hold a level that no longer exists;
      // those work as Employee.
      const level = String(p.autonomyLevel || "autopilot");
      setAutonomy(level === "autopilot" ? "autopilot" : "employee");
    }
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
    setDesignatedCoverUserId(String(p.designatedCoverUserId || ""));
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
    setEmailDigestsEnabled(rules.emailDigestsEnabled === true);
    setTenantFollowUp(rules.stage1_tenant_coordination === true);
    setFollowUpHours(Number(rules.stage1_routine_follow_up_hours) || 24);
  }, [status?.policy]);

  const { data: emailSettings } = useQuery<any>({
    queryKey: ["/api/ivy/emails"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/emails")).json(),
    enabled: !!status?.enabled,
  });

  useEffect(() => {
    if (!emailSettings) return;
    setMorningEnabled(!!emailSettings.morningEnabled);
    setUrgentEnabled(!!emailSettings.urgentEnabled);
    setMorningHourEmail(Number(emailSettings.morningHour) || 8);
    setMorningMinuteEmail(Number(emailSettings.morningMinute) === 30 ? 30 : 0);
  }, [emailSettings]);

  const actions = actionsData?.actions || [];
  const permittedSet = useMemo(() => new Set(permitted), [permitted]);

  const enableMut = useMutation({
    mutationFn: async (enabled: boolean) =>
      (await apiRequest("POST", "/api/ivy/org/enable", { enabled })).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/status"] });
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
          designatedCoverUserId: designatedCoverUserId || null,
          expectedVersion: status?.policy?.version,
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
            emailDigestsEnabled,
            stage1_tenant_coordination: tenantFollowUp,
            stage1_routine_follow_up_hours: Math.max(1, Math.floor(followUpHours) || 24),
          },
        })
      ).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/emails"] });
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
          pauseAutomation: paused,
          designatedCoverUserId: designatedCoverUserId || null,
        })
      ).json(),
    onSuccess: (data) => {
      const changed = (data.diff || []).filter((d: any) => d.changed).map((d: any) => d.field);
      const holiday = data.holidaySimulation;
      toast({
        title: holiday?.ready ? "Holiday cover ready" : "Simulation needs attention",
        description: holiday?.ready
          ? changed.length
            ? `Ready. Would change: ${changed.join(", ")}`
            : "Ready. No policy fields would change."
          : `Blockers: ${(holiday?.blockers || ["unknown"]).join(", ")}`,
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

  const disabled = !isOwner || !status?.enabled;
  const statusChips = [
    {
      label: status?.enabled ? "Enabled" : "Disabled",
      tone: status?.enabled
        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
        : "border-border bg-muted text-muted-foreground",
    },
    {
      label: autonomy.replace(/_/g, " "),
      tone: "border-primary/25 bg-primary/10 text-primary capitalize",
    },
    {
      label: paused ? "Paused" : "Running",
      tone: paused
        ? "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200"
        : "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200",
    },
  ];

  const actionButtons = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            onClick={() => simulateMut.mutate()}
            disabled={!status?.enabled || simulateMut.isPending}
          >
            {simulateMut.isPending ? (
              <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
            ) : (
              <FlaskConical className="mr-1 h-3.5 w-3.5" />
            )}
            Simulate
          </Button>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs text-xs">
          Dry-run your current form against the saved policy. Does not save. Shows what would change
          and whether holiday cover is ready.
        </TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            asChild
            disabled={!status?.enabled}
          >
            <a href="/api/ivy/audit.csv">
              <Download className="mr-1 h-3.5 w-3.5" />
              Audit CSV
            </a>
          </Button>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs text-xs">
          Download an audit CSV of IVY policy and action history for this organisation.
        </TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            size="sm"
            onClick={() => saveMut.mutate()}
            disabled={!isOwner || !status?.enabled || saveMut.isPending}
          >
            {saveMut.isPending ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
            Save policy
          </Button>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs text-xs">
          Write a new audited policy version with the settings currently on this page.
        </TooltipContent>
      </Tooltip>
    </div>
  );

  return (
    <TooltipProvider delayDuration={250}>
      <div
        className={cn(embedded ? "space-y-5" : cn("container mx-auto space-y-5", pagePad))}
        data-testid="ivy-settings"
      >
      <div className={cn(ivyShellCard)}>
        <div className={cn(ivyShellHeader, "flex flex-wrap items-start justify-between gap-4 px-4 py-4")}>
          <div className="flex min-w-0 items-start gap-3 lg:min-w-[380px] lg:flex-1">
            <IvyCharacter state={paused ? "paused" : status?.enabled ? "idle" : "paused"} size="lg" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-primary">
                Digital Employee
              </p>
              {embedded ? (
                <div>
                  <h2 className="text-2xl font-semibold tracking-tight text-foreground">IVY Settings</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    What IVY may do, who it can contact and when it sends summaries
                  </p>
                </div>
              ) : (
                <PageHeader
                  icon={Settings}
                  title="Manage IVY"
                  description="What IVY may do, who it can contact and when it sends summaries"
                />
              )}
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {statusChips.map((chip) => (
                  <Badge
                    key={chip.label}
                    variant="outline"
                    className={cn("rounded-full capitalize text-[10px] font-semibold", chip.tone)}
                  >
                    {chip.label}
                  </Badge>
                ))}
                {status?.policy?.version != null ? (
                  <Badge
                    variant="outline"
                    className="rounded-full border-border/70 bg-background/80 text-[10px] font-semibold text-muted-foreground"
                  >
                    Policy v{status.policy.version}
                  </Badge>
                ) : null}
              </div>
            </div>
          </div>
          <div className="flex flex-col items-stretch gap-2 sm:items-end">
            {!embedded ? (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  variant="outline"
                  className="border-teal-400 bg-teal-50 text-teal-700 hover:bg-teal-100"
                  asChild
                >
                  <Link href="/ivy?view=watch">Portfolio Watch</Link>
                </Button>
                <Button variant="outline" asChild>
                  <Link href="/ivy/decisions">Decision Centre</Link>
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button variant="outline" size="sm" asChild>
                  <Link href="/ivy/decisions">Decisions</Link>
                </Button>
              </div>
            )}
            {actionButtons}
            <p className="text-right text-[11px] text-muted-foreground">
              Save writes a new audited policy version
            </p>
          </div>
        </div>
      </div>

      <Tabs defaultValue="controls" className="space-y-4">
        <TabsList className="grid h-auto w-full grid-cols-2 gap-1 rounded-2xl bg-muted/60 p-1 sm:grid-cols-3 lg:grid-cols-5">
          <TabsTrigger value="controls" className="rounded-xl gap-1.5 text-xs sm:text-sm">
            <Shield className="h-3.5 w-3.5" />
            Controls
          </TabsTrigger>
          <TabsTrigger value="policy" className="rounded-xl gap-1.5 text-xs sm:text-sm">
            <Settings className="h-3.5 w-3.5" />
            Policy
          </TabsTrigger>
          <TabsTrigger value="monitor" className="rounded-xl gap-1.5 text-xs sm:text-sm">
            <Bell className="h-3.5 w-3.5" />
            Monitor
          </TabsTrigger>
          <TabsTrigger value="channels" className="rounded-xl gap-1.5 text-xs sm:text-sm">
            <Radio className="h-3.5 w-3.5" />
            Channels
          </TabsTrigger>
          <TabsTrigger value="actions" className="rounded-xl gap-1.5 text-xs sm:text-sm">
            <ListChecks className="h-3.5 w-3.5" />
            Actions
          </TabsTrigger>
        </TabsList>

        <TabsContent value="controls" className="mt-0 space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className={ivyShellCard}>
              <CardHeader className={cn(ivyShellHeader, "px-4 py-3")}>
                <CardTitle className="text-base">Organisation</CardTitle>
                <CardDescription className="text-xs">
                  Master switch and safety modes for this organisation.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 p-4">
                <SettingRow
                  title="IVY enabled"
                  description="Owners can disable IVY for the whole organisation."
                  tip="Master switch. Off turns IVY off for this organisation (workspace, watch, act)."
                  control={
                    <Switch
                      checked={!!status?.enabled}
                      disabled={!isOwner || enableMut.isPending}
                      onCheckedChange={(v) => enableMut.mutate(v)}
                      aria-label="IVY enabled"
                    />
                  }
                />
                <SettingRow
                  title="Global pause"
                  description="IVY stops doing things for you. You can still ask questions."
                  tip="Kill switch for automation. IVY can still Answer (Ask) but will not Act until resumed."
                  control={
                    <Switch
                      checked={paused}
                      disabled={disabled || pauseMut.isPending}
                      onCheckedChange={(v) => pauseMut.mutate(v)}
                      aria-label="Global automation pause"
                    />
                  }
                />
              </CardContent>
            </Card>

            <Card className={ivyShellCard}>
              <CardHeader className={cn(ivyShellHeader, "px-4 py-3")}>
                <CardTitle className="text-base">Cover & digests</CardTitle>
                <CardDescription className="text-xs">
                  Holiday cover plus your personal email preferences.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 p-4">
                <Field
                  label="Designated holiday cover"
                  tip="Pick a teammate who owns ops while you are away. Emergency escalation still works if automation is paused."
                  hint="Cover receives operational ownership; emergency escalation stays active."
                >
                  <Select
                    value={designatedCoverUserId || "none"}
                    onValueChange={(value) =>
                      setDesignatedCoverUserId(value === "none" ? "" : value)
                    }
                    disabled={disabled}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="No cover selected" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No cover selected</SelectItem>
                      {teamMembers
                        .filter((member) => member.isActive !== false)
                        .map((member) => {
                          const memberId = String(member.userId || member.id);
                          const label =
                            [member.firstName, member.lastName].filter(Boolean).join(" ") ||
                            member.email ||
                            "Team member";
                          return (
                            <SelectItem key={memberId} value={memberId}>
                              {label}
                            </SelectItem>
                          );
                        })}
                    </SelectContent>
                  </Select>
                </Field>

                <div className={cn(ivySoftPanel, "space-y-2.5 p-3")}>
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Mail className="h-4 w-4 text-primary" />
                    My IVY emails
                  </div>
                  {!status?.enabled ? (
                    <p className="text-xs text-muted-foreground">Enable IVY to manage digests.</p>
                  ) : (
                    <>
                      {isOwner ? (
                        <SettingRow
                          title="Org email digests"
                          description="Off until you turn it on. Press Save to apply."
                          tip="Organisation-wide flag allowing email digests. Must Save policy after changing."
                          control={
                            <Switch
                              checked={emailDigestsEnabled}
                              onCheckedChange={setEmailDigestsEnabled}
                              aria-label="Enable organisation email digests"
                            />
                          }
                        />
                      ) : null}
                      <SettingRow
                        title="Morning digest"
                        description="Once per day at the chosen time."
                        tip="Personal daily summary email at the morning hour/minute below. Save email prefs to apply."
                        control={
                          <Switch
                            checked={morningEnabled}
                            onCheckedChange={setMorningEnabled}
                            aria-label="Enable morning digest"
                          />
                        }
                      />
                      <SettingRow
                        title="Urgent digest"
                        description="High-severity items, max once per hour."
                        tip="Email digest for high-severity items, capped at once per hour. Save email prefs to apply."
                        control={
                          <Switch
                            checked={urgentEnabled}
                            onCheckedChange={setUrgentEnabled}
                            aria-label="Enable urgent digest"
                          />
                        }
                      />
                      <div className="grid grid-cols-2 gap-3">
                        <Field
                          label="Morning hour"
                          tip="Hour of day (5–12) when your morning digest email is sent."
                        >
                          <Input
                            type="number"
                            min={5}
                            max={12}
                            value={morningHourEmail}
                            onChange={(e) => setMorningHourEmail(Number(e.target.value))}
                          />
                        </Field>
                        <Field
                          label="Minute"
                          tip="Minutes past the hour for the morning digest (:00 or :30)."
                        >
                          <Select
                            value={String(morningMinuteEmail)}
                            onValueChange={(v) => setMorningMinuteEmail(Number(v))}
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="0">:00</SelectItem>
                              <SelectItem value="30">:30</SelectItem>
                            </SelectContent>
                          </Select>
                        </Field>
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!status?.enabled}
                          onClick={async () => {
                            try {
                              await apiRequest("PUT", "/api/ivy/emails", {
                                morningEnabled,
                                urgentEnabled,
                                morningHour: morningHourEmail,
                                morningMinute: morningMinuteEmail,
                                markOffered: true,
                                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                              });
                              queryClient.invalidateQueries({ queryKey: ["/api/ivy/emails"] });
                              toast({ title: "Email preferences saved" });
                            } catch (e: any) {
                              toast({
                                variant: "destructive",
                                title: "Save failed",
                                description: e.message,
                              });
                            }
                          }}
                        >
                          Save email prefs
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={!status?.enabled}
                          onClick={async () => {
                            try {
                              await apiRequest("POST", "/api/ivy/emails/test", {});
                              toast({ title: "Test email sent" });
                            } catch (e: any) {
                              toast({
                                variant: "destructive",
                                title: "Test failed",
                                description: e.message,
                              });
                            }
                          }}
                        >
                          Send test
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="policy" className="mt-0">
          <Card className={ivyShellCard}>
            <CardHeader className={cn(ivyShellHeader, "px-4 py-3")}>
              <CardTitle className="text-base">Autonomy & limits</CardTitle>
              <CardDescription className="text-xs">
                Autopilot (the default) assigns new repairs for you; Employee leaves that to staff.
                Everything else works the same in both. Money, legal, and safety always go to
                Decision Centre.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 p-4 md:grid-cols-2">
              <Field
                label="Autonomy"
                tip="How independent IVY is. Autopilot = every new repair is opened as a job and offered to the matching team without waiting for staff. Employee = staff assign repairs themselves. In both, you confirm actions you ask IVY for, and money, legal and safety actions always need approval."
              >
                <Select value={autonomy} onValueChange={setAutonomy} disabled={disabled}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="autopilot">Autopilot: repairs are assigned for you (default)</SelectItem>
                    <SelectItem value="employee">Employee: staff assign repairs</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field
                label="Escalation timer (hours)"
                tip="How long a waiting decision can sit before IVY escalates it."
              >
                <Input
                  type="number"
                  min={1}
                  value={escalationHours}
                  onChange={(e) => setEscalationHours(Number(e.target.value) || 48)}
                  disabled={disabled}
                />
              </Field>
              <Field
                label="Briefing hour"
                tip="Hour (0–23) when the morning briefing is generated for your org timezone."
              >
                <Input
                  type="number"
                  min={0}
                  max={23}
                  value={briefingHour}
                  onChange={(e) => setBriefingHour(Number(e.target.value))}
                  disabled={disabled}
                />
              </Field>
              <Field
                label="Briefing minute"
                tip="Minutes past the briefing hour when the briefing runs."
              >
                <Input
                  type="number"
                  min={0}
                  max={59}
                  value={briefingMinute}
                  onChange={(e) => setBriefingMinute(Number(e.target.value))}
                  disabled={disabled}
                />
              </Field>
              <Field
                label="Max spend (minor units)"
                tip="Spend ceiling in minor units (e.g. pence). Amounts above this need Decision Centre."
              >
                <Input
                  type="number"
                  min={0}
                  value={maxSpend}
                  onChange={(e) => setMaxSpend(Number(e.target.value))}
                  disabled={disabled}
                />
              </Field>
              <Field
                label="Hourly admin cost (minor units)"
                tip="Optional admin hourly cost for ROI-style reporting. Leave blank to keep ROI as N/A."
                hint="Optional — ROI stays N/A until set."
              >
                <Input
                  type="number"
                  min={0}
                  value={hourlyCost}
                  onChange={(e) => setHourlyCost(e.target.value)}
                  disabled={disabled}
                  placeholder="Leave blank for N/A"
                />
              </Field>
              <Field
                label="Working hours start"
                tip="Start of the working-day window IVY treats as in-hours (0–23)."
              >
                <Input
                  type="number"
                  min={0}
                  max={23}
                  value={workingHoursStart}
                  onChange={(e) => setWorkingHoursStart(Number(e.target.value))}
                  disabled={disabled}
                />
              </Field>
              <Field
                label="Working hours end"
                tip="End of the working-day window IVY treats as in-hours (0–23)."
              >
                <Input
                  type="number"
                  min={0}
                  max={23}
                  value={workingHoursEnd}
                  onChange={(e) => setWorkingHoursEnd(Number(e.target.value))}
                  disabled={disabled}
                />
              </Field>
              <Field
                label="Retention days"
                tip="How long IVY / audit logs are kept. Purge is still a stub and does not hard-delete yet."
                hint="Audit / IVY logs. Purge remains a no-delete stub for now."
                className="md:col-span-2"
              >
                <Input
                  type="number"
                  min={30}
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(Number(e.target.value) || 365)}
                  disabled={disabled}
                />
              </Field>
              <Field
                label="Approval chain note"
                tip="Free-text note describing your org approval path (guidance for humans; not hard enforcement by itself)."
                className="md:col-span-2"
              >
                <Input
                  value={approvalChainNote}
                  onChange={(e) => setApprovalChainNote(e.target.value)}
                  disabled={disabled}
                  placeholder="e.g. Owner → Compliance for spend above limit"
                />
              </Field>
              <div className="space-y-3 md:col-span-2">
                <SettingRow
                  title="Tenant updates on repairs"
                  description="When a tenant reports a repair, IVY tells them it has arrived (portal and email) and reminds your team if it is still open later. Press Save to apply."
                  tip="Off by default. Applies to repairs reported from the tenant portal."
                  control={
                    <Switch
                      checked={tenantFollowUp}
                      onCheckedChange={setTenantFollowUp}
                      disabled={disabled}
                      aria-label="Send tenants an acknowledgement and remind the team about open repairs"
                      data-testid="switch-ivy-tenant-follow-up"
                    />
                  }
                />
                {tenantFollowUp ? (
                  <Field
                    label="Remind the team after (hours)"
                    tip="If the repair is still open after this many hours, the people who look after repairs get a notification."
                  >
                    <Input
                      type="number"
                      min={1}
                      value={followUpHours}
                      onChange={(e) => setFollowUpHours(Number(e.target.value) || 24)}
                      disabled={disabled}
                      className="max-w-[10rem]"
                      data-testid="input-ivy-follow-up-hours"
                    />
                  </Field>
                ) : null}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="monitor" className="mt-0">
          <Card className={ivyShellCard}>
            <CardHeader className={cn(ivyShellHeader, "px-4 py-3")}>
              <CardTitle className="text-base">Monitor & notifications</CardTitle>
              <CardDescription className="text-xs">
                Reminder windows, stale thresholds, and quiet hours — audited on each policy save.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 p-4">
              <Field
                label="Reminder windows (days, comma-separated)"
                tip="Days-before-due when IVY should remind (e.g. 30,14,7,3,0). Saved with the policy."
              >
                <Input
                  value={reminderWindows}
                  onChange={(e) => setReminderWindows(e.target.value)}
                  disabled={disabled}
                  placeholder="30,14,7,3,0"
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field
                  label="Stale task days"
                  tip="Open tasks older than this many days are treated as stale."
                >
                  <Input
                    type="number"
                    min={1}
                    value={staleTaskDays}
                    onChange={(e) => setStaleTaskDays(Number(e.target.value) || 7)}
                    disabled={disabled}
                  />
                </Field>
                <Field
                  label="Quiet hours start"
                  tip="Hour when quiet hours begin (0–23). Non-urgent notifications are suppressed."
                >
                  <Input
                    type="number"
                    min={0}
                    max={23}
                    value={quietHoursStart}
                    onChange={(e) => setQuietHoursStart(Number(e.target.value))}
                    disabled={disabled}
                  />
                </Field>
                <Field
                  label="Quiet hours end"
                  tip="Hour when quiet hours end (0–23). May wrap past midnight."
                >
                  <Input
                    type="number"
                    min={0}
                    max={23}
                    value={quietHoursEnd}
                    onChange={(e) => setQuietHoursEnd(Number(e.target.value))}
                    disabled={disabled}
                  />
                </Field>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <SettingRow
                  title="Critical alert notifications"
                  description="In-app alerts for safety / urgent findings."
                  tip="Show in-app notifications when IVY raises safety or urgent monitor findings."
                  control={
                    <Switch
                      checked={notifyCriticalInApp}
                      onCheckedChange={setNotifyCriticalInApp}
                      disabled={disabled}
                      aria-label="Critical alert notifications"
                    />
                  }
                />
                <SettingRow
                  title="Briefing ready notifications"
                  description="Ping when the morning briefing is ready."
                  tip="Notify in-app when the scheduled morning briefing has been generated."
                  control={
                    <Switch
                      checked={notifyBriefingInApp}
                      onCheckedChange={setNotifyBriefingInApp}
                      disabled={disabled}
                      aria-label="Briefing ready notifications"
                    />
                  }
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="channels" className="mt-0 space-y-4">
          <Card className={ivyShellCard}>
            <CardHeader className={cn(ivyShellHeader, "px-4 py-3")}>
              <CardTitle className="text-base">Outbound status</CardTitle>
              <CardDescription className="text-xs">
                Tenant messages use Inspect360 communications. Optional SMS / WhatsApp when configured.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 p-4 sm:grid-cols-2">
              <div className={cn(ivySoftPanel, "space-y-1 p-3")}>
                <p className="text-xs font-semibold text-muted-foreground">
                  Tenant messaging
                </p>
                <p className="text-sm font-medium text-foreground">
                  {channelStatus?.tenantMessaging?.connected !== false
                    ? "Connected"
                    : "Unavailable"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {channelStatus?.tenantMessaging?.note ||
                    "Inbox / portal — Decision Centre approval required before send"}
                </p>
              </div>
              <div className={cn(ivySoftPanel, "space-y-1 p-3")}>
                <p className="text-xs font-semibold text-muted-foreground">
                  SMS
                </p>
                <p className="text-sm font-medium text-foreground">
                  {channelStatus?.sms?.connected ? "Connected (TextMagic)" : "Not configured"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {channelStatus?.sms?.note || "Optional outbound SMS"}
                </p>
              </div>
              <p className="text-xs text-muted-foreground sm:col-span-2">
                {channelStatus?.note ||
                  "Employee-directed: silent auto-send stays off. Inbound triage is suggestion-only."}
              </p>
            </CardContent>
          </Card>

          <Card className={ivyShellCard}>
            <CardHeader className={cn(ivyShellHeader, "px-4 py-3")}>
              <CardTitle className="text-base">Channel policy</CardTitle>
              <CardDescription className="text-xs">
                Which channels IVY may propose. Live provider status is read-only.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 p-4">
              <Field
                label="Channels enabled (comma-separated)"
                tip="Comma-separated channels IVY may propose (e.g. email,portal,whatsapp). Does not force silent auto-send."
                hint={
                  channelStatus
                    ? `Live: app ${channelStatus.providers?.app?.outbound}; email ${channelStatus.providers?.email?.outbound}; WhatsApp ${channelStatus.providers?.whatsapp?.outbound}; SMS ${channelStatus.providers?.sms?.outbound}. Auto-send: ${String(channelStatus.autoSend)}.`
                    : undefined
                }
              >
                <Input
                  value={channelsEnabled}
                  onChange={(e) => setChannelsEnabled(e.target.value)}
                  disabled={disabled}
                  placeholder="email,portal,whatsapp"
                />
              </Field>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="actions" className="mt-0">
          <Card className={ivyShellCard}>
            <CardHeader className={cn(ivyShellHeader, "px-4 py-3")}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">Permitted actions</CardTitle>
                  <CardDescription className="text-xs">
                    Allowlist for preview / execute. High-risk still needs Decision Centre.
                  </CardDescription>
                </div>
                {status?.enabled && actions.length > 0 ? (
                  <Badge variant="secondary" className="rounded-full text-[10px]">
                    {permitted.length}/{actions.length} on
                  </Badge>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="max-h-[min(560px,65vh)] space-y-2 overflow-auto p-4">
              {!status?.enabled ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Enable IVY to manage the allowlist.
                </p>
              ) : actions.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">Loading actions…</p>
              ) : (
                actions.map((a) => (
                  <Tooltip key={a.type}>
                    <TooltipTrigger asChild>
                      <div className="flex cursor-help items-start justify-between gap-3 rounded-2xl border border-border/60 bg-background px-3.5 py-2.5 shadow-sm">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="inline-flex items-center gap-1 text-sm font-semibold">
                              {a.label}
                              <Info className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />
                            </p>
                            <Badge
                              variant="outline"
                              className={cn(
                                "rounded-full text-[10px] capitalize",
                                a.risk === "high" || a.risk === "safety"
                                  ? "border-rose-500/30 bg-rose-500/10 text-rose-700"
                                  : a.risk === "medium"
                                    ? "border-amber-500/30 bg-amber-500/10 text-amber-800"
                                    : "border-emerald-500/30 bg-emerald-500/10 text-emerald-800",
                              )}
                            >
                              {a.risk}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground line-clamp-2">{a.description}</p>
                          <p className="font-mono text-[10px] text-muted-foreground">{a.type}</p>
                        </div>
                        <div onClick={(e) => e.stopPropagation()}>
                          <Switch
                            checked={permittedSet.has(a.type)}
                            disabled={!isOwner}
                            onCheckedChange={(v) => toggleAction(a.type, v)}
                            aria-label={`${a.label} (${a.type})`}
                          />
                        </div>
                      </div>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-sm text-xs leading-relaxed">
                      <p className="font-semibold">{a.label}</p>
                      <p className="mt-1">{a.description}</p>
                      <p className="mt-1 text-muted-foreground">
                        Risk: {a.risk}. Allowlisted actions may run under Employee/Autopilot when low-risk;
                        high-risk still needs Decision Centre.
                      </p>
                    </TooltipContent>
                  </Tooltip>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      </div>
    </TooltipProvider>
  );
}
