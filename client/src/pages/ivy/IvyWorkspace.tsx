import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sparkles, Send, Loader2, ListTodo, Eye, Activity, Zap } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { ChatMarkdown } from "@/components/ChatMarkdown";
import { IvyCharacter, type IvyCharacterState } from "@/components/ivy/IvyCharacter";
import { LiveFlow } from "@/components/ivy/LiveFlow";
import { IvyCueStrip } from "@/components/ivy/IvyCueStrip";
import { IvyEntityCards } from "@/components/ivy/IvyEntityCards";
import { IvySuggestionChips } from "@/components/ivy/IvySuggestionChips";
import { defaultAskChips } from "@/components/ivy/IvyPageContext";
import { ivyShellCard, ivyShellHeader, ivySoftPanel } from "@/components/ivy/ivyChrome";
import { pagePad } from "@/lib/responsive";
import { cn } from "@/lib/utils";

type Msg = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: Array<{ label: string; href?: string }>;
  snapshotAt?: string;
  gaps?: string[];
};

const IVY_ROLES = new Set(["owner", "clerk", "compliance", "maintenance_admin"]);

export default function IvyWorkspace() {
  const { toast } = useToast();
  const [mode, setMode] = useState("ask");
  const [askInput, setAskInput] = useState("");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [instruct, setInstruct] = useState("");
  const [preview, setPreview] = useState<any>(null);

  const { data: status } = useQuery<{ enabled: boolean; policy?: any }>({
    queryKey: ["/api/ivy/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/status")).json(),
  });

  const { data: jobs = [] } = useQuery<any[]>({
    queryKey: ["/api/ivy/jobs"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/jobs")).json(),
    enabled: !!status?.enabled,
    refetchInterval: 15000,
  });

  const { data: monitor } = useQuery<any>({
    queryKey: ["/api/ivy/monitor/alerts"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/monitor/alerts")).json(),
    enabled: !!status?.enabled && mode === "monitor",
  });

  const { data: cases = [] } = useQuery<any[]>({
    queryKey: ["/api/ivy/cases"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/cases")).json(),
    enabled: !!status?.enabled && mode === "act",
  });

  const charState: IvyCharacterState = useMemo(() => {
    if (status?.policy?.pauseAutomation) return "paused";
    if (jobs.some((j) => j.status === "running")) return "working";
    if (jobs.some((j) => j.status === "waiting_approval")) return "needs_decision";
    return "idle";
  }, [jobs, status]);

  const askMut = useMutation({
    mutationFn: async (message: string) =>
      (
        await apiRequest("POST", "/api/ivy/query", {
          message,
          conversationId,
          history: messages.slice(-10).map((m) => ({ role: m.role, content: m.content })),
          pageLabel: "IVY Workspace",
          contextType: "workspace",
          pageKey: "workspace",
          location: "/ivy",
        })
      ).json(),
    onSuccess: (data, message) => {
      setConversationId(data.conversationId || conversationId);
      setMessages((prev) => [
        ...prev,
        { id: `${Date.now()}-u`, role: "user", content: message },
        {
          id: `${Date.now()}-a`,
          role: "assistant",
          content: data.response,
          sources: data.sources,
          snapshotAt: data.snapshotAt,
          gaps: data.gaps,
        },
      ]);
      setAskInput("");
    },
    onError: (e: any) => toast({ variant: "destructive", title: "Ask failed", description: e.message }),
  });

  const retryMut = useMutation({
    mutationFn: async (jobId: string) =>
      (await apiRequest("POST", `/api/ivy/jobs/${jobId}/retry`, {})).json(),
    onSuccess: () => {
      toast({ title: "Job requeued" });
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/jobs"] });
    },
    onError: (e: any) => toast({ variant: "destructive", title: "Retry failed", description: e.message }),
  });

  const previewMut = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", "/api/ivy/proposals/preview", { instruction: instruct })).json(),
    onSuccess: (data) => setPreview(data),
    onError: (e: any) => toast({ variant: "destructive", title: "Preview failed", description: e.message }),
  });

  const confirmMut = useMutation({
    mutationFn: async (proposalId: string) =>
      (await apiRequest("POST", `/api/ivy/proposals/${proposalId}/confirm`, {})).json(),
    onSuccess: (data) => {
      toast({
        title: data.requiresApproval ? "Sent to Decision Centre" : "IVY is doing it",
        description: data.requiresApproval
          ? "High-risk action awaits approval"
          : "Low-risk action queued for execution",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/jobs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/decisions"] });
      setPreview(null);
      setInstruct("");
    },
    onError: (e: any) => toast({ variant: "destructive", title: "Confirm failed", description: e.message }),
  });

  if (status && !status.enabled) {
    return (
      <div className={cn("container mx-auto space-y-4", pagePad)}>
        <PageHeader icon={Sparkles} title="IVY" description="AI operations workspace" />
        <Card>
          <CardContent className="py-10 text-center space-y-3">
            <IvyCharacter state="paused" size="xl" showStatusText />
            <p className="text-muted-foreground">IVY is not enabled for this organisation.</p>
            <p className="text-sm text-muted-foreground">An owner can enable it under Manage IVY.</p>
            <Button asChild>
              <Link href="/ivy/settings">Open Manage IVY</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className={cn("container mx-auto space-y-4", pagePad)} data-testid="ivy-workspace">
      <div className={cn(ivyShellCard)}>
        <div className={cn(ivyShellHeader, "flex flex-wrap items-start justify-between gap-3 px-4 py-3")}>
          <div className="flex items-start gap-3 min-w-0">
            <IvyCharacter state={charState} size="lg" />
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-primary">Digital Employee</p>
              <PageHeader icon={Sparkles} title="IVY Workspace" description="Ask · Instruct · Monitor · Act" />
              <p className="text-[11px] text-muted-foreground -mt-1">Looking at: Workspace</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" className="rounded-full" asChild>
              <Link href="/ivy/decisions">Decision Centre</Link>
            </Button>
            <Button variant="outline" className="rounded-full" asChild>
              <Link href="/ivy/settings">Manage IVY</Link>
            </Button>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-4">
          <Tabs value={mode} onValueChange={setMode}>
            <TabsList className="grid w-full grid-cols-4 rounded-full bg-muted/60 p-1 h-auto">
              <TabsTrigger value="ask" className="rounded-full"><Eye className="h-4 w-4 mr-1" />Ask</TabsTrigger>
              <TabsTrigger value="instruct" className="rounded-full"><Zap className="h-4 w-4 mr-1" />Instruct</TabsTrigger>
              <TabsTrigger value="monitor" className="rounded-full"><Activity className="h-4 w-4 mr-1" />Monitor</TabsTrigger>
              <TabsTrigger value="act" className="rounded-full"><ListTodo className="h-4 w-4 mr-1" />Act</TabsTrigger>
            </TabsList>

            <TabsContent value="ask" className="space-y-3">
              <Card className={ivyShellCard}>
                <CardHeader className={cn(ivyShellHeader, "py-3")}>
                  <CardTitle className="text-base">Ask</CardTitle>
                  <CardDescription>
                    Structured retrieval first, then summary with evidence cards — same shell as the FAB Digital Employee.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 pt-4">
                  <IvySuggestionChips
                    chips={defaultAskChips("workspace")}
                    onSelect={(chip) => {
                      if (askMut.isPending) return;
                      askMut.mutate(chip);
                    }}
                    disabled={askMut.isPending}
                  />
                  <ScrollArea className={cn("h-[360px] p-3", ivySoftPanel)}>
                    {messages.length === 0 ? (
                      <div className="flex flex-col items-center text-center py-10 space-y-2">
                        <IvyCharacter state="idle" size="lg" />
                        <p className="text-sm font-medium">Just ask in plain English</p>
                        <p className="text-sm text-muted-foreground max-w-sm">
                          Ask about overdue work, compliance, or portfolio status. Answers cite evidence.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {messages.map((m) => (
                          <div key={m.id} className={cn("text-sm", m.role === "user" ? "text-right" : "")}>
                            <div
                              className={cn(
                                "inline-block max-w-[90%] rounded-2xl px-3 py-2 text-left",
                                m.role === "user"
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-background border border-border/70",
                              )}
                            >
                              {m.role === "assistant" ? <ChatMarkdown content={m.content} /> : m.content}
                            </div>
                            {m.role === "assistant" && (m.snapshotAt || m.gaps?.length) ? (
                              <div className="mt-1 text-left text-[11px] text-muted-foreground space-y-0.5">
                                {m.snapshotAt ? (
                                  <p>Snapshot · {new Date(m.snapshotAt).toLocaleString("en-GB")}</p>
                                ) : null}
                                {m.gaps?.length ? (
                                  <p className="text-amber-700 dark:text-amber-400">
                                    Gaps: {m.gaps.slice(0, 3).join("; ")}
                                  </p>
                                ) : null}
                              </div>
                            ) : null}
                            {m.role === "assistant" && m.sources?.length ? (
                              <div className="text-left">
                                <IvyEntityCards sources={m.sources} />
                              </div>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    )}
                  </ScrollArea>
                  <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!askInput.trim() || askMut.isPending) return;
                      askMut.mutate(askInput.trim());
                    }}
                  >
                    <Input
                      value={askInput}
                      onChange={(e) => setAskInput(e.target.value)}
                      placeholder="Ask IVY anything in plain English…"
                      className="rounded-full"
                      data-testid="input-ivy-ask"
                    />
                    <Button
                      type="submit"
                      disabled={askMut.isPending || !askInput.trim()}
                      className="rounded-full"
                    >
                      {askMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="instruct" className="space-y-3">
              <Card className={ivyShellCard}>
                <CardHeader className={cn(ivyShellHeader, "py-3")}>
                  <CardTitle className="text-base">Instruct</CardTitle>
                  <CardDescription>
                    Tell IVY what to do — preview once, then confirm. Low-risk Employee actions run immediately;
                    money / legal / safety go to Decision Centre.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <IvyCueStrip contextType="workspace" />
                  <Textarea
                    value={instruct}
                    onChange={(e) => setInstruct(e.target.value)}
                    placeholder="e.g. Assign this urgent maintenance to me / refresh briefing / list overdue inspections"
                    rows={4}
                    data-testid="input-ivy-instruct"
                  />
                  <div className="flex gap-2">
                    <Button onClick={() => previewMut.mutate()} disabled={!instruct.trim() || previewMut.isPending}>
                      {previewMut.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
                      Preview
                    </Button>
                    {preview?.proposal?.id ? (
                      <>
                        <Button
                          variant="default"
                          onClick={() => confirmMut.mutate(preview.proposal.id)}
                          disabled={confirmMut.isPending}
                        >
                          {preview.proposal.requiresApproval ? "Send for approval" : "Do it"}
                        </Button>
                        <Button variant="outline" onClick={() => setPreview(null)}>
                          Cancel
                        </Button>
                      </>
                    ) : null}
                  </div>
                  {preview ? (
                    <div className="rounded border p-3 text-sm space-y-3 bg-muted/30">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Preview</p>
                        <p className="mt-1 font-medium">{preview.proposal?.actionType || preview.actionType}</p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Impact</p>
                        <ul className="mt-1 list-disc space-y-0.5 pl-5">
                          <li>
                            Affected records:{" "}
                            {preview.proposal?.affectedRecordsJson?.length ??
                              preview.affectedCount ??
                              "—"}
                          </li>
                          <li>Exclusions: {(preview.exclusions || []).join(", ") || "None"}</li>
                          <li>
                            Potential cost:{" "}
                            {preview.potentialCostMinor
                              ? `£${(preview.potentialCostMinor / 100).toFixed(2)}`
                              : "£0.00"}
                          </li>
                        </ul>
                      </div>
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Policy</p>
                        <ul className="mt-1 list-disc space-y-0.5 pl-5">
                          <li>
                            Autonomy:{" "}
                            {preview.policy?.autonomyLevel ||
                              status?.policy?.autonomyLevel ||
                              "employee"}
                            {preview.proposal?.requiresApproval ? " · requires approval" : ""}
                          </li>
                          <li>
                            Idempotency:{" "}
                            <code className="text-xs">
                              {preview.proposal?.idempotencyKey || preview.idempotencyKey}
                            </code>
                          </li>
                        </ul>
                      </div>
                      {preview.proposal?.rationale ? (
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Rationale</p>
                          <p className="mt-1 text-muted-foreground">{preview.proposal.rationale}</p>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="monitor" className="space-y-3">
              <Card className={ivyShellCard}>
                <CardHeader className={cn(ivyShellHeader, "py-3")}>
                  <CardTitle className="text-base">Monitor</CardTitle>
                  <CardDescription>Detectors for overdue WO/inspections, compliance, unassigned, blocked.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {(monitor?.alerts || []).length === 0 ? (
                    <p className="text-sm text-muted-foreground">No active alerts from the latest scan.</p>
                  ) : (
                    (monitor.alerts as any[]).map((a: any) => (
                      <div key={a.id || a.key || a.title} className="flex items-start justify-between gap-2 rounded border p-2 text-sm">
                        <div>
                          <p className="font-medium">{a.title}</p>
                          <p className="text-muted-foreground text-xs">{a.detail || a.message}</p>
                        </div>
                        <Badge variant={a.severity === "safety" || a.severity === "urgent" ? "destructive" : "secondary"}>
                          {a.severity || a.type || "alert"}
                        </Badge>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="act" className="space-y-3">
              <Card className={ivyShellCard}>
                <CardHeader className={cn(ivyShellHeader, "py-3")}>
                  <CardTitle className="text-base">Act</CardTitle>
                  <CardDescription>
                    LiveFlow cases and executions. Employee low-risk actions run after one confirm; gated actions wait on Decision Centre.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {(cases as any[]).slice(0, 8).map((c) => (
                    <CaseFlowRow key={c.id} caseId={c.id} title={c.title} />
                  ))}
                  {cases.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No operational cases yet. Instruct or triage will create them.</p>
                  ) : null}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">My Work</CardTitle>
            <CardDescription>Durable IVY jobs (survive refresh)</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {jobs.length === 0 ? (
              <p className="text-sm text-muted-foreground">No jobs yet.</p>
            ) : (
              jobs.slice(0, 40).map((j: any) => (
                <div key={j.id} className="rounded border p-2 text-xs space-y-1">
                  <div className="flex justify-between gap-2">
                    <span className="font-medium truncate">{j.jobType}</span>
                    <Badge variant="outline">{j.status}</Badge>
                  </div>
                  <p className="text-muted-foreground truncate">{j.title || j.id}</p>
                  <p className="text-muted-foreground">
                    Attempts {j.attemptCount ?? 0}
                    {j.createdByUserId ? ` · owner ${String(j.createdByUserId).slice(0, 8)}…` : ""}
                    {j.proposalId ? ` · proposal ${String(j.proposalId).slice(0, 8)}…` : ""}
                  </p>
                  {j.payloadJson?.dependsOn || j.payloadJson?.dependency ? (
                    <p className="text-muted-foreground truncate">
                      Depends · {String(j.payloadJson.dependsOn || j.payloadJson.dependency)}
                    </p>
                  ) : null}
                  {j.errorMessage ? (
                    <p className="text-destructive truncate" title={j.errorMessage}>
                      {j.errorMessage}
                    </p>
                  ) : null}
                  {j.resultJson?.message ? (
                    <p className="text-muted-foreground truncate">Last · {j.resultJson.message}</p>
                  ) : null}
                  {j.nextRunAt ? (
                    <p className="text-muted-foreground">
                      Next · {new Date(j.nextRunAt).toLocaleString("en-GB")}
                    </p>
                  ) : null}
                  {j.completedAt ? (
                    <p className="text-muted-foreground">
                      Done · {new Date(j.completedAt).toLocaleString("en-GB")}
                    </p>
                  ) : null}
                  {["failed", "blocked", "dead_letter"].includes(j.status) ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      disabled={retryMut.isPending}
                      onClick={() => {
                        if (
                          j.status === "dead_letter" &&
                          !window.confirm("Retry dead-letter job? Confirm it is safe to re-run.")
                        ) {
                          return;
                        }
                        retryMut.mutate(j.id);
                      }}
                    >
                      Retry{j.status === "dead_letter" ? " (DLQ)" : ""}
                    </Button>
                  ) : null}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function CaseFlowRow({ caseId, title }: { caseId: string; title: string }) {
  const { data } = useQuery<any>({
    queryKey: ["/api/ivy/cases", caseId, "flow"],
    queryFn: async () => (await apiRequest("GET", `/api/ivy/cases/${caseId}/flow`)).json(),
  });
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{title}</p>
      <LiveFlow stages={(data?.stages || []).map((s: any) => ({
        key: s.stageKey || s.key,
        label: s.stageLabel || s.label,
        status: s.status === "current" ? "active" : s.status,
        route: s.linkedHref || s.route || s.href,
        owner: s.ownerLabel || s.owner,
        waitingOn: s.waitingOn,
        startedAt: s.startedAt,
        completedAt: s.completedAt,
        dueAt: s.dueAt,
      }))} />
    </div>
  );
}

export { IVY_ROLES };
