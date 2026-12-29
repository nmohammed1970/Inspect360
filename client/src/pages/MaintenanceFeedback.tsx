import { HeaderArt } from "@/components/HeaderArt";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, formatDistanceToNow } from "date-fns";
import {
  MessageSquarePlus,
  AlertTriangle, ArrowDownNarrowWide, CircleCheck, ClipboardList, Clock, Frown, List, Meh, MessageSquareText,
  Phone, RefreshCw, Smile, Star,
} from "lucide-react";
import { Link, useSearch } from "wouter";
import { LIST_PAGE_SIZE, ListPagination } from "@/components/ListPagination";
import { colours, EmptyState, FlowStep, plural, Tag, Tiles, type Look, type Tile } from "@/components/portal/PortalPage";
import { apiRequest } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

type FeedbackRow = {
  id: string;
  workOrderId: string;
  rating: number | null;
  improvementNotes: string | null;
  submittedAt: string | null;
  submittedByEmail?: string | null;
  createdAt: string | null;
  jobTitle: string | null;
  propertyName: string | null;
  propertyAddress: string | null;
};
type Rated = FeedbackRow & { rating: number };
type Filter = "all" | "bad" | "ok" | "good";

const LOOKS: Record<Filter, Look & { label: string; note: string }> = {
  all: { label: "All", note: "No ratings yet", bg: "#E3E8EF", fg: "#3E5372", ac: "#A9B8C9", icon: List },
  bad: { label: "Unhappy", note: "1 or 2 stars", bg: "#FCDDDF", fg: "#B91C22", ac: "#EC6A6F", icon: Frown },
  ok: { label: "Okay", note: "3 stars", bg: "#FFEBC7", fg: "#8F5200", ac: "#F5B13D", icon: Meh },
  good: { label: "Happy", note: "4 or 5 stars", bg: "#E6F6EC", fg: "#1F6B3A", ac: "#3FA968", icon: Smile },
};
const FILTERS = Object.keys(LOOKS) as Filter[];
const moodOf = (rating: number): Filter => (rating <= 2 ? "bad" : rating === 3 ? "ok" : "good");
const isRated = (row: FeedbackRow): row is Rated => row.rating != null;
const isIn = (filter: Filter) => (row: Rated) => filter === "all" || moodOf(row.rating) === filter;
const PENDING_SHOWN = 5;

export default function MaintenanceFeedback() {
  // IVY links here with the invitation or rating it is about.
  const linkedId = new URLSearchParams(useSearch()).get("feedbackId");
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);
  const [allPending, setAllPending] = useState(false);
  const top = useRef<HTMLDivElement>(null);

  const query = useQuery<FeedbackRow[]>({
    queryKey: ["/api/maintenance/job-feedback"],
    queryFn: async () => (await apiRequest("GET", "/api/maintenance/job-feedback")).json(),
  });

  const { rated, pending } = useMemo(() => {
    const rows = query.data ?? [];
    return {
      rated: rows.filter(isRated).sort((a, b) => a.rating - b.rating || (b.submittedAt ?? "").localeCompare(a.submittedAt ?? "")),
      pending: rows.filter((row) => !isRated(row)),
    };
  }, [query.data]);

  const shown = rated.filter(isIn(filter));
  const current = Math.min(page, Math.max(1, Math.ceil(shown.length / LIST_PAGE_SIZE)));
  const choose = (next: Filter) => { setFilter(next); setPage(1); };
  const turn = (next: number) => { setPage(next); top.current?.scrollIntoView({ block: "start" }); };

  useEffect(() => {
    if (!linkedId || !query.data) return;
    const at = rated.findIndex((row) => row.id === linkedId);
    if (at >= 0) setPage(Math.floor(at / LIST_PAGE_SIZE) + 1);
    if (pending.findIndex((row) => row.id === linkedId) >= PENDING_SHOWN) setAllPending(true);
    const timer = setTimeout(() => document.getElementById(`feedback-${linkedId}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 100);
    return () => clearTimeout(timer);
  }, [linkedId, !query.data]);

  const average = rated.length ? (rated.reduce((sum, row) => sum + row.rating, 0) / rated.length).toFixed(1) : null;
  const tiles = FILTERS.map((id): Tile<Filter> => ({
    value: id,
    label: LOOKS[id].label,
    note: id === "all" && average ? `Average ${average}` : LOOKS[id].note,
    count: rated.filter(isIn(id)).length,
    look: LOOKS[id],
  }));
  const loading = query.isLoading;
  const failed = query.isError && !query.data;
  const firstBad = shown.find((row) => moodOf(row.rating) === "bad");

  return (
    <div className="pp" data-testid="page-maintenance-feedback">
      <div className="pp-content">
        <header className="pp-head">
          <div className="cs-head">
            <span className="cs-head-icon"><MessageSquarePlus aria-hidden /></span>
            <div className="min-w-0">
              <h1 className="pp-title" data-testid="text-page-title">Maintenance Feedback</h1>
              <p className="pp-sub">Customer ratings after jobs are marked complete</p>
            </div>
          </div>
          <HeaderArt />
        </header>

        <section className="pp-band" aria-label="Ratings">
          <div className="pp-band-head">
            <div className="pp-band-icon mf-icon"><Star aria-hidden /></div>
            <div>
              <h2 className="pp-band-title">Ratings</h2>
              <p className="pp-band-sub">How customers rated each finished job</p>
            </div>
          </div>

          {loading ? (
            <div className="pp-skeleton" aria-busy="true" aria-label="Loading ratings" />
          ) : failed ? (
            <EmptyState icon={AlertTriangle} title="Couldn't load the ratings" text={query.error.message} alert>
              <button type="button" className="pp-btn" onClick={() => query.refetch()} data-testid="button-retry"><RefreshCw aria-hidden />Try again</button>
            </EmptyState>
          ) : (
            <>
              <Tiles label="Show ratings" tiles={tiles} value={filter} onChange={choose} testId="tile-rating" />
              <div className="rent-card mf-card" ref={top}>
                <div className="rent-card-head">
                  <span className="pp-group-icon mf-icon"><MessageSquareText aria-hidden /></span>
                  <div className="min-w-0 flex-1">
                    <h3 className="rent-heading">{filter === "all" ? "All ratings" : LOOKS[filter].label}</h3>
                    <p className="rent-help mf-order"><ArrowDownNarrowWide aria-hidden />Lowest rating first</p>
                  </div>
                  <span className="pp-pill mf-icon" data-testid="text-rating-count">{plural(shown.length, "rating")}</span>
                </div>
                {shown.length ? (
                  <>
                    <ul className="mf-rows">
                      {shown.slice((current - 1) * LIST_PAGE_SIZE, current * LIST_PAGE_SIZE).map((row) => (
                        <Rating key={row.id} row={row} linked={row.id === linkedId} main={row === firstBad} />
                      ))}
                    </ul>
                    <div className="rent-pages"><ListPagination page={current} pageSize={LIST_PAGE_SIZE} total={shown.length} noun="ratings" onPageChange={turn} /></div>
                  </>
                ) : rated.length ? (
                  <EmptyState icon={MessageSquareText} title={`No ${LOOKS[filter].label.toLowerCase()} ratings`} text="Pick another category above to see the rest." />
                ) : (
                  <EmptyState icon={MessageSquareText} title="No maintenance feedback yet." text="Ratings appear here after a customer rates a finished job.">
                    <Link href="/maintenance?tab=work-orders" className="pp-btn is-teal" data-testid="link-work-orders"><ClipboardList aria-hidden />View work orders</Link>
                    <ol className="fk-flow" aria-label="How feedback arrives">
                      <FlowStep step={1} icon={CircleCheck} title="Job marked complete" text="On its work order" />
                      <FlowStep step={2} icon={Star} title="Customer rates it" text="Out of 5 stars" />
                      <FlowStep step={3} icon={MessageSquareText} title="Rating shows here" text="Follow up low scores" />
                    </ol>
                  </EmptyState>
                )}
              </div>
            </>
          )}

          {pending.length ? (
            <div className="rent-card mf-card" data-testid="card-awaiting">
              <div className="rent-card-head">
                <span className="pp-group-icon" style={{ background: "#E3E8EF", color: "#3E5372" }}><Clock aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <h3 className="rent-heading">Awaiting a rating</h3>
                  <p className="rent-help">Finished jobs the customer hasn't rated yet</p>
                </div>
                <span className="pp-pill" data-testid="text-awaiting-count">{plural(pending.length, "job")}</span>
              </div>
              <ul className="mf-rows">
                {(allPending ? pending : pending.slice(0, PENDING_SHOWN)).map((row) => (
                  <li key={row.id} id={`feedback-${row.id}`} className={cn("mf-row is-waiting", row.id === linkedId && "is-linked")}>
                    <div className="mf-body">
                      <p className="mf-title">{row.jobTitle || "Work order"}</p>
                      <p className="mf-facts">{[row.propertyName || row.propertyAddress, row.createdAt && `Invited ${formatDistanceToNow(new Date(row.createdAt), { addSuffix: true })}`].filter(Boolean).join(" · ")}</p>
                    </div>
                    <Link href={`/maintenance/work-orders/${row.workOrderId}`} className="pp-btn" aria-label={`View job: ${row.jobTitle || "Work order"}`}><ClipboardList aria-hidden />View job</Link>
                  </li>
                ))}
              </ul>
              {pending.length > PENDING_SHOWN && !allPending ? <button type="button" className="pp-btn mf-more" onClick={() => setAllPending(true)} data-testid="button-show-awaiting">Show all {pending.length}</button> : null}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}

function Rating({ row, linked, main }: { row: Rated; linked: boolean; main: boolean }) {
  const mood = moodOf(row.rating);
  const look = LOOKS[mood];
  const title = row.jobTitle || "Work order";
  const facts = [row.propertyName || row.propertyAddress, row.submittedByEmail && `Rated by ${row.submittedByEmail}`, row.submittedAt && format(new Date(row.submittedAt), "d MMM yyyy")];
  const Icon = mood === "bad" ? Phone : ClipboardList;
  const label = <><Icon aria-hidden />{mood === "bad" ? "Follow up" : "View job"}</>;
  const button = cn("pp-btn", main && "is-teal");
  return (
    <li id={`feedback-${row.id}`} className={cn("mf-row", linked && "is-linked")} data-testid={`row-rating-${row.id}`}>
      <div className="mf-score" style={colours(look)} role="img" aria-label={`Rated ${row.rating} out of 5`}><b>{row.rating}</b><span>out of 5</span></div>
      <div className="mf-body">
        <p className="mf-title">{title}</p>
        <div className="mf-stars" aria-hidden>{[1, 2, 3, 4, 5].map((n) => <Star key={n} className={n <= row.rating ? "is-on" : undefined} />)}</div>
        <p className="mf-facts">{facts.filter(Boolean).join(" · ")}</p>
        {row.improvementNotes ? <p className="mf-comment">“{row.improvementNotes}”</p> : null}
      </div>
      <div className="mf-side">
        <Tag look={look}>{look.label}</Tag>
        <Link href={`/maintenance/work-orders/${row.workOrderId}`} className={button} aria-label={`${mood === "bad" ? "Follow up" : "View job"}: ${title}`}>{label}</Link>
      </div>
    </li>
  );
}
