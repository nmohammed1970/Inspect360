import { PreviewableImage } from "@/components/ImagePreview";
import { useState, useRef, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, Link } from "wouter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { PdfActionButton } from "@/components/PdfActionButton";
import { Badge } from "@/components/ui/badge";
import { TryComparisonAgain } from "@/components/TryAgain";
import { COMPARISON_IN_PROGRESS } from "@shared/interruptedWork";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import SignatureCanvas from "react-signature-canvas";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  FileText,
  ArrowLeft,
  MessageSquare,
  Pen,
  TrendingDown,
  Calculator,
  Image as ImageIcon,
  AlertCircle,
  Check,
  User,
  Send,
  Save,
  Lock,
  Eye,
  EyeOff,
  Settings,
  CheckCircle,
  Download,
  Loader2,
  Mail,
  Paperclip,
  Trash2
} from "lucide-react";
import { DeleteConfirmDialog } from "@/components/DeleteConfirmDialog";
import { StatusBadge } from "@/components/StatusBadge";
import { comparisonReportStatusTone } from "@shared/statusPriorityStyles";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { format } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { apiRequest, queryClient, tooManyRequests, throwIfResNotOk } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";
import { useLocale } from "@/contexts/LocaleContext";
import { pagePad } from "@/lib/responsive";
import { cn } from "@/lib/utils";
import type { Organization } from "@shared/schema";
import {
  AI_LABEL,
  LIABILITY_LABELS,
  NO_CHECK_IN_PHOTOS,
  NOT_DECIDED,
  lacksCheckInPhotos,
  liabilityLabel,
  liabilityTotals,
} from "@shared/comparisonLiability";
import { ComparisonShareCard } from "@/components/ComparisonShareCard";

const conditionScoreMap: Record<string, number> = {
  "Excellent": 5,
  "New": 5,
  "Excellent/New": 5,
  "Good": 4,
  "Fair": 3,
  "Poor": 2,
  "Very Poor": 1,
};

function getScore(value: string | undefined | null): number | null {
  if (!value) return null;
  return conditionScoreMap[value] ?? null;
}

const UUID_PATTERN =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Human label for section/field keys — strips UUIDs and noisy prefixes. */
function formatIdentifierLabel(value: string | null | undefined): string {
  if (!value) return "";

  const cleaned = value
    .replace(UUID_PATTERN, " ")
    .replace(/\b(section|field|checkout|check[\s-]?out|check[\s-]?in)\b/gi, " ")
    .replace(/[_/.\-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "Item";

  return cleaned
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

interface ConditionAlert {
  sectionLabel: string;
  itemLabel: string;
  field: "condition" | "cleanliness";
  checkInScore: number;
  checkOutScore: number;
  percentageDrop: number;
}

type GroupedConditionAlert = {
  sectionLabel: string;
  itemLabel: string;
  changes: Array<{
    field: "condition" | "cleanliness";
    checkInScore: number;
    checkOutScore: number;
    percentageDrop: number;
  }>;
};

interface ComparisonReport {
  id: string;
  propertyId: string;
  tenantId: string;
  status: string;
  totalEstimatedCost: string;
  aiAnalysisJson: any;
  operatorSignature: string | null;
  operatorSignedAt: string | null;
  tenantSignature: string | null;
  tenantSignedAt: string | null;
  sharedWithTenantAt?: string | null;
  createdAt: string;
  items: ComparisonReportItem[];
}

interface ComparisonReportItem {
  id: string;
  comparisonReportId: string;
  sectionRef: string;
  fieldKey: string;
  itemRef: string | null;
  aiComparisonJson: any;
  aiSummary: string | null;
  estimatedCost: string;
  depreciation: string;
  finalCost: string;
  liabilityDecision: string | null;
  status: string;
  checkInEntryId: string | null;
  checkOutEntryId: string;
  checkInPhotos?: string[];
  checkOutPhotos?: string[];
}

interface Comment {
  id: string;
  userId: string;
  authorName: string;
  authorRole: string;
  content: string;
  isInternal: boolean;
  createdAt: string;
}

const statusConfig: Record<string, { label: string }> = {
  draft: { label: "Draft" },
  under_review: { label: "Under Review" },
  awaiting_signatures: { label: "Awaiting Signatures" },
  signed: { label: "Signed" },
  filed: { label: "Filed" },
};

const itemStatusOptions = [
  { value: "pending", label: "Pending Review" },
  { value: "reviewed", label: "Reviewed" },
  { value: "disputed", label: "Disputed" },
  { value: "resolved", label: "Resolved" },
  { value: "waived", label: "Waived" },
];

const liabilityOptions = Object.entries(LIABILITY_LABELS).map(([value, label]) => ({ value, label }));

const reportStatusOptions = [
  { value: "draft", label: "Draft" },
  { value: "under_review", label: "Under Review" },
  { value: "awaiting_signatures", label: "Awaiting Signatures" },
  { value: "filed", label: "Filed" },
];

export default function ComparisonReportDetail() {
  const { id } = useParams();
  const { toast } = useToast();
  const { user } = useAuth();
  const locale = useLocale();
  const { tenanciesEnabled } = useCompanyModules();
  const [commentText, setCommentText] = useState("");
  const [isInternalComment, setIsInternalComment] = useState(false);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const signaturePadRef = useRef<SignatureCanvas>(null);
  const [editingItem, setEditingItem] = useState<string | null>(null);
  const [itemEdits, setItemEdits] = useState<Record<string, any>>({});
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [isSendingToFinance, setIsSendingToFinance] = useState(false);
  const [includeAttachmentForFinance, setIncludeAttachmentForFinance] = useState(true);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  // Download comparison report as PDF
  const handleDownloadPdf = async () => {
    if (!id) return;

    setIsDownloadingPdf(true);
    try {
      const response = await fetch(`/api/comparison-reports/${id}/pdf`, {
        credentials: 'include',
      });

      await throwIfResNotOk(response);

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `comparison-report-${id}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);

      toast({
        title: "PDF Downloaded",
        description: "Your comparison report has been downloaded successfully.",
      });
    } catch (error) {
      console.error('Error downloading PDF:', error);
      toast({
        variant: "destructive",
        title: "Download Failed",
        description: tooManyRequests(error) ?? "Failed to download the comparison report PDF. Please try again.",
      });
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  // Send comparison report to finance department
  const handleSendToFinance = async () => {
    if (!id) return;

    setIsSendingToFinance(true);
    try {
      const response = await apiRequest("POST", `/api/comparison-reports/${id}/send-to-finance`, {
        includePdf: includeAttachmentForFinance,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Failed to send report');
      }

      toast({
        title: "Sent to Finance",
        description: data.message || "The liability summary has been sent to your finance department.",
      });
    } catch (error: any) {
      console.error('Error sending to finance:', error);
      toast({
        variant: "destructive",
        title: "Send Failed",
        description: error.message || "Failed to send the report to finance. Please try again.",
      });
    } finally {
      setIsSendingToFinance(false);
    }
  };

  const { data: report, isLoading } = useQuery<ComparisonReport>({
    queryKey: ["/api/comparison-reports", id],
    enabled: !!id,
    refetchInterval: (query) =>
      query.state.data?.aiAnalysisJson?.summary === COMPARISON_IN_PROGRESS ? 5000 : false,
    select: (data) => {
      const items = data.items.map(item => {
        const aiAnalysis = item.aiComparisonJson || {};
        return {
          ...item,
          checkInPhotos: aiAnalysis.checkInPhotos || [],
          checkOutPhotos: aiAnalysis.checkOutPhotos || [],
          // Ensure aiComparisonJson is preserved
          aiComparisonJson: item.aiComparisonJson || {},
        };
      });
      return { ...data, items };
    },
  });

  const { data: comments = [] } = useQuery<Comment[]>({
    queryKey: ["/api/comparison-reports", id, "comments"],
    enabled: !!id,
  });

  // Fetch organization settings for comparison alert threshold
  const { data: organization } = useQuery<Organization>({
    queryKey: ["/api/organizations", user?.organizationId],
    enabled: !!user?.organizationId,
  });

  const alertThreshold = organization?.comparisonAlertThreshold ?? 20;

  const conditionAlerts: ConditionAlert[] = useMemo(() => {
    if (!report?.items) return [];
    const alerts: ConditionAlert[] = [];

    for (const item of report.items) {
      const aiAnalysis = item.aiComparisonJson || {};
      const sectionLabel = formatIdentifierLabel(item.sectionRef);
      const itemLabel = formatIdentifierLabel(
        [item.fieldKey, item.itemRef].filter(Boolean).join(" "),
      );

      if (aiAnalysis.checkInCondition && aiAnalysis.checkOutCondition) {
        const checkInScore = getScore(aiAnalysis.checkInCondition);
        const checkOutScore = getScore(aiAnalysis.checkOutCondition);
        if (checkInScore !== null && checkOutScore !== null && checkInScore > 0) {
          const percentageDrop = ((checkInScore - checkOutScore) / checkInScore) * 100;
          if (percentageDrop >= alertThreshold) {
            alerts.push({
              sectionLabel,
              itemLabel,
              field: "condition",
              checkInScore,
              checkOutScore,
              percentageDrop: Math.round(percentageDrop),
            });
          }
        }
      }

      if (aiAnalysis.checkInCleanliness && aiAnalysis.checkOutCleanliness) {
        const checkInScore = getScore(aiAnalysis.checkInCleanliness);
        const checkOutScore = getScore(aiAnalysis.checkOutCleanliness);
        if (checkInScore !== null && checkOutScore !== null && checkInScore > 0) {
          const percentageDrop = ((checkInScore - checkOutScore) / checkInScore) * 100;
          if (percentageDrop >= alertThreshold) {
            alerts.push({
              sectionLabel,
              itemLabel,
              field: "cleanliness",
              checkInScore,
              checkOutScore,
              percentageDrop: Math.round(percentageDrop),
            });
          }
        }
      }
    }

    return alerts;
  }, [report?.items, alertThreshold]);

  const groupedConditionAlerts: GroupedConditionAlert[] = useMemo(() => {
    const map = new Map<string, GroupedConditionAlert>();
    for (const alert of conditionAlerts) {
      const key = `${alert.sectionLabel}::${alert.itemLabel}`;
      const existing = map.get(key);
      if (existing) {
        existing.changes.push({
          field: alert.field,
          checkInScore: alert.checkInScore,
          checkOutScore: alert.checkOutScore,
          percentageDrop: alert.percentageDrop,
        });
      } else {
        map.set(key, {
          sectionLabel: alert.sectionLabel,
          itemLabel: alert.itemLabel,
          changes: [
            {
              field: alert.field,
              checkInScore: alert.checkInScore,
              checkOutScore: alert.checkOutScore,
              percentageDrop: alert.percentageDrop,
            },
          ],
        });
      }
    }
    return Array.from(map.values());
  }, [conditionAlerts]);

  const alertsBySection = useMemo(() => {
    const map = new Map<string, GroupedConditionAlert[]>();
    for (const row of groupedConditionAlerts) {
      const list = map.get(row.sectionLabel) || [];
      list.push(row);
      map.set(row.sectionLabel, list);
    }
    return Array.from(map.entries());
  }, [groupedConditionAlerts]);

  const updateReportMutation = useMutation({
    mutationFn: async (updates: any) => {
      const response = await apiRequest("PATCH", `/api/comparison-reports/${id}`, updates);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/comparison-reports", id] });
      toast({ title: "Report Updated", description: "Report status has been updated." });
    },
    onError: () => {
      toast({ variant: "destructive", title: "Error", description: "Failed to update report." });
    },
  });

  const updateItemMutation = useMutation({
    mutationFn: async ({ itemId, updates }: { itemId: string; updates: any }) => {
      const response = await apiRequest("PATCH", `/api/comparison-report-items/${itemId}`, {
        ...updates,
        comparisonReportId: id,
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/comparison-reports", id] });
      setEditingItem(null);
      setItemEdits({});
      toast({ title: "Item Updated", description: "Item has been updated successfully." });
    },
    onError: (error: Error) => {
      toast({ variant: "destructive", title: "Error", description: error.message || "Failed to update item." });
    },
  });

  const addCommentMutation = useMutation({
    mutationFn: async ({ content, isInternal }: { content: string; isInternal: boolean }) => {
      const response = await apiRequest("POST", `/api/comparison-reports/${id}/comments`, {
        content,
        isInternal
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/comparison-reports", id, "comments"] });
      setCommentText("");
      toast({ title: "Comment Added", description: isInternalComment ? "Internal note added." : "Message sent to tenant." });
    },
    onError: () => {
      toast({ variant: "destructive", title: "Error", description: "Failed to add comment." });
    },
  });

  const signMutation = useMutation({
    mutationFn: async (signature: string) => {
      const response = await apiRequest("POST", `/api/comparison-reports/${id}/sign`, { signature });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/comparison-reports", id] });
      setSignatureDataUrl(null);
      if (signaturePadRef.current) {
        signaturePadRef.current.clear();
      }
      toast({ title: "Report Signed", description: "Your electronic signature has been recorded." });
    },
    onError: (error: any) => {
      toast({ variant: "destructive", title: "Error", description: error.message || "Failed to sign report." });
    },
  });

  const generateNotes = useMutation<{ generated: number; failed: number }, Error>({
    mutationFn: async () => (await apiRequest("POST", `/api/comparison-reports/${id}/notes`)).json(),
    onSuccess: ({ generated, failed }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/comparison-reports", id] });
      toast({
        title: "Notes added",
        description: `${generated} ${generated === 1 ? "item now has" : "items now have"} a notes comparison.${
          failed ? ` ${failed} could not be written. You can try again.` : ""
        }`,
      });
    },
    onError: (error) => {
      toast({ variant: "destructive", title: "Notes could not be generated", description: error.message });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("DELETE", `/api/comparison-reports/${id}`);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/comparison-reports"] });
      toast({ title: "Report Deleted", description: "The comparison report has been deleted successfully." });
      // Navigate back to comparison reports list
      window.location.href = "/comparisons";
    },
    onError: (error: any) => {
      toast({ variant: "destructive", title: "Error", description: error.message || "Failed to delete report." });
    },
  });

  const handleClearSignature = () => {
    if (signaturePadRef.current) {
      signaturePadRef.current.clear();
      setSignatureDataUrl(null);
    }
  };

  const handleSignReport = () => {
    if (signaturePadRef.current && !signaturePadRef.current.isEmpty()) {
      const signatureData = signaturePadRef.current.toDataURL();
      setSignatureDataUrl(signatureData);
      signMutation.mutate(signatureData);
    } else {
      toast({
        variant: "destructive",
        title: "Signature Required",
        description: "Please draw your signature before signing the report.",
      });
    }
  };

  const handleEditItem = (item: ComparisonReportItem) => {
    const aiAnalysis = item.aiComparisonJson || {};
    setEditingItem(item.id);
    setItemEdits({
      status: item.status || "pending",
      liabilityDecision: item.liabilityDecision || "",
      estimatedCost: item.estimatedCost || "0",
      depreciation: item.depreciation || "0",
      finalCost: item.finalCost || "0",
      notesComparison: aiAnalysis.notes_comparison || "",
    });
  };

  const handleSaveItem = (itemId: string) => {
    // Get the current item to update aiComparisonJson
    const item = report?.items.find(i => i.id === itemId);
    if (!item) return;

    const aiComparisonJson = item.aiComparisonJson || {};
    const updates: any = {
      status: itemEdits.status,
      // Left out until someone chooses, so saving a cost never decides who pays.
      liabilityDecision: itemEdits.liabilityDecision || undefined,
      estimatedCost: itemEdits.estimatedCost,
      depreciation: itemEdits.depreciation,
      finalCost: itemEdits.finalCost,
    };

    // Update notes_comparison in aiComparisonJson if it was edited
    if (itemEdits.notesComparison !== undefined) {
      updates.aiComparisonJson = {
        ...aiComparisonJson,
        notes_comparison: itemEdits.notesComparison,
      };
    }

    updateItemMutation.mutate({ itemId, updates });
  };

  const recalculateFinalCost = () => {
    const estimated = parseFloat(itemEdits.estimatedCost || "0");
    const depreciation = parseFloat(itemEdits.depreciation || "0");
    const finalCost = Math.max(0, estimated - depreciation).toFixed(2);
    setItemEdits({ ...itemEdits, finalCost });
  };

  if (isLoading) {
    return (
      <div className={cn(pagePad, "space-y-4 md:space-y-6 min-w-0")}>
        <Skeleton className="h-12 w-2/3" />
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  if (!report) {
    return (
      <div className={cn(pagePad, "min-w-0")}>
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <AlertCircle className="w-16 h-16 text-muted-foreground/50 mb-4" />
            <h3 className="text-xl font-semibold mb-2">Report Not Found</h3>
            <p className="text-muted-foreground mb-4">The comparison report you're looking for doesn't exist.</p>
            <Link href="/comparisons">
              <Button variant="outline">
                <ArrowLeft className="w-4 h-4 mr-2" />
                Back to Reports
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const statusInfo = statusConfig[report.status] || statusConfig.draft;
  const totals = liabilityTotals(report.items);
  const isOperator = user?.role === "owner" || user?.role === "clerk";
  const canSign = isOperator && !report.operatorSignature &&
    (report.status === "awaiting_signatures" || report.status === "under_review");
  const canEdit = isOperator && report.status !== "signed" && report.status !== "filed";
  const missingNotes = report.items.some(({ aiComparisonJson: ai }) => {
    const written = ai?.notes_comparison?.trim();
    return ai?.checkInNote?.trim() && ai?.checkOutNote?.trim() && (!written || written.startsWith("[AI Comparison Unavailable]"));
  });

  return (
    <div className={cn(pagePad, "space-y-4 md:space-y-6 min-w-0")} data-testid="page-comparison-detail">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between flex-wrap">
        <PageHeader
          className="w-full"
          icon={FileText}
          leading={
            <Link href="/comparisons">
              <Button variant="ghost" size="sm" data-testid="button-back">
                <ArrowLeft className="w-4 h-4 mr-2" />
                Back to Reports
              </Button>
            </Link>
          }
          title="Comparison Report"
          description={`Generated on ${format(new Date(report.createdAt), "d MMM yyyy, HH:mm")}`}
        />
        <div className="flex items-center gap-3 flex-wrap">
          <PdfActionButton
            variant="brand"
            onClick={handleDownloadPdf}
            pending={isDownloadingPdf}
            data-testid="button-download-pdf"
          >
            <Download className="w-4 h-4 mr-2" />
            Download PDF
          </PdfActionButton>
          {isOperator && (
            <>
              {missingNotes && (
                <Button
                  variant="outline"
                  onClick={() => generateNotes.mutate()}
                  disabled={generateNotes.isPending}
                  data-testid="button-generate-notes"
                >
                  {generateNotes.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                  {generateNotes.isPending ? "Generating notes..." : "Generate missing notes"}
                </Button>
              )}
              <Button
                variant="outline"
                onClick={handleSendToFinance}
                disabled={isSendingToFinance}
                data-testid="button-send-to-finance"
              >
                {isSendingToFinance ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Mail className="w-4 h-4 mr-2" />
                )}
                {isSendingToFinance ? "Sending..." : "Send to Finance"}
              </Button>
              <Button
                variant="outline"
                onClick={() => setDeleteDialogOpen(true)}
                disabled={deleteMutation.isPending}
                className="text-destructive hover:text-destructive hover:bg-destructive/10"
                data-testid="button-delete-report"
              >
                {deleteMutation.isPending ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4 mr-2 text-destructive" />
                )}
                {deleteMutation.isPending ? "Deleting..." : "Delete"}
              </Button>
            </>
          )}
          {canEdit && (
            <Select
              value={report.status}
              onValueChange={(value) => updateReportMutation.mutate({ status: value })}
            >
              <SelectTrigger className="w-full sm:w-48" data-testid="select-report-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {reportStatusOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <StatusBadge
            tone={comparisonReportStatusTone(report.status)}
            appearance="solid"
            className="h-9 px-4 text-sm font-medium inline-flex items-center"
          >
            {statusInfo.label}
          </StatusBadge>
        </div>
      </div>

      {report.aiAnalysisJson?.failed && (
        <Alert variant="destructive" data-testid="alert-report-failed">
          <AlertTitle>This report is not complete</AlertTitle>
          <AlertDescription>
            {report.aiAnalysisJson.summary}
            <TryComparisonAgain reportId={report.id} className="mt-3 flex" />
          </AlertDescription>
        </Alert>
      )}

      {groupedConditionAlerts.length > 0 && (
        <Alert
          variant="destructive"
          className="border-destructive/30 bg-destructive/[0.04]"
          data-testid="alert-condition-cleanliness"
        >
          <TrendingDown className="h-4 w-4" />
          <AlertTitle className="text-base">
            Significant condition &amp; cleanliness changes
          </AlertTitle>
          <AlertDescription>
            <div className="mt-3 space-y-4 text-foreground">
              <p className="text-sm text-muted-foreground">
                Items with a drop of {alertThreshold}% or more between check-in and check-out
                ({groupedConditionAlerts.length}{" "}
                {groupedConditionAlerts.length === 1 ? "item" : "items"}).
              </p>
              <div className="space-y-4">
                {alertsBySection.map(([section, rows]) => (
                  <div key={section} className="space-y-2">
                    <h4 className="text-xs font-semibold text-muted-foreground">
                      {section}
                    </h4>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {rows.map((row) => (
                        <div
                          key={`${row.sectionLabel}-${row.itemLabel}`}
                          className="surface-glass-row p-3"
                        >
                          <p className="text-sm font-medium text-foreground leading-snug">
                            {row.itemLabel}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {row.changes.map((change) => (
                              <div
                                key={change.field}
                                className="inline-flex flex-col gap-0.5 rounded-md border border-destructive/20 bg-destructive/5 px-2.5 py-1.5"
                              >
                                <span className="text-[11px] font-semibold uppercase tracking-wide text-destructive">
                                  {change.field}
                                </span>
                                <span className="text-xs tabular-nums text-foreground">
                                  {change.checkInScore}/5 → {change.checkOutScore}/5
                                  <span className="ml-1.5 text-destructive font-medium">
                                    −{change.percentageDrop}%
                                  </span>
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Cost Summary</CardTitle>
          <CardDescription>What the tenant has to pay after depreciation</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="text-4xl font-bold text-primary" data-testid="text-total-cost">
            {locale.formatCurrency(totals.tenant.amount, false)}
          </div>
          <p className="text-sm text-muted-foreground mt-2">
            {totals.tenant.count} of {report.items.length} {report.items.length === 1 ? "item" : "items"} marked as the tenant's.
          </p>
          <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {([["Landlord", totals.landlord], ["Shared", totals.shared], ["Waived", totals.waived], [NOT_DECIDED, totals.undecided]] as const).map(
              ([label, { count, amount }]) =>
                count ? (
                  <div key={label} className="flex gap-1">
                    <dt className="text-muted-foreground">{label} ({count}):</dt>
                    <dd className="font-medium">{locale.formatCurrency(amount, false)}</dd>
                  </div>
                ) : null,
            )}
          </dl>
        </CardContent>
      </Card>

      {isOperator && tenanciesEnabled && <ComparisonShareCard reportId={report.id} tenantSigned={Boolean(report.tenantSignature)} />}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Settings className="w-5 h-5" />
            Item-by-Item Analysis
          </CardTitle>
          <CardDescription>
            {canEdit ? "Click 'Edit' on any item to adjust liability, status, or costs" : "Detailed comparison of each marked item"}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {report.items.map((item, index) => {
            const aiAnalysis = item.aiComparisonJson || {};
            const isEditing = editingItem === item.id;
            const estimatedCost = isEditing ? parseFloat(itemEdits.estimatedCost || "0") : parseFloat(item.estimatedCost || "0");
            const depreciation = isEditing ? parseFloat(itemEdits.depreciation || "0") : parseFloat(item.depreciation || "0");
            const finalCost = isEditing ? parseFloat(itemEdits.finalCost || "0") : parseFloat(item.finalCost || "0");
            const currentStatus = isEditing ? itemEdits.status : (item.status || "pending");
            const aiSuggestsPayer = LIABILITY_LABELS[(aiAnalysis.suggestedLiability ?? aiAnalysis.suggested_liability) as keyof typeof LIABILITY_LABELS];
            const currentNotesComparison = isEditing ? (itemEdits.notesComparison || "") : (aiAnalysis.notes_comparison || "");

            return (
              <div key={item.id} className="space-y-4 pb-6 border-b last:border-b-0" data-testid={`item-${item.id}`}>
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div>
                    <h3 className="text-lg font-semibold">
                      {index + 1}. {formatIdentifierLabel(item.sectionRef)} - {formatIdentifierLabel(item.fieldKey)}
                    </h3>
                    {item.itemRef && (
                      <p className="text-sm text-muted-foreground">{item.itemRef}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {!isEditing ? (
                      <>
                        <Badge variant={currentStatus === "reviewed" ? "default" : currentStatus === "disputed" ? "destructive" : "secondary"}>
                          {itemStatusOptions.find(o => o.value === currentStatus)?.label || currentStatus}
                        </Badge>
                        <Badge variant="outline">
                          {liabilityLabel(item)}
                        </Badge>
                        {canEdit && (
                          <Button variant="outline" size="sm" onClick={() => handleEditItem(item)} data-testid={`button-edit-item-${item.id}`}>
                            <Pen className="w-4 h-4 mr-1" />
                            Edit
                          </Button>
                        )}
                      </>
                    ) : (
                      <>
                        <Button variant="outline" size="sm" onClick={() => setEditingItem(null)}>
                          Cancel
                        </Button>
                        <Button size="sm" onClick={() => handleSaveItem(item.id)} disabled={updateItemMutation.isPending} data-testid={`button-save-item-${item.id}`}>
                          <Save className="w-4 h-4 mr-1" />
                          Save
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                {isEditing && (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 p-4 bg-muted rounded-lg">
                    <div className="space-y-2">
                      <Label>Item Status</Label>
                      <Select
                        value={itemEdits.status}
                        onValueChange={(value) => setItemEdits({ ...itemEdits, status: value })}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {itemStatusOptions.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Liability Decision</Label>
                      <Select
                        value={itemEdits.liabilityDecision}
                        onValueChange={(value) => setItemEdits({ ...itemEdits, liabilityDecision: value })}
                      >
                        <SelectTrigger data-testid={`select-liability-${item.id}`}>
                          <SelectValue placeholder={NOT_DECIDED} />
                        </SelectTrigger>
                        <SelectContent>
                          {liabilityOptions.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {aiSuggestsPayer && (
                        <p className="text-xs text-muted-foreground">AI suggests: {aiSuggestsPayer}. Check before use.</p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label>Estimated Cost</Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={itemEdits.estimatedCost}
                        onChange={(e) => setItemEdits({ ...itemEdits, estimatedCost: e.target.value })}
                        onBlur={recalculateFinalCost}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Depreciation</Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={itemEdits.depreciation}
                        onChange={(e) => setItemEdits({ ...itemEdits, depreciation: e.target.value })}
                        onBlur={recalculateFinalCost}
                      />
                    </div>
                  </div>
                )}

                {((item.checkInPhotos && item.checkInPhotos.length > 0) || (item.checkOutPhotos && item.checkOutPhotos.length > 0)) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <h4 className="text-sm font-medium text-muted-foreground">Check-In Photos</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {item.checkInPhotos && item.checkInPhotos.length > 0 ? (
                            item.checkInPhotos.map((photo, idx) => (
                            <PreviewableImage
                              key={idx}
                              src={photo}
                              alt={`Check-in ${idx + 1}`}
                              title={`${formatIdentifierLabel(item.sectionRef)} - Before`}
                              caption={formatIdentifierLabel(item.fieldKey)}
                              gallery={[
                                ...(item.checkInPhotos || []).map((src, photoIndex) => ({
                                  src,
                                  alt: `Check-in ${photoIndex + 1}`,
                                  title: `${formatIdentifierLabel(item.sectionRef)} - Before`,
                                  caption: formatIdentifierLabel(item.fieldKey),
                                })),
                                ...(item.checkOutPhotos || []).map((src, photoIndex) => ({
                                  src,
                                  alt: `Check-out ${photoIndex + 1}`,
                                  title: `${formatIdentifierLabel(item.sectionRef)} - After`,
                                  caption: formatIdentifierLabel(item.fieldKey),
                                })),
                              ]}
                              index={idx}
                              className="max-w-full w-full h-32 object-cover rounded-lg border"
                            />
                          ))
                        ) : (
                          <div className="col-span-1 sm:col-span-2 flex items-center justify-center h-32 bg-muted rounded-lg border border-dashed">
                            <p className="text-sm text-muted-foreground">No check-in photos</p>
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <h4 className="text-sm font-medium text-muted-foreground">Check-Out Photos</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {item.checkOutPhotos && item.checkOutPhotos.length > 0 ? (
                          item.checkOutPhotos.map((photo, idx) => (
                            <PreviewableImage
                              key={idx}
                              src={photo}
                              alt={`Check-out ${idx + 1}`}
                              title={`${formatIdentifierLabel(item.sectionRef)} - After`}
                              caption={formatIdentifierLabel(item.fieldKey)}
                              gallery={[
                                ...(item.checkInPhotos || []).map((src, photoIndex) => ({
                                  src,
                                  alt: `Check-in ${photoIndex + 1}`,
                                  title: `${formatIdentifierLabel(item.sectionRef)} - Before`,
                                  caption: formatIdentifierLabel(item.fieldKey),
                                })),
                                ...(item.checkOutPhotos || []).map((src, photoIndex) => ({
                                  src,
                                  alt: `Check-out ${photoIndex + 1}`,
                                  title: `${formatIdentifierLabel(item.sectionRef)} - After`,
                                  caption: formatIdentifierLabel(item.fieldKey),
                                })),
                              ]}
                              index={(item.checkInPhotos?.length || 0) + idx}
                              className="max-w-full w-full h-32 object-cover rounded-lg border"
                            />
                          ))
                        ) : (
                          <div className="col-span-1 sm:col-span-2 flex items-center justify-center h-32 bg-muted rounded-lg border border-dashed">
                            <p className="text-sm text-muted-foreground">No check-out photos</p>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {lacksCheckInPhotos(item) && (
                  <Alert data-testid={`alert-no-check-in-photos-${item.id}`}>
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>{NO_CHECK_IN_PHOTOS}</AlertDescription>
                  </Alert>
                )}

                {/* Always show AI comparison after photos if available */}
                {(item.aiSummary || aiAnalysis.differences) && (
                  <div className="mt-4 bg-blue-50 dark:bg-blue-950/20 p-4 rounded-lg border border-blue-200 dark:border-blue-800 space-y-2">
                    <h4 className="font-medium text-sm flex items-center gap-2 text-blue-900 dark:text-blue-100">
                      <ImageIcon className="w-4 h-4" />
                      AI Comparison Analysis
                      <span className="font-normal">({AI_LABEL})</span>
                    </h4>
                    <p className="text-sm text-blue-800 dark:text-blue-200 whitespace-pre-wrap">{item.aiSummary || aiAnalysis.differences}</p>
                  </div>
                )}

                {aiAnalysis.damage && (
                  <div className="bg-destructive/10 p-4 rounded-lg space-y-2">
                    <h4 className="font-medium text-sm flex items-center gap-2 text-destructive">
                      <AlertCircle className="w-4 h-4" />
                      Damage Assessment
                      <span className="font-normal">({AI_LABEL})</span>
                    </h4>
                    <p className="text-sm">{aiAnalysis.damage}</p>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <span className="w-4 h-4 flex items-center justify-center font-semibold">£</span>
                      Estimated Cost
                    </div>
                    <div className="text-lg font-semibold">{locale.formatCurrency(estimatedCost, false)}</div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <TrendingDown className="w-4 h-4" />
                      Depreciation
                    </div>
                    <div className="text-lg font-semibold text-green-600 dark:text-green-400">
                      -{locale.formatCurrency(depreciation, false)}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Calculator className="w-4 h-4" />
                      After Depreciation
                    </div>
                    <div className="text-lg font-semibold text-primary">
                      {locale.formatCurrency(finalCost, false)}
                    </div>
                  </div>
                </div>

                {/* Notes Comparison Section - Show if notes_comparison exists OR if both notes exist */}
                {(currentNotesComparison || (aiAnalysis.checkInNote && aiAnalysis.checkOutNote)) && (
                  <div className="mt-4 pt-4 border-t">
                    <div className="space-y-3">
                      <h4 className="text-sm font-medium text-muted-foreground">Notes Comparison <span className="font-normal">({AI_LABEL})</span></h4>

                      {/* AI Notes Comparison - Show comparison result or allow editing */}
                      {currentNotesComparison || isEditing ? (
                        <div className="space-y-1">
                          {isEditing ? (
                            <Textarea
                              value={itemEdits.notesComparison || ""}
                              onChange={(e) => setItemEdits({ ...itemEdits, notesComparison: e.target.value })}
                              className="min-h-[150px] font-sans"
                              placeholder="Enter notes comparison..."
                            />
                          ) : (
                            <div className="p-4 bg-blue-50 dark:bg-blue-950/20 rounded-lg border border-blue-200 dark:border-blue-800 text-sm whitespace-pre-wrap text-blue-900 dark:text-blue-100">
                              {currentNotesComparison}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <div className="p-4 bg-muted rounded-lg text-sm text-muted-foreground">
                            No notes comparison yet.
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MessageSquare className="w-5 h-5" />
            Discussion Thread
          </CardTitle>
          <CardDescription>
            Internal notes and tenant communication
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-3 max-h-96 overflow-y-auto">
            {comments.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">
                No comments yet. Start the discussion below.
              </p>
            ) : (
              comments.map((comment) => (
                <div
                  key={comment.id}
                  className={`p-4 rounded-lg ${comment.isInternal
                    ? "bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800"
                    : comment.authorRole === "tenant"
                      ? "bg-primary/10 ml-8"
                      : "bg-muted mr-8"
                    }`}
                  data-testid={`comment-${comment.id}`}
                >
                  <div className="flex items-start justify-between mb-2 gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <User className="w-4 h-4" />
                      <span className="text-sm font-medium">
                        {comment.authorName || (comment.authorRole === "tenant" ? "Tenant" : "Operator")}
                      </span>
                      <Badge variant="outline" className="text-xs">
                        {comment.authorRole === "tenant" ? "Tenant" : "Operator"}
                      </Badge>
                      {comment.isInternal && (
                        <Badge variant="secondary" className="text-xs gap-1">
                          <Lock className="w-3 h-3" />
                          Internal
                        </Badge>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {format(new Date(comment.createdAt), "d MMM, HH:mm")}
                    </span>
                  </div>
                  <p className="text-sm whitespace-pre-wrap">{comment.content}</p>
                </div>
              ))
            )}
          </div>

          <Separator />

          {isOperator && (
            <div className="flex items-center gap-4 pb-2">
              <div className="flex items-center gap-2">
                <Switch
                  id="internal-comment"
                  checked={isInternalComment}
                  onCheckedChange={setIsInternalComment}
                  data-testid="switch-internal-comment"
                />
                <Label htmlFor="internal-comment" className="flex items-center gap-2 cursor-pointer">
                  {isInternalComment ? (
                    <>
                      <EyeOff className="w-4 h-4" />
                      Internal Note (hidden from tenant)
                    </>
                  ) : (
                    <>
                      <Eye className="w-4 h-4" />
                      Public Message (visible to tenant)
                    </>
                  )}
                </Label>
              </div>
            </div>
          )}

          <div className="flex gap-2">
            <Textarea
              placeholder={isInternalComment ? "Add internal note..." : "Type your message to tenant..."}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              rows={2}
              className="flex-1"
              data-testid="input-comment"
            />
            <Button
              onClick={() => addCommentMutation.mutate({ content: commentText, isInternal: isInternalComment })}
              disabled={!commentText.trim() || addCommentMutation.isPending}
              data-testid="button-send-message"
            >
              <Send className="w-4 h-4" />
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Pen className="w-5 h-5" />
            Electronic Signatures
          </CardTitle>
          <CardDescription>
            {tenanciesEnabled
              ? "Both parties must sign to finalize the report"
              : "Operator signature finalizes the report"}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex items-center justify-between p-4 border rounded-lg gap-4 flex-wrap">
            <div className="space-y-1">
              <div className="font-medium flex items-center gap-2">
                <User className="w-4 h-4" />
                Operator Signature
              </div>
              {report.operatorSignature ? (
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 text-green-600" />
                    <span className="text-sm">Signed</span>
                  </div>
                  {report.operatorSignature.startsWith('data:image/') ? (
                    <PreviewableImage
                      src={report.operatorSignature}
                      alt="Operator signature"
                      title="Operator signature"
                      className="max-w-full h-16 object-contain border rounded bg-background mt-2"
                    />
                  ) : (
                    <span className="text-sm text-muted-foreground">{report.operatorSignature}</span>
                  )}
                  {report.operatorSignedAt && (
                    <p className="text-xs text-muted-foreground">
                      {format(new Date(report.operatorSignedAt), "d MMM yyyy, HH:mm")}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Pending signature</p>
              )}
            </div>
            {!report.operatorSignature && (
              <Badge variant={canSign ? "destructive" : "outline"}>
                {canSign ? "Action Required" : "Pending"}
              </Badge>
            )}
          </div>

          {tenanciesEnabled && (
          <div className="flex items-center justify-between p-4 border rounded-lg gap-4 flex-wrap">
            <div className="space-y-1">
              <div className="font-medium flex items-center gap-2">
                <User className="w-4 h-4" />
                Tenant Signature
              </div>
              {report.tenantSignature ? (
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 text-green-600" />
                    <span className="text-sm">Signed</span>
                  </div>
                  {report.tenantSignature.startsWith('data:image/') ? (
                    <PreviewableImage
                      src={report.tenantSignature}
                      alt="Tenant signature"
                      title="Tenant signature"
                      className="max-w-full h-16 object-contain border rounded bg-background mt-2"
                    />
                  ) : (
                    <span className="text-sm text-muted-foreground">{report.tenantSignature}</span>
                  )}
                  {report.tenantSignedAt && (
                    <p className="text-xs text-muted-foreground">
                      {format(new Date(report.tenantSignedAt), "d MMM yyyy, HH:mm")}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Awaiting tenant signature</p>
              )}
            </div>
          </div>
          )}

          {canSign && (
            <div className="space-y-3 p-4 bg-muted rounded-lg">
              <Label>Draw your signature to sign</Label>
              {signatureDataUrl ? (
                <Card>
                  <CardContent className="p-4">
                    <div className="space-y-3">
                      <PreviewableImage
                        src={signatureDataUrl}
                        alt="Signature"
                        title="Your signature"
                        className="max-w-full w-full h-40 object-contain border rounded bg-background"
                        data-testid="img-signature"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleClearSignature}
                        data-testid="button-clear-signature"
                        className="w-full"
                      >
                        <Trash2 className="w-4 h-4 mr-2 text-destructive" />
                        Clear Signature
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <CardContent className="p-4">
                    <div className="space-y-3">
                      <div className="border-2 border-dashed rounded bg-background">
                        <SignatureCanvas
                          ref={signaturePadRef}
                          canvasProps={{
                            className: "w-full h-40 cursor-crosshair",
                            "data-testid": "canvas-signature"
                          }}
                          backgroundColor="transparent"
                        />
                      </div>
                      <div className="flex gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleClearSignature}
                          data-testid="button-clear-signature"
                        >
                          <Trash2 className="w-4 h-4 mr-2 text-destructive" />
                          Clear
                        </Button>
                        <Button
                          variant="default"
                          size="sm"
                          onClick={handleSignReport}
                          disabled={signMutation.isPending}
                          className="flex-1"
                          data-testid="button-sign"
                        >
                          <Pen className="w-4 h-4 mr-2" />
                          {signMutation.isPending ? "Signing..." : "Sign Report as Operator"}
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
              <p className="text-xs text-muted-foreground">
                By signing, you confirm the accuracy of this comparison report. This is a legally binding electronic signature.
              </p>
            </div>
          )}

          {tenanciesEnabled && report.operatorSignature && !report.tenantSignature && report.sharedWithTenantAt !== null && (
            <div className="p-4 bg-amber-50 dark:bg-amber-950 rounded-lg">
              <p className="text-sm">
                You have signed this report. Waiting for tenant signature. The tenant can access this report through their portal.
              </p>
            </div>
          )}

          {report.operatorSignature &&
            (!tenanciesEnabled || report.tenantSignature) && (
            <div className="p-4 bg-green-50 dark:bg-green-950 rounded-lg flex items-center gap-3">
              <CheckCircle className="w-6 h-6 text-green-600" />
              <div>
                <p className="font-medium text-green-800 dark:text-green-200">Report Fully Signed</p>
                <p className="text-sm text-green-700 dark:text-green-300">
                  {tenanciesEnabled
                    ? "Both parties have signed this comparison report."
                    : "Operator has signed this comparison report."}
                </p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Delete Confirmation Dialog */}
      <DeleteConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        title="Delete comparison report?"
        description="This cannot be undone and will permanently remove the report and all associated data."
        isPending={deleteMutation.isPending}
        confirmLabel="Delete Report"
        onConfirm={() => {
          setDeleteDialogOpen(false);
          deleteMutation.mutate();
        }}
      />
    </div>
  );
}
