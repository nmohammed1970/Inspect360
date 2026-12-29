import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { MotionLift, surfaceClass } from "@/components/surface";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TryComparisonAgain } from "@/components/TryAgain";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FileText, ArrowRight, User, Building2, Calendar, Plus, Loader2, GitCompare, CheckCircle2, Clock3 } from "lucide-react";
import { format } from "date-fns";
import { Link } from "wouter";
import { ContextualLink } from "@/navigation";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { pagePad } from "@/lib/responsive";
import { PageHeader } from "@/components/PageHeader";
import { StatusBadge } from "@/components/StatusBadge";
import { comparisonReportStatusTone } from "@shared/statusPriorityStyles";
import { formatEnumLabel } from "@shared/inspectionLabels";

const STATUS_ACCENT: Record<string, string> = {
  draft: "bg-slate-400",
  under_review: "bg-sky-500",
  awaiting_signatures: "bg-amber-500",
  signed: "bg-emerald-500",
  filed: "bg-teal-600",
};

interface ComparisonReport {
  aiAnalysisJson?: { failed?: boolean; summary?: string } | null;
  id: string;
  propertyId: string;
  tenantId: string;
  checkInInspectionId: string;
  checkOutInspectionId: string;
  status: "draft" | "under_review" | "awaiting_signatures" | "signed" | "filed";
  totalEstimatedCost: string;
  operatorSignature: string | null;
  tenantSignature: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ComparisonReportItem {
  id: string;
  comparisonReportId: string;
  aiComparisonJson: any;
  checkInPhotos?: string[];
  checkOutPhotos?: string[];
  status: string;
}

const statusConfig: Record<string, { label: string }> = {
  draft: { label: "Draft" },
  under_review: { label: "Under Review" },
  awaiting_signatures: { label: "Awaiting Signatures" },
  signed: { label: "Signed" },
  filed: { label: "Filed" },
};

export default function ComparisonReports() {
  const { toast } = useToast();
  const { user } = useAuth();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedPropertyId, setSelectedPropertyId] = useState("");
  const [selectedCheckInId, setSelectedCheckInId] = useState("");
  const [selectedCheckOutId, setSelectedCheckOutId] = useState("");
  const [isReportComplete, setIsReportComplete] = useState(false);

  const handleDialogOpenChange = (open: boolean) => {
    setIsDialogOpen(open);
    if (open) {
      queryClient.invalidateQueries({ queryKey: ["/api/inspections/my"] });
    }
  };

  const { data: reports = [], isLoading } = useQuery<ComparisonReport[]>({
    queryKey: ["/api/comparison-reports"],
  });

  const { data: properties = [] } = useQuery<any[]>({
    queryKey: ["/api/properties"],
  });

  // Fetch all inspections
  const { data: allInspections = [] } = useQuery<any[]>({
    queryKey: ["/api/inspections/my"],
  });

  // Filter inspections by selected property and type
  const checkInInspections = allInspections.filter(
    (i) => i.propertyId === selectedPropertyId && i.type === "check_in" && i.status === "completed"
  );
  
  const checkOutInspections = allInspections.filter(
    (i) => i.propertyId === selectedPropertyId && i.type === "check_out" && i.status === "completed"
  );

  const generateReportMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/comparison-reports", {
        propertyId: selectedPropertyId,
        checkInInspectionId: selectedCheckInId,
        checkOutInspectionId: selectedCheckOutId,
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/comparison-reports"] });
      // Invalidate organization query to update credit balance on dashboard and billing pages
      if (user?.organizationId) {
        queryClient.invalidateQueries({ queryKey: [`/api/organizations/${user.organizationId}`] });
      }
      setIsDialogOpen(false);
      setSelectedPropertyId("");
      setSelectedCheckInId("");
      setSelectedCheckOutId("");
      setIsReportComplete(true);
    },
    onError: (error: any) => {
      setIsReportComplete(false);
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to generate comparison report",
      });
    },
  });

  const getPropertyName = (propertyId: string) => {
    const property = properties.find(p => p.id === propertyId);
    return property?.name || "Unknown Property";
  };

  // Component to calculate and display progress for a report
  const ReportProgress = ({ reportId }: { reportId: string }) => {
    const { data: reportData, error } = useQuery<{ items: ComparisonReportItem[] }>({
      queryKey: ["/api/comparison-reports", reportId],
      enabled: !!reportId,
      refetchInterval: 5000, // Poll every 5 seconds to update progress
      select: (data: any) => {
        // Process items similar to ComparisonReportDetail
        const items = (data.items || []).map((item: any) => {
          const aiAnalysis = item.aiComparisonJson || {};
          return {
            ...item,
            checkInPhotos: aiAnalysis.checkInPhotos || [],
            checkOutPhotos: aiAnalysis.checkOutPhotos || [],
            aiComparisonJson: item.aiComparisonJson || {},
          };
        });
        return { items };
      },
      retry: 1,
    });

    const items = reportData?.items || [];

    // Show error state if query failed
    if (error) {
      return (
        <div className="space-y-2 rounded-xl border border-border/60 bg-muted/30 px-3 py-2.5">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Unable to load progress</span>
            <span>-</span>
          </div>
          <Progress value={0} className="h-2" />
        </div>
      );
    }

    if (!items || items.length === 0) {
      return (
        <div className="space-y-2 rounded-xl border border-border/60 bg-muted/30 px-3 py-2.5">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Initializing...</span>
            <span className="font-semibold text-foreground">0%</span>
          </div>
          <Progress value={0} className="h-2" />
        </div>
      );
    }

    // Calculate progress - only count items with photos that have been compared
    // Filter to items that have photos first
    const itemsWithPhotos = items.filter(item => {
      const checkInPhotos = item.checkInPhotos || [];
      const checkOutPhotos = item.checkOutPhotos || [];
      return checkInPhotos.length > 0 || checkOutPhotos.length > 0;
    });
    
    const totalItems = itemsWithPhotos.length;
    
    // Only count items with photos that have completed AI comparison (excluding notes_comparison)
    const itemsWithComparison = itemsWithPhotos.filter(item => {
      // Check for aiSummary (separate column) - this is a strong indicator
      if (item.aiSummary && typeof item.aiSummary === 'string' && item.aiSummary.trim().length > 0) {
        return true;
      }
      
      // Check for aiComparisonJson with various possible fields (but NOT notes_comparison)
      const aiJson = item.aiComparisonJson;
      if (aiJson && typeof aiJson === 'object' && aiJson !== null) {
        // Check for common AI comparison fields (excluding notes_comparison)
        if (aiJson.summary || aiJson.differences || aiJson.analysis || 
            aiJson.damage_assessment || aiJson.cost_estimate || aiJson.liability_recommendation) {
          return true;
        }
        
        // Check if it has photos arrays AND other meaningful content (indicates processing)
        const hasPhotos = (Array.isArray(aiJson.checkInPhotos) && aiJson.checkInPhotos.length > 0) ||
                         (Array.isArray(aiJson.checkOutPhotos) && aiJson.checkOutPhotos.length > 0);
        if (hasPhotos) {
          // If it has photos, check if there's any other meaningful content (excluding notes)
          const otherKeys = Object.keys(aiJson).filter(k => 
            k !== 'checkInPhotos' && k !== 'checkOutPhotos' && 
            k !== 'checkInNote' && k !== 'checkOutNote' && k !== 'notes_comparison' &&
            aiJson[k] !== null && aiJson[k] !== undefined
          );
          // If there are other keys beyond photos and notes, it's been processed
          if (otherKeys.length > 0) {
            return true;
          }
        }
        
        // Check if it has any meaningful string content in analysis fields (excluding notes_comparison)
        const stringFields = ['summary', 'differences', 'analysis', 'damage_assessment', 'liability_recommendation'];
        const hasStringContent = stringFields.some(field => {
          const value = aiJson[field];
          return value && typeof value === 'string' && value.trim().length > 0;
        });
        if (hasStringContent) {
          return true;
        }
      }
      
      // Also check if estimatedCost or finalCost is set (indicates processing completed)
      if (item.estimatedCost && !isNaN(parseFloat(item.estimatedCost))) {
        return true;
      }
      if (item.finalCost && !isNaN(parseFloat(item.finalCost))) {
        return true;
      }
      
      return false;
    }).length;

    // Progress is based on items with completed AI comparison
    const progress = totalItems > 0 ? Math.round((itemsWithComparison / totalItems) * 100) : 0;
    
    // Status message
    let statusMessage = "Processing...";
    if (progress === 100) {
      statusMessage = "All comparisons complete";
    } else if (progress > 0) {
      statusMessage = `${itemsWithComparison} of ${totalItems} items compared`;
    } else {
      statusMessage = "Starting analysis...";
    }

    return (
      <div className="space-y-2 rounded-xl border border-border/60 bg-muted/30 px-3 py-2.5">
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="text-muted-foreground">{statusMessage}</span>
          <span className="font-semibold tabular-nums text-foreground">{progress}%</span>
        </div>
        <Progress value={progress} className="h-2" />
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
          <span>{totalItems} items with photos</span>
          <span className="text-border">•</span>
          <span>{itemsWithComparison} comparisons done</span>
        </div>
      </div>
    );
  };

  return (
    <div className={cn("container mx-auto min-w-0 space-y-4 md:space-y-6", pagePad)} data-testid="page-comparison-reports">
      <PageHeader
        icon={GitCompare}
        title={<span data-testid="heading-comparison-reports">Comparison Reports</span>}
        description="AI-powered check-in vs check-out analysis with cost estimation and signatures"
        actions={
          <Link href="/comparisons/new">
            <Button className="w-full sm:w-auto shrink-0" data-testid="button-generate-report">
              <Plus className="w-4 h-4 mr-2" />
              Generate Report
            </Button>
          </Link>
        }
      />

      {/* Loading Dialog for Report Generation */}
      <Dialog 
        open={generateReportMutation.isPending || isReportComplete} 
        onOpenChange={(open) => {
          if (!open && !generateReportMutation.isPending) {
            setIsReportComplete(false);
          }
        }}
      >
        <DialogContent 
          className="max-w-md" 
          onInteractOutside={(e) => {
            if (generateReportMutation.isPending) {
              e.preventDefault();
            }
          }}
        >
          <DialogHeader>
            {generateReportMutation.isPending ? (
              <>
                <DialogTitle className="flex items-center gap-3">
                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                  Generating Report
                </DialogTitle>
                <DialogDescription className="pt-2">
                  Please wait while your report is in progress...
                </DialogDescription>
              </>
            ) : (
              <>
                <DialogTitle>Report Generated</DialogTitle>
                <DialogDescription className="pt-2">
                  Your comparison report has been generated successfully. AI analysis is processing...
                </DialogDescription>
              </>
            )}
          </DialogHeader>
          {!generateReportMutation.isPending && (
            <div className="flex justify-end pt-4">
              <Button onClick={() => setIsReportComplete(false)}>
                OK
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {isLoading ? (
        <div className="grid gap-4">
          {[1, 2, 3].map((i) => (
            <Card key={i}>
              <CardContent className="p-6">
                <div className="space-y-3">
                  <Skeleton className="h-6 w-1/3" />
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-4 w-1/2" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : reports.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <FileText className="w-16 h-16 text-muted-foreground/50 mb-4" />
            <h3 className="text-xl font-semibold mb-2">No Comparison Reports</h3>
            <p className="text-muted-foreground text-center max-w-md mb-4">
              Generate comparison reports to analyze check-in vs check-out inspections with AI-powered cost estimation.
            </p>
            <Button onClick={() => setIsDialogOpen(true)} data-testid="button-generate-first">
              <Plus className="w-4 h-4 mr-2" />
              Generate Your First Report
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {reports.map((report) => {
            const statusInfo = statusConfig[report.status];
            const totalCost = parseFloat(report.totalEstimatedCost) || 0;
            const accent = STATUS_ACCENT[report.status] || "bg-primary";

            return (
              <MotionLift key={report.id} intensity="entity">
                <Card
                  className={cn(
                    "relative overflow-hidden",
                    surfaceClass.entity,
                  )}
                  data-testid={`card-report-${report.id}`}
                >
                  <div className={cn("absolute inset-y-0 left-0 w-1", accent)} aria-hidden />
                  <CardContent className="p-4 pl-5 md:p-5 md:pl-6">
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-stretch lg:justify-between">
                      <div className="min-w-0 flex-1 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge
                              tone={comparisonReportStatusTone(report.status)}
                              appearance="solid"
                              className="text-xs"
                            >
                              {statusInfo?.label || formatEnumLabel(report.status)}
                            </StatusBadge>
                            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                              <Calendar className="h-3.5 w-3.5 shrink-0" />
                              {format(new Date(report.createdAt), "d MMM yyyy")}
                            </span>
                          </div>
                          <ContextualLink
                            href={`/comparisons/${report.id}`}
                            fromLabel="Comparisons"
                            className="hidden sm:inline-flex"
                          >
                            <Button
                              variant="outline"
                              size="sm"
                              data-testid={`button-view-${report.id}`}
                              className="rounded-button"
                            >
                              View Details
                              <ArrowRight className="ml-2 h-4 w-4" />
                            </Button>
                          </ContextualLink>
                        </div>

                        <div className="flex items-start gap-3">
                          <div className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/15">
                            <Building2 className="h-5 w-5" strokeWidth={1.75} />
                          </div>
                          <div className="min-w-0 space-y-1">
                            <h3 className="truncate text-base font-semibold tracking-tight text-foreground md:text-lg">
                              {getPropertyName(report.propertyId)}
                            </h3>
                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                              <span className="text-xl font-bold tabular-nums tracking-tight text-foreground md:text-2xl">
                                £{totalCost.toFixed(2)}
                              </span>
                              <span className="text-xs text-muted-foreground md:text-sm">
                                total cost after depreciation
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="grid gap-2 sm:grid-cols-2">
                          <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-muted/25 px-3 py-2">
                            <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            <span className="text-xs text-muted-foreground">Operator</span>
                            {report.operatorSignature ? (
                              <Badge
                                variant="outline"
                                className="ml-auto gap-1 border-emerald-600/25 bg-emerald-600/10 text-xs text-emerald-800"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Signed
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className="ml-auto gap-1 border-sky-500/25 bg-sky-500/10 text-xs text-sky-900"
                              >
                                <Clock3 className="h-3 w-3" />
                                Pending
                              </Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-muted/25 px-3 py-2">
                            <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            <span className="text-xs text-muted-foreground">Tenant</span>
                            {report.tenantSignature ? (
                              <Badge
                                variant="outline"
                                className="ml-auto gap-1 border-emerald-600/25 bg-emerald-600/10 text-xs text-emerald-800"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Signed
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className="ml-auto gap-1 border-sky-500/25 bg-sky-500/10 text-xs text-sky-900"
                              >
                                <Clock3 className="h-3 w-3" />
                                Pending
                              </Badge>
                            )}
                          </div>
                        </div>

                        {report.aiAnalysisJson?.failed ? (
                          <div className="space-y-2">
                            <p className="text-sm text-destructive">{report.aiAnalysisJson.summary}</p>
                            <TryComparisonAgain reportId={report.id} />
                          </div>
                        ) : (
                          <ReportProgress reportId={report.id} />
                        )}

                        <ContextualLink
                          href={`/comparisons/${report.id}`}
                          fromLabel="Comparisons"
                          className="block sm:hidden"
                        >
                          <Button
                            variant="outline"
                            size="sm"
                            className="w-full rounded-button"
                            data-testid={`button-view-mobile-${report.id}`}
                          >
                            View Details
                            <ArrowRight className="ml-2 h-4 w-4" />
                          </Button>
                        </ContextualLink>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </MotionLift>
            );
          })}
        </div>
      )}
    </div>
  );
}
