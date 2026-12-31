import { useQuery } from "@tanstack/react-query";
import { ContextualLink } from "@/navigation";
import { Button } from "@/components/ui/button";
import { Calendar, ClipboardCheck, ClipboardList, List, MapPin, Clock } from "lucide-react";
import { useLocale } from "@/contexts/LocaleContext";
import { useState } from "react";
import { LIST_PAGE_SIZE, ListPagination } from "@/components/ListPagination";
import { formatInspectionStatus, formatInspectionType } from "@shared/inspectionLabels";
import {
  TenantBand,
  TenantEmpty,
  TenantFilterTiles,
  TenantFlow,
  TenantLoading,
  TenantPage,
  TenantPageHeader,
} from "@/components/tenant/tenantUi";

export default function TenantInspections() {
  const locale = useLocale();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("all");

  const inspectionsQuery = useQuery<{
    items: any[];
    total: number;
  }>({
    queryKey: ["/api/inspections/my", "page", page],
    staleTime: 0,
    placeholderData: (previous) => previous,
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(LIST_PAGE_SIZE),
      });
      const res = await fetch(`/api/inspections/my?${params}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load inspections");
      return res.json();
    },
  });
  const inspections = inspectionsQuery.data?.items ?? [];
  const inspectionTotal = inspectionsQuery.data?.total ?? 0;

  const counts = {
    all: inspections.length,
    todo: inspections.filter((i) => i.status === "scheduled").length,
    progress: inspections.filter((i) => i.status === "in_progress").length,
    done: inspections.filter((i) => i.status === "completed").length,
  };

  const visible = inspections
    .filter((i) => {
      if (filter === "todo") return i.status === "scheduled";
      if (filter === "progress") return i.status === "in_progress";
      if (filter === "done") return i.status === "completed";
      return true;
    })
    .slice()
    .sort((a, b) => {
      const ad = a.scheduledDate ? new Date(a.scheduledDate).getTime() : Number.MAX_SAFE_INTEGER;
      const bd = b.scheduledDate ? new Date(b.scheduledDate).getTime() : Number.MAX_SAFE_INTEGER;
      return ad - bd;
    });

  if (inspectionsQuery.isLoading) {
    return <TenantLoading variant="list" onRetry={() => inspectionsQuery.refetch()} />;
  }

  return (
    <TenantPage>
      <TenantPageHeader
        title="My Inspections"
        icon={<ClipboardCheck className="h-5 w-5" />}
        subtitle="Inspections assigned to you to complete"
        testId="text-tenant-inspections-title"
      />

      <TenantBand
        icon={<ClipboardCheck className="h-5 w-5" />}
        title="Assigned inspections"
        subtitle="Complete these for your property manager"
        tone="purple"
      >
        <TenantFilterTiles
          value={filter}
          onChange={setFilter}
          tiles={[
            { id: "all", label: "All", sub: "Assigned to you", count: counts.all, icon: <List className="h-4 w-4" />, tone: "navy" },
            { id: "todo", label: "To do", sub: "Not started yet", count: counts.todo, icon: <Clock className="h-4 w-4" />, tone: "pink", countColor: counts.todo ? "#C42127" : undefined },
            { id: "progress", label: "In progress", sub: "Started, not submitted", count: counts.progress, icon: <ClipboardList className="h-4 w-4" />, tone: "navy" },
            { id: "done", label: "Completed", sub: "Submitted to your manager", count: counts.done, icon: <ClipboardCheck className="h-4 w-4" />, tone: "green", countColor: "#1F6B3A" },
          ]}
        />
        <div className="tp-card">
          <div className="tp-card-head">
            <div className="tp-card-icon tone-purple">
              <ClipboardList className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="tp-card-title">
                {filter === "todo"
                  ? "To do"
                  : filter === "progress"
                    ? "In progress"
                    : filter === "done"
                      ? "Completed"
                      : "All inspections"}
              </p>
              <p className="tp-subtitle">Soonest due first</p>
            </div>
            <span className="tp-pill tp-pill-purple">
              {visible.length} inspection{visible.length === 1 ? "" : "s"}
            </span>
          </div>
          {visible.length === 0 ? (
            <TenantEmpty
              icon={<ClipboardList className="h-5 w-5" />}
              title="No inspections assigned"
              description="When your property manager assigns an inspection to you, it will appear here."
            >
              <TenantFlow
                steps={[
                  { title: "You get a notification", detail: "When one is assigned" },
                  { title: "Go room by room", detail: "Add photos and notes as you go" },
                  { title: "Submit it", detail: "Your property manager reviews it" },
                ]}
              />
            </TenantEmpty>
          ) : (
            <div className="tp-table tp-insp-table">
              <div className="tp-insp-row is-head">
                <span>Inspection</span>
                <span className="cdue">Due</span>
                <span className="cstat">Status</span>
                <span className="cact tp-money">Action</span>
              </div>
              {visible.map((inspection) => {
                const locationName = inspection.property?.name || inspection.block?.name || "Property";
                const address = inspection.property?.address || inspection.block?.address || "";
                const typeLabel = inspection.templateName || formatInspectionType(inspection.type);
                const primary = inspection.status === "scheduled" || inspection.status === "in_progress";
                const tone =
                  inspection.status === "completed"
                    ? { bg: "#E6F6EC", fg: "#1F6B3A" }
                    : inspection.status === "in_progress"
                      ? { bg: "#CFF4F1", fg: "#025E59" }
                      : { bg: "#FCDDDF", fg: "#A81E24" };
                return (
                  <div key={inspection.id} className="tp-insp-row" data-testid={`card-tenant-inspection-${inspection.id}`}>
                    <div className="tp-charge">
                      <div className="tp-charge-icon" style={{ background: tone.bg, color: tone.fg }}>
                        <ClipboardCheck className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">{locationName}</p>
                        <p className="tp-subtitle flex items-center gap-1">
                          <MapPin className="h-3 w-3" />
                          {address || typeLabel}
                        </p>
                      </div>
                    </div>
                    <div className="cdue text-sm" style={{ color: "#4B5D75" }}>
                      <Calendar className="mr-1 inline h-4 w-4" />
                      {inspection.scheduledDate
                        ? locale.formatDate(new Date(inspection.scheduledDate))
                        : "Not scheduled"}
                    </div>
                    <div className="cstat">
                      <span className="tp-pill" style={{ background: tone.bg, color: tone.fg }}>
                        {formatInspectionStatus(inspection.status)}
                      </span>
                    </div>
                    <div className="cact">
                      <Button asChild variant={primary ? "default" : "outline"} size="sm">
                        <ContextualLink
                          href={`/tenant/inspections/${inspection.id}/capture`}
                          fromLabel="Inspections"
                          data-testid={
                            primary
                              ? `button-start-inspection-${inspection.id}`
                              : `button-view-inspection-${inspection.id}`
                          }
                        >
                          {inspection.status === "in_progress"
                            ? "Continue"
                            : inspection.status === "completed"
                              ? "View"
                              : "Start"}
                        </ContextualLink>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <ListPagination
          page={page}
          pageSize={LIST_PAGE_SIZE}
          total={inspectionTotal}
          isFetching={inspectionsQuery.isFetching}
          onPageChange={setPage}
          noun="inspections"
        />
      </TenantBand>
    </TenantPage>
  );
}
