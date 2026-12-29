import { HeaderArt } from "@/components/HeaderArt";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  History,
  MailX,
  Pencil,
  RefreshCw,
  Route,
  Save,
  SlidersHorizontal,
  Undo2,
  UserSearch,
  type LucideIcon,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { plural } from "@/components/portal/PortalPage";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { ApiError, apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import type { Organization } from "@shared/schema";

type Category = {
  id: string;
  key: string;
  label: string;
  defaultPriority: string;
  approvalPolicy: string;
  firstResponseHours: number;
  resolutionHours: number;
  notifyOnAssign: boolean;
  escalateOverdue: boolean;
  version: number;
  active: boolean;
};
type HoursKey = "firstResponseHours" | "resolutionHours";
type SwitchKey = "notifyOnAssign" | "escalateOverdue" | "active";
/** Only what differs from the saved category. Hours stay as typed until they are saved. */
type Edits = Partial<Record<HoursKey | "approvalPolicy" | "defaultPriority", string> & Record<SwitchKey, boolean>>;
type OrgEdits = { guidance?: string; landing?: boolean };

const CATEGORIES_KEY = ["/api/communications/categories", "all"];
const APPROVAL: Record<string, string> = { none: "None", conditional: "Conditional", required: "Required" };
const PRIORITY: Record<string, string> = { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" };
const FIELDS: Array<{ key: keyof Edits; label: string; show: (value: any) => string }> = [
  { key: "firstResponseHours", label: "First response", show: (v) => `${v} hrs` },
  { key: "resolutionHours", label: "Resolution", show: (v) => `${v} hrs` },
  { key: "approvalPolicy", label: "Approval policy", show: (v) => APPROVAL[v] ?? v },
  { key: "defaultPriority", label: "Default priority", show: (v) => PRIORITY[v] ?? v },
  { key: "notifyOnAssign", label: "Notify on assign", show: (v) => (v ? "on" : "off") },
  { key: "escalateOverdue", label: "Escalate overdue", show: (v) => (v ? "on" : "off") },
  { key: "active", label: "Active", show: (v) => (v ? "on" : "off") },
];

const validHours = (value: string | undefined) => value === undefined || (/^\d{1,3}$/.test(value.trim()) && Number(value) >= 1);
const isValid = (edits: Edits) => validHours(edits.firstResponseHours) && validHours(edits.resolutionHours);
/** Typing 04 over a saved 4 is not a change. */
const sameValue = (saved: unknown, value: unknown) =>
  typeof saved === "number" ? validHours(String(value)) && saved === Number(value) : saved === value;
const nameId = (id: string) => `cs-name-${id}`;
const focusOn = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus({ preventScroll: true }));

export default function CommunicationsSettings() {
  const { toast } = useToast();
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const [edits, setEdits] = useState<Record<string, Edits>>({});
  const [orgEdits, setOrgEdits] = useState<OrgEdits>({});
  const [leavingTo, setLeavingTo] = useState<string | null>(null);

  const orgKey = ["/api/organizations", user?.organizationId];
  const orgQuery = useQuery<Organization>({ queryKey: orgKey, enabled: !!user?.organizationId });
  const categoriesQuery = useQuery<Category[]>({
    queryKey: CATEGORIES_KEY,
    queryFn: async () => (await apiRequest("GET", "/api/communications/categories?all=1")).json(),
  });
  const identityQuery = useQuery<any[]>({
    queryKey: ["/api/communications/channels/identity-review"],
    queryFn: async () => (await apiRequest("GET", "/api/communications/channels/identity-review")).json(),
  });
  const deadLetterQuery = useQuery<any[]>({
    queryKey: ["/api/communications/channels/dead-letter"],
    queryFn: async () => (await apiRequest("GET", "/api/communications/channels/dead-letter")).json(),
  });

  const categories = categoriesQuery.data ?? [];
  const savedGuidance = orgQuery.data?.communicationsEmergencyGuidance || "";
  const savedLanding = orgQuery.data?.communicationsDefaultLanding === true;
  const guidance = orgEdits.guidance ?? savedGuidance;
  const landing = orgEdits.landing ?? savedLanding;
  const onOff = (on: boolean) => (on ? "on" : "off");
  const orgChanges = [
    guidance.trim() !== savedGuidance.trim() && "Emergency guidance edited",
    landing !== savedLanding && `Open on the Communications inbox: ${onOff(savedLanding)} → ${onOff(landing)}`,
  ].filter((change): change is string => !!change);

  const changed = categories.filter((cat) => edits[cat.id]);
  const invalid = changed.filter((cat) => !isValid(edits[cat.id]));
  const unsaved = changed.length + (orgChanges.length ? 1 : 0);
  const activeCount = categories.filter((cat) => edits[cat.id]?.active ?? cat.active).length;

  const change = (cat: Category, key: keyof Edits, value: string | boolean) =>
    setEdits((all) => {
      const next: Edits = { ...all[cat.id], [key]: value };
      if (sameValue(cat[key], value)) delete next[key];
      const rest = { ...all };
      delete rest[cat.id];
      return Object.keys(next).length ? { ...rest, [cat.id]: next } : rest;
    });
  const undo = (id: string) => setEdits(({ [id]: _, ...rest }) => rest);

  async function saveCategory(cat: Category) {
    const { firstResponseHours, resolutionHours, ...others } = edits[cat.id];
    const res = await apiRequest("PATCH", `/api/communications/categories/${cat.id}`, {
      version: cat.version,
      firstResponseHours: Number(firstResponseHours ?? cat.firstResponseHours),
      resolutionHours: Number(resolutionHours ?? cat.resolutionHours),
      approvalPolicy: cat.approvalPolicy,
      notifyOnAssign: cat.notifyOnAssign,
      escalateOverdue: cat.escalateOverdue,
      defaultPriority: cat.defaultPriority,
      active: cat.active,
      ...others,
    });
    const saved: Category = await res.json();
    queryClient.setQueryData<Category[]>(CATEGORIES_KEY, (rows) => rows?.map((row) => (row.id === saved.id ? saved : row)));
    undo(cat.id);
    return `${saved.label} (now v${saved.version})`;
  }

  async function saveOrganisation() {
    const body = { communicationsEmergencyGuidance: guidance.trim(), communicationsDefaultLanding: landing };
    await apiRequest("PATCH", "/api/communications/settings", body);
    queryClient.setQueryData<Organization>(orgKey, (org) => (org ? { ...org, ...body } : org));
    setOrgEdits({});
    return "Organisation settings";
  }

  /** Saves each section on its own, so one failure doesn't stop or undo the others. */
  const save = useMutation({
    mutationFn: async ({ cats, org }: { cats: Category[]; org: boolean }) => {
      const saved: string[] = [];
      const failed: string[] = [];
      const attempt = async (name: string, run: () => Promise<string>) => {
        try {
          saved.push(await run());
        } catch (error) {
          const conflict = error instanceof ApiError && error.status === 409;
          failed.push(`${name}: ${conflict ? "someone else changed it. Check the latest values, then save again" : (error as Error).message}`);
        }
      };
      if (org) await attempt("Organisation settings", saveOrganisation);
      for (const cat of cats) await attempt(cat.label, () => saveCategory(cat));
      return { saved, failed };
    },
    onSuccess: ({ saved, failed }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/communications/categories"] });
      queryClient.invalidateQueries({ queryKey: ["/api/organizations"] });
      if (failed.length) {
        toast({
          variant: "destructive",
          title: saved.length ? "Some changes weren't saved" : "Not saved",
          description: `${failed.join(". ")}.${saved.length ? ` Saved: ${saved.join(", ")}.` : ""}`,
        });
      } else {
        toast({ title: "Settings saved", description: saved.join(", ") });
      }
    },
  });

  // Links elsewhere on the page (the sidebar, breadcrumbs) ask first too.
  useEffect(() => {
    if (!unsaved) return;
    const onUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      if ((link.target && link.target !== "_self") || link.hasAttribute("download") || link.origin !== window.location.origin) return;
      event.preventDefault();
      event.stopPropagation();
      setLeavingTo(link.pathname + link.search + link.hash);
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [unsaved > 0]);

  return (
    <div className="pp">
      <div className="pp-content">
        <button
          type="button"
          className="pp-btn pp-back"
          onClick={() => (unsaved ? setLeavingTo("/communications") : setLocation("/communications"))}
          data-testid="button-back"
        >
          <ArrowLeft aria-hidden />Back to inbox
        </button>
        <header className="pp-head">
          <div className="cs-head">
            <span className="cs-head-icon"><SlidersHorizontal aria-hidden /></span>
            <div className="min-w-0">
              <h1 className="pp-title" data-testid="text-page-title">Communications settings</h1>
              <p className="pp-sub">Category routing, SLA targets, approvals, and channel queues</p>
            </div>
          </div>
          <HeaderArt />
        </header>

        <Section icon={Building2} bg="#DCE5F0" fg="#013765" title="Organisation" text="Settings that apply to every case">
          {orgQuery.data ? (
            <>
              <div className="cs-org" id="cs-org" tabIndex={-1}>
                <div>
                  <label className="cs-label" htmlFor="cs-guidance">Emergency guidance</label>
                  <p className="rent-help" id="cs-guidance-help">Shown to tenants when they start a new request.</p>
                  <textarea
                    id="cs-guidance"
                    rows={3}
                    value={guidance}
                    onChange={(e) => { const guidance = e.target.value; setOrgEdits((o) => ({ ...o, guidance })); }}
                    placeholder="If you smell gas, leave the property and call…"
                    aria-describedby="cs-guidance-help"
                    data-testid="input-guidance"
                  />
                </div>
                <div className="cs-landing">
                  <div>
                    <p className="cs-landing-title">Open on the Communications inbox</p>
                    <p className="rent-help">When on, opening the app's home page (/) goes to the Communications inbox. The Dashboard link in the sidebar still goes to the Dashboard.</p>
                  </div>
                  <Toggle label="Open on the Communications inbox" checked={landing} onChange={(landing) => setOrgEdits((o) => ({ ...o, landing }))} testId="switch-landing" />
                </div>
              </div>
              {orgChanges.length ? (
                <Unsaved
                  changes={orgChanges}
                  busy={save.isPending}
                  onUndo={() => { setOrgEdits({}); focusOn("cs-org"); }}
                  onSave={() => save.mutate({ cats: [], org: true }, { onSuccess: () => focusOn("cs-org") })}
                  testId="org"
                />
              ) : null}
            </>
          ) : <Loading query={orgQuery} height={180} />}
        </Section>

        <Section
          icon={Route}
          bg="#CFF4F1"
          fg="#027A74"
          title="Category workflows"
          text="Response times, approval and priority for each kind of case. Change any box, then save it right below that category."
          aside={categories.length ? <p className="cs-count" data-testid="text-category-count"><b>{categories.length}</b> categories · {activeCount === categories.length ? "all active" : `${activeCount} active`}</p> : null}
        >
          <p className="cs-note">
            <History aria-hidden />
            <span>Each save creates a new version of the categories you changed. New cases use the latest version; cases already open keep the version they started with.</span>
          </p>
          {categoriesQuery.data ? (
            <div className="cs-list">
              <div className="cs-row cs-columns" aria-hidden>
                <span>Category</span><span>First response</span><span>Resolution</span><span>Approval policy</span><span>Default priority</span><span>Notify on assign</span><span>Escalate overdue</span><span>Active</span>
              </div>
              <ul>
                {categories.map((cat) => (
                  <CategoryRow
                    key={cat.id}
                    cat={cat}
                    edits={edits[cat.id]}
                    busy={save.isPending}
                    onChange={(key, value) => change(cat, key, value)}
                    onUndo={() => { undo(cat.id); focusOn(nameId(cat.id)); }}
                    onSave={() => save.mutate({ cats: [cat], org: false }, { onSuccess: () => focusOn(nameId(cat.id)) })}
                  />
                ))}
              </ul>
            </div>
          ) : <Loading query={categoriesQuery} height={420} />}
        </Section>

        <div className="cs-two">
          <Section icon={UserSearch} bg="#E5E2FC" fg="#433AA8" title="Identity review queue" text="Messages from senders we couldn't match to a tenant">
            <Queue query={identityQuery} empty="Queue empty" row={(item) => ({ id: item.channelEventId, provider: item.provider, detail: item.fromAddress || "unknown sender" })} />
          </Section>
          <Section icon={MailX} bg="#FCDDDF" fg="#B91C22" title="Dead-letter / failed delivery" text="Messages that couldn't be delivered">
            <Queue query={deadLetterQuery} empty="No dead-letter events" row={(item) => ({ id: item.id, provider: item.provider, detail: item.errorMessage || item.processingStatus })} />
          </Section>
        </div>

        {unsaved > 1 ? (
          <div className="cs-bar" role="region" aria-label="Unsaved changes" data-testid="bar-unsaved">
            <p aria-live="polite">
              {invalid.length ? <AlertCircle aria-hidden /> : <Pencil aria-hidden />}
              {invalid.length
                ? <span>Enter whole hours from 1 to 999 in the highlighted boxes</span>
                : <span><b>{unsaved} sections</b> have unsaved changes</span>}
            </p>
            <div>
              <button type="button" className="pp-btn" disabled={save.isPending} onClick={() => { setEdits({}); setOrgEdits({}); }} data-testid="button-undo-all"><Undo2 aria-hidden />Undo all</button>
              <button type="button" className="pp-btn is-teal" disabled={save.isPending || invalid.length > 0} onClick={() => save.mutate({ cats: changed, org: orgChanges.length > 0 })} data-testid="button-save-all"><Save aria-hidden />Save all</button>
            </div>
          </div>
        ) : null}
      </div>

      <AlertDialog open={leavingTo !== null} onOpenChange={(open) => { if (!open) setLeavingTo(null); }}>
        <AlertDialogContent className="cs-dialog max-w-[400px] gap-0 rounded-2xl p-[22px] sm:p-[22px]">
          <span className="cs-dialog-icon"><AlertTriangle aria-hidden /></span>
          <AlertDialogTitle>Discard your changes?</AlertDialogTitle>
          <AlertDialogDescription>
            You have unsaved changes in {plural(unsaved, "section")}. If you leave now, they will be lost.
          </AlertDialogDescription>
          <div className="cs-dialog-buttons">
            <AlertDialogAction className="is-discard" onClick={() => { setEdits({}); setOrgEdits({}); setLocation(leavingTo!); }} data-testid="button-discard">Discard</AlertDialogAction>
            <AlertDialogCancel data-testid="button-keep-editing">Keep editing</AlertDialogCancel>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function CategoryRow({ cat, edits, busy, onChange, onUndo, onSave }: {
  cat: Category;
  edits: Edits | undefined;
  busy: boolean;
  onChange: (key: keyof Edits, value: string | boolean) => void;
  onUndo: () => void;
  onSave: () => void;
}) {
  const now = { ...cat, ...edits };
  const changes = useMemo(
    () => FIELDS.flatMap(({ key, label, show }) =>
      edits?.[key] === undefined ? [] : [`${label}: ${show(cat[key])} → ${show(edits[key])}`]),
    [cat, edits],
  );
  const hours = (key: HoursKey, label: string) => {
    const name = `${cat.label}: ${label.toLowerCase()}, hours`;
    const step = (by: number) => onChange(key, String(Math.min(999, Math.max(1, (parseInt(String(now[key]), 10) || 0) + by))));
    const bad = !validHours(edits?.[key]);
    return (
      <div className="cs-field">
        <span className="cs-field-label" aria-hidden>{label} (hours)</span>
        <div className={cn("cs-hours", bad && "is-bad")}>
          <input inputMode="numeric" autoComplete="off" value={now[key]} onChange={(e) => onChange(key, e.target.value)} aria-label={name} aria-invalid={bad} disabled={busy} data-testid={`input-${key}-${cat.key}`} />
          <span className="cs-unit" aria-hidden>hrs</span>
          <span className="cs-steps">
            <button type="button" onClick={() => step(1)} disabled={busy} aria-label={`${name}: add 1`} title="Add 1 hour"><ChevronUp aria-hidden /></button>
            <button type="button" onClick={() => step(-1)} disabled={busy} aria-label={`${name}: take away 1`} title="Take away 1 hour"><ChevronDown aria-hidden /></button>
          </span>
        </div>
      </div>
    );
  };
  const select = (key: "approvalPolicy" | "defaultPriority", label: string, options: Record<string, string>) => (
    <div className="cs-field">
      <span className="cs-field-label" aria-hidden>{label}</span>
      <div className="pp-select cs-select">
        <select value={now[key]} onChange={(e) => onChange(key, e.target.value)} aria-label={`${cat.label}: ${label.toLowerCase()}`} disabled={busy} data-testid={`select-${key}-${cat.key}`}>
          {Object.entries(options).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
        <ChevronDown className="pp-chevron" aria-hidden />
      </div>
    </div>
  );
  const toggle = (key: SwitchKey, label: string) => (
    <div className={cn("cs-switch", key === "active" && "is-active")}>
      <span className="cs-switch-label" aria-hidden>{label}</span>
      <Toggle label={`${cat.label}: ${label.toLowerCase()}`} checked={now[key]} onChange={(on) => onChange(key, on)} disabled={busy} testId={`switch-${key}-${cat.key}`} />
    </div>
  );

  return (
    <li className={cn("cs-row", edits && "is-changed", !now.active && "is-off")} data-testid={`row-category-${cat.key}`}>
      <div className="cs-name">
        <h3 id={nameId(cat.id)} tabIndex={-1}>{cat.label}{edits ? <span className="cs-edited">Edited</span> : null}</h3>
        <p><span className="rent-mono">{cat.key}</span> · v{cat.version}</p>
      </div>
      {hours("firstResponseHours", "First response")}
      {hours("resolutionHours", "Resolution")}
      {select("approvalPolicy", "Approval policy", APPROVAL)}
      {select("defaultPriority", "Default priority", PRIORITY)}
      {toggle("notifyOnAssign", "Notify on assign")}
      {toggle("escalateOverdue", "Escalate overdue")}
      {toggle("active", "Active")}
      {edits ? <Unsaved changes={changes} bad={!isValid(edits)} busy={busy} onUndo={onUndo} onSave={onSave} testId={cat.key} /> : null}
    </li>
  );
}

function Toggle({ label, checked, onChange, disabled, testId }: { label: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean; testId: string }) {
  return (
    <button type="button" className="cs-toggle" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} data-testid={testId}>
      <span />
    </button>
  );
}

/** What changed in one section, with its own Undo and Save. */
function Unsaved({ changes, bad, busy, onUndo, onSave, testId }: { changes: string[]; bad?: boolean; busy: boolean; onUndo: () => void; onSave: () => void; testId: string }) {
  return (
    <div className={cn("cs-unsaved", bad && "is-bad")} data-testid={`unsaved-${testId}`}>
      <p aria-live="polite">
        {bad ? <AlertCircle aria-hidden /> : <Pencil aria-hidden />}
        <span>{bad ? "Enter whole hours from 1 to 999" : changes.join(" · ")}</span>
      </p>
      <div>
        <button type="button" className="pp-btn" onClick={onUndo} disabled={busy} data-testid={`button-undo-${testId}`}><Undo2 aria-hidden />Undo</button>
        <button type="button" className="pp-btn is-teal" onClick={onSave} disabled={busy || bad} data-testid={`button-save-${testId}`}><Check aria-hidden />Save</button>
      </div>
    </div>
  );
}

function Section({ icon: Icon, bg, fg, title, text, aside, children }: { icon: LucideIcon; bg: string; fg: string; title: string; text: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="pp-band cs-section" aria-label={title}>
      <div className="rent-card-head">
        <span className="pp-group-icon" style={{ background: bg, color: fg }}><Icon aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h2 className="rent-heading">{title}</h2>
          <p className="rent-help">{text}</p>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Loading({ query, height }: { query: UseQueryResult<any>; height: number }) {
  if (!query.isError) return <div className="pp-skeleton" style={{ height }} aria-busy="true" aria-label="Loading" />;
  return (
    <div className="cs-failed" role="alert">
      <AlertCircle aria-hidden />
      <span>Couldn't load this.</span>
      <button type="button" className="pp-btn" onClick={() => query.refetch()}><RefreshCw aria-hidden />Try again</button>
    </div>
  );
}

function Queue({ query, empty, row }: { query: UseQueryResult<any[]>; empty: string; row: (item: any) => { id: string; provider: string; detail: string } }) {
  if (!query.data) return <Loading query={query} height={46} />;
  if (!query.data.length) return <p className="cs-empty"><CircleCheck aria-hidden />{empty}</p>;
  return (
    <ul className="cs-queue">
      {query.data.map(row).map(({ id, provider, detail }) => <li key={id}><b>{provider}</b> · {detail}</li>)}
    </ul>
  );
}
