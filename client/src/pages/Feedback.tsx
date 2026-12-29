import { HeaderArt } from "@/components/HeaderArt";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  AlertTriangle,
  ChevronRight,
  CircleHelp,
  Eye,
  Image,
  Inbox,
  MessageSquareMore,
  MessageSquarePlus,
  Plus,
  RefreshCw,
  Send,
} from "lucide-react";
import { FeedbackSubmitForm } from "@/components/feedback/FeedbackSubmitForm";
import { STATUS_LOOKS, TYPE_LOOKS } from "@/components/feedback/feedbackLooks";
import { FlowStep, plural, PLAIN_LOOK, type Look } from "@/components/portal/PortalPage";
import { ContextualLink } from "@/navigation";
import { feedbackStatusLabel, feedbackTypeLabel } from "@shared/feedbackLabels";

type FeedbackRow = {
  id: string;
  reference: string;
  type: string;
  subject: string;
  status: string;
  updatedAt: string | null;
  createdAt: string | null;
  screenshotCount?: number;
};

const UNKNOWN: Look = { ...PLAIN_LOOK, icon: CircleHelp };

export default function FeedbackPage() {
  const [showForm, setShowForm] = useState(true);
  const query = useQuery<FeedbackRow[]>({ queryKey: ["/api/feedback/mine"] });
  const rows = query.data ?? [];

  return (
    <div className="pp">
      <div className="pp-content">
        <header className="pp-head">
          <div className="cs-head">
            <span className="cs-head-icon"><MessageSquarePlus aria-hidden /></span>
            <div className="min-w-0">
              <h1 className="pp-title" data-testid="text-page-title">Feedback</h1>
              <p className="pp-sub">Report issues, request features, or ask questions — and track every case you send.</p>
            </div>
          </div>
          <HeaderArt />
          {showForm ? null : (
            <button type="button" className="pp-btn is-primary fk-new" onClick={() => setShowForm(true)} data-testid="button-new-feedback"><Plus aria-hidden />Submit Feedback</button>
          )}
        </header>

        {showForm ? (
          <section className="pp-band fk-band" aria-label="Submit feedback">
            <div className="pp-band-head">
              <div className="pp-band-icon"><Send aria-hidden /></div>
              <div>
                <h2 className="pp-band-title">Submit feedback</h2>
                <p className="pp-band-sub">Choose a type, describe what you need, and attach screenshots if helpful.</p>
              </div>
            </div>
            <div className="rent-card fk-card">
              <FeedbackSubmitForm onCancel={rows.length > 0 ? () => setShowForm(false) : undefined} />
            </div>
          </section>
        ) : null}

        <section className="pp-band fk-mine" aria-label="My feedback">
          <div className="rent-card-head">
            <span className="pp-group-icon" style={{ background: "#DCE5F0", color: "#013765" }}><Inbox aria-hidden /></span>
            <div className="min-w-0 flex-1">
              <h2 className="rent-heading">My feedback</h2>
              <p className="rent-help">Cases you have submitted</p>
            </div>
          </div>

          {query.isLoading ? (
            <div className="pp-skeleton" style={{ height: 140 }} aria-busy="true" aria-label="Loading your feedback" />
          ) : query.isError ? (
            <div className="cs-failed" role="alert">
              <AlertTriangle aria-hidden /><span>Couldn't load your feedback.</span>
              <button type="button" className="pp-btn" onClick={() => query.refetch()}><RefreshCw aria-hidden />Try again</button>
            </div>
          ) : rows.length ? (
            <>
              <p className="fk-count" data-testid="text-feedback-count"><b>{rows.length}</b> {rows.length === 1 ? "case" : "cases"} · latest activity first</p>
              <ul className="fk-rows">{rows.map((row) => <CaseRow key={row.id} row={row} />)}</ul>
            </>
          ) : (
            <div className="fk-empty">
              <p data-testid="text-empty-state">You have not submitted any feedback yet.</p>
              <ol className="fk-flow" aria-label="What happens after you send feedback">
                <FlowStep step={1} icon={Send} title="You send feedback" text="Using the form above" />
                <FlowStep step={2} icon={Eye} title="We review it" text="Each case gets a reference" />
                <FlowStep step={3} icon={MessageSquareMore} title="You hear back" text="Its status updates here" />
              </ol>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function CaseRow({ row }: { row: FeedbackRow }) {
  const type = TYPE_LOOKS[row.type] ?? UNKNOWN;
  const status = STATUS_LOOKS[row.status] ?? UNKNOWN;
  const updated = row.updatedAt && row.updatedAt !== row.createdAt ? format(new Date(row.updatedAt), "d MMM yyyy, HH:mm") : null;
  const content = (
    <>
      <span className="fk-type-icon" style={{ background: type.bg, color: type.fg }}><type.icon aria-hidden /></span>
      <div className="min-w-0">
        <p className="fk-row-title">{row.subject}</p>
        <p className="fk-row-facts">
          <span className="rent-mono">{row.reference}</span>
          <span>{feedbackTypeLabel(row.type)}</span>
          {row.createdAt ? <span>Sent {format(new Date(row.createdAt), "d MMM yyyy")}</span> : null}
          {updated ? <span>Updated {updated}</span> : null}
          {row.screenshotCount ? <span><Image aria-hidden />{plural(row.screenshotCount, "screenshot")}</span> : null}
        </p>
      </div>
      <span className="fk-status" style={{ background: status.bg, color: status.fg }}><status.icon aria-hidden />{feedbackStatusLabel(row.status)}</span>
      <ChevronRight className="fk-go" aria-hidden />
    </>
  );
  return (
    <li data-testid={`row-feedback-${row.reference}`}>
      <ContextualLink href={`/feedback/${row.id}`} fromLabel="Feedback" className="fk-row is-link">{content}</ContextualLink>
    </li>
  );
}
