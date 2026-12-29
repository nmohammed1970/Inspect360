import { DATE_TIME, SHORT_DATE } from "@/lib/dates";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { apiRequest } from "@/lib/queryClient";
import { LiveFlow, type LiveFlowStage } from "./LiveFlow";
import { IvyCharacter } from "./IvyCharacter";
import { Download } from "lucide-react";

type Pulse = {
  property?: { id: string; name?: string; address?: string };
  lastUpdated?: string;
  occupancy?: { activeTenancies?: number; totalAssignments?: number };
  summary?: {
    inspections?: number;
    openMaintenance?: number;
    complianceDocuments?: number;
    expiredCompliance?: number;
    activeCases?: number;
    pendingDecisions?: number;
  };
  unknownOrMissing?: string[];
  rent?: { available?: boolean; note?: string; openArrearsHint?: string | null };
  deadlines?: Array<{ label: string; dueAt: string; status?: string; href?: string }>;
  recentActivity?: Array<{ at?: string | null; label: string; href?: string }>;
  activeFlows?: Array<{
    caseId: string;
    title: string;
    stages: Array<{ key: string; label: string; status: string; href?: string }>;
  }>;
  evidence?: Array<{ label: string; href?: string }>;
  maintenance?: Array<{ priority?: string }>;
};

export function PropertyPulsePanel({ propertyId }: { propertyId: string }) {
  const { data: status } = useQuery<{ enabled: boolean }>({
    queryKey: ["/api/ivy/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/status")).json(),
    retry: false,
  });

  const { data: pulse, isLoading, error } = useQuery<Pulse>({
    queryKey: ["/api/ivy/properties", propertyId, "pulse"],
    queryFn: async () =>
      (await apiRequest("GET", `/api/ivy/properties/${propertyId}/pulse`)).json(),
    enabled: !!status?.enabled && !!propertyId,
    retry: false,
  });

  if (!status?.enabled) return null;

  const urgentCount = (pulse?.maintenance || []).filter((m) => m.priority === "urgent").length;

  const downloadHandover = async (format: "json" | "csv" | "pdf" = "json") => {
    if (format === "csv") {
      window.open(`/api/ivy/properties/${propertyId}/handover.csv`, "_blank");
      return;
    }
    if (format === "pdf") {
      window.open(`/api/ivy/properties/${propertyId}/handover.pdf`, "_blank");
      return;
    }
    const res = await apiRequest("GET", `/api/ivy/properties/${propertyId}/handover`);
    const data = await res.json();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ivy-handover-${propertyId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Card data-testid="ivy-property-pulse" className="border-teal-500/20">
      <CardHeader className="flex flex-col items-start justify-between gap-3 space-y-0 sm:flex-row">
        <div className="flex items-start gap-3">
          <IvyCharacter state={urgentCount > 0 || (pulse?.summary?.expiredCompliance || 0) > 0 ? "urgent" : "idle"} size="md" />
          <div>
            <CardTitle className="text-base">Property Pulse</CardTitle>
            <CardDescription>
              Evidence-backed snapshot
              {pulse?.lastUpdated ? ` · ${new Date(pulse.lastUpdated).toLocaleString("en-GB", DATE_TIME)}` : ""}
            </CardDescription>
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="outline" onClick={() => void downloadHandover("json")}>
            <Download className="h-4 w-4 mr-1" />
            JSON
          </Button>
          <Button size="sm" variant="outline" onClick={() => void downloadHandover("csv")}>
            CSV
          </Button>
          <Button size="sm" variant="outline" onClick={() => void downloadHandover("pdf")}>
            PDF
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading pulse…</p>
        ) : error ? (
          <p className="text-sm text-muted-foreground">Pulse unavailable for this property.</p>
        ) : pulse ? (
          <>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-sm">
              <div className="rounded border p-2">
                <p className="text-xs text-muted-foreground">Occupancy</p>
                <p className="font-medium">
                  {pulse.occupancy?.activeTenancies ?? 0} active / {pulse.occupancy?.totalAssignments ?? 0}
                </p>
              </div>
              <div className="rounded border p-2">
                <p className="text-xs text-muted-foreground">Compliance</p>
                <p className="font-medium">
                  {pulse.summary?.expiredCompliance ?? 0} expired · {pulse.summary?.complianceDocuments ?? 0} docs
                </p>
              </div>
              <div className="rounded border p-2">
                <p className="text-xs text-muted-foreground">Inspections</p>
                <p className="font-medium">{pulse.summary?.inspections ?? 0} on record</p>
              </div>
              <div className="rounded border p-2">
                <p className="text-xs text-muted-foreground">Maintenance</p>
                <p className="font-medium">{pulse.summary?.openMaintenance ?? 0} open · {urgentCount} urgent</p>
              </div>
            </div>

            {pulse.rent ? (
              <div className="rounded border border-amber-200/80 bg-amber-50/40 p-2 text-sm">
                <p className="text-xs font-medium text-muted-foreground">Rent</p>
                <p className="font-medium">{pulse.rent.note}</p>
                {pulse.rent.openArrearsHint ? (
                  <p className="text-xs text-amber-900 mt-1">{pulse.rent.openArrearsHint}</p>
                ) : null}
              </div>
            ) : null}

            {(pulse.deadlines || []).length > 0 ? (
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Deadlines</p>
                <ul className="text-xs space-y-1">
                  {(pulse.deadlines || []).slice(0, 6).map((d) => (
                    <li key={`${d.label}-${d.dueAt}`} className="flex justify-between gap-2">
                      <span className="truncate">
                        {d.href ? (
                          <Link href={d.href} className="hover:underline">
                            {d.label}
                          </Link>
                        ) : (
                          d.label
                        )}
                      </span>
                      <span className="text-muted-foreground shrink-0">
                        {new Date(d.dueAt).toLocaleDateString("en-GB", SHORT_DATE)}
                        {d.status === "overdue" ? " · overdue" : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {(pulse.recentActivity || []).length > 0 ? (
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Recent activity</p>
                <ul className="text-xs text-muted-foreground space-y-1">
                  {(pulse.recentActivity || []).slice(0, 5).map((a) => (
                    <li key={`${a.label}-${a.at}`}>
                      {a.href ? (
                        <Link href={a.href} className="hover:underline text-foreground">
                          {a.label.replace(/_/g, " ")}
                        </Link>
                      ) : (
                        a.label.replace(/_/g, " ")
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {(pulse.activeFlows || []).slice(0, 2).map((flow) => (
              <div key={flow.caseId} className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">{flow.title}</p>
                  <Link href={`/ivy?case=${flow.caseId}`} className="text-xs text-primary hover:underline">
                    Open in IVY
                  </Link>
                </div>
                <LiveFlow
                  stages={(flow.stages || []).map(
                    (s): LiveFlowStage => ({
                      key: s.key,
                      label: s.label,
                      status: (s.status as LiveFlowStage["status"]) || "pending",
                      route: s.href,
                    }),
                  )}
                />
              </div>
            ))}

            {pulse.unknownOrMissing && pulse.unknownOrMissing.length > 0 ? (
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Missing data (called out, not scored)</p>
                <div className="flex flex-wrap gap-1">
                  {pulse.unknownOrMissing.map((g) => (
                    <Badge key={g} variant="outline">{g}</Badge>
                  ))}
                </div>
              </div>
            ) : null}

            {pulse.evidence && pulse.evidence.length > 0 ? (
              <ul className="text-xs text-muted-foreground space-y-1">
                {pulse.evidence.slice(0, 6).map((e) => (
                  <li key={e.label}>
                    {e.href ? (
                      <Link href={e.href} className="hover:underline text-foreground">
                        {e.label}
                      </Link>
                    ) : (
                      e.label
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
