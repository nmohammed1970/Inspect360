import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { format, formatDistanceToNow } from "date-fns";
import { Link } from "wouter";
import {
  AlarmClock, AlertCircle, ArrowLeft, CalendarPlus, CircleCheck, ExternalLink, FileText, Info, MapPin, MessagesSquare, RefreshCw, Send,
  User, UserCheck, UserPlus, type LucideIcon,
} from "lucide-react";
import { plural, Tag } from "@/components/portal/PortalPage";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { ApiError, apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { categoryIcon, isOpenStatus, priorityLook, RED, statusLook } from "./caseLooks";

export type Activity = { id: string; kind: "tenant" | "staff" | "note" | "system"; name: string; role: string; at?: string | null; text: string; attachments?: number };
export type InboxCase = {
  id: string;
  reference: string;
  subject: string;
  status: string;
  priority: string;
  version?: number;
  summary?: string | null;
  categoryId?: string;
  propertyName?: string | null;
  tenantId?: string | null;
  ownerUserId?: string | null;
  ownerDisplayName?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  firstResponseAt?: string | null;
  firstResponseDueAt?: string | null;
  resolutionDueAt?: string | null;
  resolvedAt?: string | null;
  closedAt?: string | null;
  isOverdue?: boolean;
  unreadForStaff?: boolean;
  category?: { key: string; label: string } | null;
};
export type PreviewForm = { open: "reply" | "close" | null; reply: string; close: string };

type Detail = {
  case: InboxCase;
  category?: { key: string; label: string } | null;
  propertyName?: string | null;
  ownerName?: string | null;
  raisedByName?: string | null;
  messages: Array<{ id: string; body: string; visibility: string; channel: string; direction: string; authorUserId?: string | null; authorNameSnapshot?: string | null; attachmentsJson?: unknown; createdAt?: string | null }>;
};
type AuditEvent = { id: string; eventType: string; beforeJson?: Record<string, any> | null; afterJson?: Record<string, any> | null; createdAt?: string | null };

const NO_FORM: PreviewForm = { open: null, reply: "", close: "" };
const RECENT = 10;
const CHANNELS: Record<string, string> = { phone: "Phone", email: "Email", whatsapp: "WhatsApp" };

export function whenLabel(iso?: string | null) {
  return iso ? formatDistanceToNow(new Date(iso), { addSuffix: true }) : "—";
}
const dayAndTime = (iso?: string | null) => (iso ? format(new Date(iso), "d MMM yyyy, HH:mm") : "—");
const past = (iso?: string | null) => !!iso && new Date(iso).getTime() < Date.now();
const initials = (name: string) => name.split(/\s+/).map((word) => word[0]).join("").slice(0, 2).toUpperCase();

export function CaseTags({ c }: { c: Pick<InboxCase, "status" | "priority" | "isOverdue"> }) {
  const status = statusLook(c.status);
  const priority = priorityLook(c.priority);
  const open = isOpenStatus(c.status);
  return (
    <span className="pp-tags">
      <Tag look={status}>{status.label}</Tag>
      {open ? <Tag look={priority}>{priority.label}</Tag> : null}
      {open && c.isOverdue ? <Tag look={{ ...RED, icon: AlarmClock }}>SLA overdue</Tag> : null}
    </span>
  );
}

/** The parts of the audit trail that explain where a case is; messages are listed as themselves. */
function auditText({ eventType, beforeJson: before, afterJson: after }: AuditEvent, userId?: string) {
  if (eventType === "case_created") return "Case opened";
  if (eventType === "case_reopened") return "Case reopened";
  if (eventType === "case_escalated") return "Case escalated";
  if (eventType !== "case_updated" || !before || !after) return null;
  if (before.ownerUserId !== after.ownerUserId) {
    return !after.ownerUserId ? "Owner removed" : after.ownerUserId === userId ? "Assigned to you" : "Assigned to a colleague";
  }
  if (before.status !== after.status) return `Status changed to ${statusLook(after.status).label.toLowerCase()}`;
  if (before.priority !== after.priority) return `Priority changed to ${after.priority}`;
  return null;
}

/** One case beside the list, or on its own on a phone (when `onBack` is given). */
export function CasePreview({ id, row, form = NO_FORM, onForm, onBack }: {
  id: string;
  row: InboxCase | null;
  form?: PreviewForm;
  onForm: (form: PreviewForm) => void;
  onBack?: () => void;
}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [showAll, setShowAll] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Same key and shape as the full case page, so opening it is instant.
  const detailQuery = useQuery<Detail>({
    queryKey: ["/api/communications/cases", id],
    queryFn: async () => (await apiRequest("GET", `/api/communications/cases/${id}`)).json(),
  });
  const auditQuery = useQuery<AuditEvent[]>({
    queryKey: ["/api/communications/cases", id, "audit"],
    queryFn: async () => (await apiRequest("GET", `/api/communications/cases/${id}/audit`)).json(),
  });

  const send = useMutation({
    mutationFn: async ({ path, body }: { path: string; body: Record<string, unknown>; done: string; after?: PreviewForm }) =>
      (await apiRequest("POST", `/api/communications/cases/${id}/${path}`, body)).json(),
    onMutate: () => setProblem(null),
    onSuccess: (_result, { done, after }) => {
      if (after) onForm(after);
      toast({ title: done });
    },
    onError: (error: Error) =>
      setProblem(error instanceof ApiError && error.status === 409 ? "This case has just changed. The latest is shown now, so please try again." : error.message),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/communications/cases"] });
      queryClient.invalidateQueries({ queryKey: ["/api/communications/metrics"] });
    },
  });

  const detail = detailQuery.data;
  const activity = useMemo<Activity[]>(() => {
    if (!detail) return [];
    const messages = detail.messages.map((m): Activity => {
      const tenant = m.direction === "inbound" && (!m.authorUserId || !detail.case.tenantId || m.authorUserId === detail.case.tenantId);
      const mine = !!m.authorUserId && m.authorUserId === user?.id;
      const name = m.authorNameSnapshot || (mine ? "You" : m.authorUserId === detail.case.tenantId || tenant ? detail.raisedByName : null) || (tenant ? "Tenant" : "Staff");
      const role = m.visibility === "internal" ? "Internal note" : mine ? "You" : tenant ? (detail.case.tenantId ? "Tenant" : "Sender") : "Staff";
      return {
        id: m.id,
        kind: m.visibility === "internal" ? "note" : tenant && !mine ? "tenant" : "staff",
        name,
        role: [role === name ? null : role, CHANNELS[m.channel]].filter(Boolean).join(" · "),
        at: m.createdAt,
        text: m.body,
        attachments: Array.isArray(m.attachmentsJson) ? m.attachmentsJson.length : 0,
      };
    });
    const events = (auditQuery.data ?? []).flatMap((event): Activity[] => {
      const text = auditText(event, user?.id);
      return text ? [{ id: event.id, kind: "system", name: "", role: "", at: event.createdAt, text }] : [];
    });
    return [...messages, ...events].sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
  }, [row, detail, auditQuery.data, user?.id]);

  const back = onBack ? <button type="button" className="pp-btn ib-back" onClick={onBack} data-testid="button-back-to-cases"><ArrowLeft aria-hidden />Back to cases</button> : null;
  if (!row && !detail) {
    return (
      <div className="ib-case">
        {back}
        {detailQuery.isError ? <Problem text="Couldn't load this case." onRetry={() => detailQuery.refetch()} /> : <div className="pp-skeleton" aria-busy="true" aria-label="Loading case" />}
      </div>
    );
  }

  const c: InboxCase = { ...row, ...detail?.case } as InboxCase;
  const open = isOpenStatus(c.status);
  const lateReply = !c.firstResponseAt && past(c.firstResponseDueAt);
  const lateFix = !c.resolvedAt && past(c.resolutionDueAt);
  c.isOverdue = open && (lateReply || lateFix);
  const category = detail?.category ?? row?.category;
  const property = row?.propertyName ?? detail?.propertyName;
  const ownerName = c.ownerUserId === (user?.id ?? "me")
    ? `${[user?.firstName, user?.lastName].filter(Boolean).join(" ") || "You"} (you)`
    : !c.ownerUserId ? null : row?.ownerUserId === c.ownerUserId ? row.ownerDisplayName || "Assigned" : detail?.ownerName || "Assigned";
  const raisedBy = detail?.raisedByName;
  const replied = !!c.firstResponseAt || !c.firstResponseDueAt;
  const due = replied ? c.resolutionDueAt : c.firstResponseDueAt;
  const dueLate = open && past(due);
  const ready = !!detail && !send.isPending;
  const off = { disabled: !ready };
  const toggle = (which: "reply" | "close") => { setProblem(null); onForm({ ...form, open: form.open === which ? null : which }); };

  const submitReply = (event: FormEvent) => {
    event.preventDefault();
    if (form.reply.trim() && ready) send.mutate({ path: "messages", body: { body: form.reply.trim() }, done: "Reply sent", after: { ...form, open: null, reply: "" } });
  };
  const submitClose = (event: FormEvent) => {
    event.preventDefault();
    if (form.close.trim() && ready) send.mutate({ path: "resolve", body: { version: detail!.case.version, resolutionSummary: form.close.trim(), close: true }, done: `${c.reference} closed`, after: NO_FORM });
  };
  const shown = showAll ? activity : activity.slice(-RECENT);

  return (
    <article className="ib-case" data-testid="case-preview">
      {back}
      <div>
        <p className="ib-ref">
          <span className="ca-case-ref">{c.reference}</span>
          <span className="ib-updated">Updated {whenLabel(c.updatedAt)}</span>
        </p>
        <h2 className="ib-title" tabIndex={-1}>{c.subject}</h2>
        <CaseTags c={c} />
        <div className="ib-buttons">
          {open ? <button type="button" className="pp-btn is-teal" aria-expanded={form.open === "reply"} onClick={() => toggle("reply")} {...off} data-testid="button-reply"><Send aria-hidden />Reply</button> : null}
          {open && !c.ownerUserId ? (
            <button type="button" className="pp-btn" onClick={() => send.mutate({ path: "assign", body: { version: detail!.case.version, ownerUserId: user?.id }, done: "Assigned to you" })} {...off} data-testid="button-assign-me"><UserPlus aria-hidden />Assign to me</button>
          ) : null}
          <Link href={`/communications/cases/${id}`} className="pp-btn" data-testid="button-open-case-workspace"><ExternalLink aria-hidden />Open case</Link>
          {open ? <button type="button" className="pp-btn" aria-expanded={form.open === "close"} onClick={() => toggle("close")} {...off} data-testid="button-close-case"><CircleCheck aria-hidden />Close case</button> : null}
        </div>
      </div>

      {open && form.open === "reply" ? (
        <form className="ib-form" onSubmit={submitReply}>
          <label htmlFor={`reply-${id}`}>Your reply</label>
          <p className="rent-help">{c.tenantId ? "The tenant will see this and be notified." : "No tenant is linked to this case, so nobody will be notified."}</p>
          <textarea id={`reply-${id}`} rows={3} autoFocus value={form.reply} onChange={(e) => onForm({ ...form, reply: e.target.value })} placeholder="Write your reply" data-testid="input-reply" />
          <FormButtons label={send.isPending ? "Sending…" : "Send reply"} disabled={!form.reply.trim() || !ready} onCancel={() => toggle("reply")} testId="button-send-reply" />
        </form>
      ) : null}
      {open && form.open === "close" ? (
        <form className="ib-form" onSubmit={submitClose}>
          <label htmlFor={`close-${id}`}>What was the outcome?</label>
          <p className="rent-help">Saved on the case.{c.tenantId ? " The tenant will be told it's resolved." : ""}</p>
          <textarea id={`close-${id}`} rows={3} autoFocus value={form.close} onChange={(e) => onForm({ ...form, close: e.target.value })} placeholder="What was done, or why it's being closed" data-testid="input-close-summary" />
          <FormButtons label={send.isPending ? "Closing…" : "Close case"} disabled={!form.close.trim() || !ready} onCancel={() => toggle("close")} testId="button-confirm-close" />
        </form>
      ) : null}
      {problem ? <Problem text={problem} /> : null}

      <dl className="ib-facts">
        <Fact icon={MapPin} label="Property">{property || "—"}</Fact>
        <Fact icon={categoryIcon(category?.key)} label="Category">{category?.label ?? "—"}</Fact>
        <Fact icon={User} label="Raised by">{raisedBy || "—"}</Fact>
        <Fact icon={UserCheck} label="Owner" tone={ownerName ? undefined : "is-unassigned"}>{ownerName ?? "Unassigned"}</Fact>
        {open
          ? <Fact icon={AlarmClock} label={replied ? "Resolution due" : "Reply due"} tone={dueLate ? "rent-late" : undefined}>{dayAndTime(due)}{dueLate ? " · overdue" : ""}</Fact>
          : <Fact icon={CircleCheck} label={statusLook(c.status).label}>{dayAndTime(c.closedAt ?? c.resolvedAt ?? c.updatedAt)}</Fact>}
        <Fact icon={CalendarPlus} label="Opened">{dayAndTime(c.createdAt)}</Fact>
      </dl>

      {c.summary && c.summary.trim().toLowerCase() !== (c.subject ?? "").trim().toLowerCase() ? (
        <div>
          <h3 className="ib-heading"><FileText aria-hidden />Summary</h3>
          <p className="ib-summary">{c.summary}</p>
        </div>
      ) : null}

      <div>
        <h3 className="ib-heading"><MessagesSquare aria-hidden />Activity</h3>
        {!detail ? (
          detailQuery.isError ? <Problem text="Couldn't load the activity." onRetry={() => detailQuery.refetch()} /> : <div className="pp-skeleton" style={{ height: 120 }} aria-busy="true" />
        ) : (
          <>
            {activity.length > shown.length ? <button type="button" className="rent-link ib-earlier" onClick={() => setShowAll(true)}>Show {activity.length - shown.length} earlier</button> : null}
            {activity.length ? <ol className="ib-thread">{shown.map((entry) => <Entry key={entry.id} entry={entry} />)}</ol> : <p className="rent-help">Nothing yet.</p>}
          </>
        )}
      </div>
    </article>
  );
}

function Entry({ entry: { kind, name, role, at, text, attachments } }: { entry: Activity }) {
  const time = <time dateTime={at ?? undefined}>{dayAndTime(at)}</time>;
  if (kind === "system") return <li className="ib-event"><Info aria-hidden /><p><span>{text}</span>{time}</p></li>;
  return (
    <li className={cn("ib-message", `is-${kind}`)}>
      <span className="ib-avatar" aria-hidden>{initials(name)}</span>
      <div>
        <p className="ib-who"><b>{name}</b><span>{role ? `${role} · ` : ""}{time}</span></p>
        <p className="ib-text">{text}</p>
        {attachments ? <p className="rent-help">{plural(attachments, "attachment")}. Open the case to see {attachments === 1 ? "it" : "them"}.</p> : null}
      </div>
    </li>
  );
}

function Fact({ icon: Icon, label, tone, children }: { icon: LucideIcon; label: string; tone?: string; children: ReactNode }) {
  return (
    <div>
      <span className="ib-fact-icon"><Icon aria-hidden /></span>
      <div><dt>{label}</dt><dd className={tone}>{children}</dd></div>
    </div>
  );
}

function FormButtons({ label, disabled, onCancel, testId }: { label: string; disabled: boolean; onCancel: () => void; testId: string }) {
  return (
    <div className="ib-form-buttons">
      <button type="button" className="pp-btn" onClick={onCancel}>Cancel</button>
      <button type="submit" className="pp-btn is-teal" disabled={disabled} data-testid={testId}>{label}</button>
    </div>
  );
}

function Problem({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="cs-failed" role="alert" data-testid="text-case-problem">
      <AlertCircle aria-hidden /><span>{text}</span>
      {onRetry ? <button type="button" className="pp-btn" onClick={onRetry}><RefreshCw aria-hidden />Try again</button> : null}
    </div>
  );
}
