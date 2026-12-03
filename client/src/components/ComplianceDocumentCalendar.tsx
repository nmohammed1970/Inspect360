import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Circle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Settings2,
} from "lucide-react";
import {
  DEFAULT_COMPLIANCE_DOC_TYPES,
  computeDocumentComplianceRate,
  filterApplicableComplianceTypes,
  isComplianceMonthCovered,
} from "@shared/complianceDocTypes";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface ComplianceDocument {
  id: string;
  documentType: string;
  validFrom?: string | null;
  expiryDate: string | null;
  documentUrl: string;
  createdAt?: string | null;
  uploadedAt?: string | null;
}

interface ComplianceDocumentCalendarProps {
  entityType?: "property" | "block";
  entityId?: string;
  /** Aggregate views (org Compliance page) — no Manage requirements. */
  documents?: ComplianceDocument[];
  isLoading?: boolean;
}

type DocumentStatus = "valid" | "expiring_soon" | "expired" | "no_expiry";

interface DocumentTypeData {
  documentType: string;
  monthData: MonthData[];
  status: DocumentStatus;
  expiryDate: string | null;
}

interface MonthData {
  month: string;
  status: DocumentStatus;
  hasDocument: boolean;
}

function getDocumentStatus(
  expiryDate: string | null,
  validFrom?: string | null,
): DocumentStatus {
  const now = new Date();
  if (validFrom) {
    const from = new Date(validFrom);
    const start = new Date(from.getFullYear(), from.getMonth(), from.getDate());
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (start > today) return "no_expiry";
  }
  if (!expiryDate) return "no_expiry";

  const expiry = new Date(expiryDate);
  const daysUntilExpiry = Math.floor(
    (expiry.getTime() - now.getTime()) / (1000 * 60 * 60 * 24),
  );

  if (daysUntilExpiry < 0) return "expired";
  if (daysUntilExpiry <= 30) return "expiring_soon";
  return "valid";
}

function docSortKey(doc: ComplianceDocument): number {
  if (doc.validFrom) return new Date(doc.validFrom).getTime();
  if (doc.createdAt) return new Date(doc.createdAt).getTime();
  if (doc.uploadedAt) return new Date(doc.uploadedAt).getTime();
  return 0;
}

function StatusCell({ data }: { data: MonthData }) {
  const getStatusIcon = () => {
    if (!data.hasDocument) {
      return <Circle className="h-4 w-4 text-muted-foreground/30" />;
    }

    switch (data.status) {
      case "valid":
        return <CheckCircle2 className="h-4 w-4 text-green-600" />;
      case "expired":
        return <AlertCircle className="h-4 w-4 text-destructive" />;
      case "expiring_soon":
        return <Clock className="h-4 w-4 text-yellow-600" />;
      case "no_expiry":
        return <CheckCircle2 className="h-4 w-4 text-blue-600" />;
      default:
        return <Circle className="h-4 w-4 text-muted-foreground/30" />;
    }
  };

  const getStatusColor = () => {
    if (!data.hasDocument) {
      return "bg-muted/30 border-border/30";
    }

    switch (data.status) {
      case "valid":
        return "bg-green-100 dark:bg-green-950 border-green-300 dark:border-green-800";
      case "expired":
        return "bg-destructive/10 border-destructive/30";
      case "expiring_soon":
        return "bg-yellow-100 dark:bg-yellow-950 border-yellow-300 dark:border-yellow-800";
      case "no_expiry":
        return "bg-blue-100 dark:bg-blue-950 border-blue-300 dark:border-blue-800";
      default:
        return "bg-muted/30 border-border/30";
    }
  };

  const statusText = !data.hasDocument ? "Missing" : data.status.replace("_", " ");
  const title = `${data.month}: ${statusText}`;

  return (
    <div
      className={`flex items-center justify-center p-2 rounded-md border ${getStatusColor()} transition-all`}
      title={title}
    >
      {getStatusIcon()}
    </div>
  );
}

export default function ComplianceDocumentCalendar({
  entityType,
  entityId,
  documents: externalDocs,
  isLoading: externalLoading,
}: ComplianceDocumentCalendarProps) {
  const { toast } = useToast();
  const monthAbbreviations = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth();
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [manageOpen, setManageOpen] = useState(false);
  const [draftNotApplicable, setDraftNotApplicable] = useState<string[]>([]);

  const useExternalData = externalDocs !== undefined;
  const canManage = Boolean(entityType && entityId) && !useExternalData;
  const entityCollection = entityType === "property" ? "properties" : "blocks";
  const applicabilityKey = [
    `/api/${entityCollection}`,
    entityId,
    "compliance-applicability",
  ] as const;

  const { data: internalDocs = [], isLoading: internalLoading } = useQuery<
    ComplianceDocument[]
  >({
    queryKey: [`/api/${entityCollection}`, entityId, "compliance"],
    queryFn: async () => {
      const endpoint = `/api/${entityCollection}/${entityId}/compliance`;
      const res = await fetch(endpoint, { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!entityId && !useExternalData,
  });

  const { data: applicability } = useQuery<{ notApplicable: string[] }>({
    queryKey: applicabilityKey,
    queryFn: async () => {
      const res = await fetch(`/api/${entityCollection}/${entityId}/compliance-applicability`, {
        credentials: "include",
      });
      if (!res.ok) return { notApplicable: [] };
      return res.json();
    },
    enabled: canManage,
  });

  const { data: customTypes = [] } = useQuery<Array<{ name: string }>>({
    queryKey: ["/api/compliance/document-types"],
    enabled: canManage,
  });

  const documents = useExternalData ? (externalDocs ?? []) : internalDocs;
  const isLoading = useExternalData ? (externalLoading ?? false) : internalLoading;
  const notApplicable = applicability?.notApplicable ?? [];

  useEffect(() => {
    if (manageOpen) setDraftNotApplicable(notApplicable);
  }, [manageOpen, notApplicable]);

  const saveApplicability = useMutation({
    mutationFn: async (next: string[]) => {
      const res = await apiRequest(
        "PUT",
        `/api/${entityCollection}/${entityId}/compliance-applicability`,
        { notApplicable: next },
      );
      return res.json() as Promise<{ notApplicable: string[] }>;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(applicabilityKey, data);
      queryClient.invalidateQueries({
        queryKey: [`/api/${entityCollection}`, entityId, "compliance"],
      });
      queryClient.invalidateQueries({ queryKey: [`/api/${entityCollection}`, entityId] });
      toast({
        title: "Requirements updated",
        description: "Not applicable types are hidden from this calendar.",
      });
      setManageOpen(false);
    },
    onError: (error: Error) => {
      toast({
        title: "Could not update requirements",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    },
  });

  const documentsByType = useMemo(() => {
    return documents.reduce(
      (acc, doc) => {
        if (!acc[doc.documentType]) acc[doc.documentType] = [];
        acc[doc.documentType].push(doc);
        return acc;
      },
      {} as Record<string, ComplianceDocument[]>,
    );
  }, [documents]);

  const typesWithDocs = useMemo(
    () => new Set(Object.keys(documentsByType)),
    [documentsByType],
  );

  const managedTypeList = useMemo(() => {
    const customNames = customTypes.map((t) => t.name).filter(Boolean);
    return Array.from(
      new Set([...DEFAULT_COMPLIANCE_DOC_TYPES, ...customNames, ...Object.keys(documentsByType)]),
    ).sort((a, b) => a.localeCompare(b));
  }, [customTypes, documentsByType]);

  const applicableDefaultTypes = useMemo(
    () => filterApplicableComplianceTypes(DEFAULT_COMPLIANCE_DOC_TYPES, notApplicable),
    [notApplicable],
  );

  const visibleDocumentTypes = useMemo(() => {
    const fromDefaultsAndCustom = managedTypeList.filter((t) => !notApplicable.includes(t));
    // Always show types that already have documents, even if marked N/A (safety)
    return Array.from(new Set([...fromDefaultsAndCustom, ...Object.keys(documentsByType)]));
  }, [managedTypeList, notApplicable, documentsByType]);

  const yearNavigator = (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6"
        onClick={() => setSelectedYear((y) => y - 1)}
        data-testid="button-doc-prev-year"
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <span
        className="font-medium min-w-[4rem] text-center"
        data-testid="text-doc-selected-year"
      >
        {selectedYear}
      </span>
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6"
        onClick={() => setSelectedYear((y) => y + 1)}
        data-testid="button-doc-next-year"
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  );

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Annual Compliance Documents</CardTitle>
          <CardDescription className="flex items-center gap-2">
            {yearNavigator}
            <span className="text-muted-foreground">· Loading compliance documents...</span>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-64 flex items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        </CardContent>
      </Card>
    );
  }

  const documentTypeData: DocumentTypeData[] = visibleDocumentTypes.map((docType) => {
    const docs = documentsByType[docType];

    if (!docs || docs.length === 0) {
      const monthData: MonthData[] = monthAbbreviations.map((month) => ({
        month,
        status: "no_expiry" as DocumentStatus,
        hasDocument: false,
      }));

      return {
        documentType: docType,
        monthData,
        status: "no_expiry" as DocumentStatus,
        expiryDate: null,
      };
    }

    const latestDoc = [...docs].sort((a, b) => docSortKey(b) - docSortKey(a))[0];
    const status = getDocumentStatus(latestDoc.expiryDate, latestDoc.validFrom);
    const expiryMonth = latestDoc.expiryDate
      ? new Date(latestDoc.expiryDate).getMonth()
      : null;
    const expiryYear = latestDoc.expiryDate
      ? new Date(latestDoc.expiryDate).getFullYear()
      : null;

    const monthData: MonthData[] = monthAbbreviations.map((month, idx) => {
      const isExpiryMonth = expiryYear === selectedYear && expiryMonth === idx;
      const effectiveCurrentMonth =
        selectedYear < currentYear ? 12 : selectedYear > currentYear ? -1 : currentMonth;
      const isPastMonth = idx < effectiveCurrentMonth && expiryYear === selectedYear;
      const hasDocument = isComplianceMonthCovered({
        year: selectedYear,
        monthIndex: idx,
        validFrom: latestDoc.validFrom,
        expiryDate: latestDoc.expiryDate,
      });

      let monthStatus: DocumentStatus = "no_expiry";
      if (!hasDocument) {
        monthStatus = "expired";
      } else if (latestDoc.expiryDate) {
        if (isExpiryMonth) {
          monthStatus = status;
        } else if (status !== "expired") {
          monthStatus = "valid";
        } else if (status === "expired" && isPastMonth) {
          monthStatus = "expired";
        }
      }

      return {
        month,
        status: monthStatus,
        hasDocument,
      };
    });

    return {
      documentType: docType,
      monthData,
      status,
      expiryDate: latestDoc.expiryDate,
    };
  });

  const docTypesWithDocs = documentTypeData.filter(
    (d) => d.expiryDate !== null || documentsByType[d.documentType]?.length > 0,
  );
  const validCount = docTypesWithDocs.filter(
    (d) => d.status === "valid" || d.status === "no_expiry",
  ).length;
  const expiringCount = docTypesWithDocs.filter((d) => d.status === "expiring_soon").length;
  const expiredCount = docTypesWithDocs.filter((d) => d.status === "expired").length;
  const missingCount = documentTypeData.filter(
    (d) => !documentsByType[d.documentType]?.length,
  ).length;
  const overallCompliance = computeDocumentComplianceRate(
    documents.map((d) => ({
      documentType: d.documentType,
      validFrom: d.validFrom,
      expiryDate: d.expiryDate,
    })),
    new Date(),
    applicableDefaultTypes,
  );

  const toggleDraft = (docType: string, applicable: boolean) => {
    if (!applicable && typesWithDocs.has(docType)) {
      toast({
        title: "Documents exist",
        description: `Remove or reassign existing ${docType} documents before marking not applicable.`,
        variant: "destructive",
      });
      return;
    }
    setDraftNotApplicable((prev) => {
      if (applicable) return prev.filter((t) => t !== docType);
      if (prev.includes(docType)) return prev;
      return [...prev, docType];
    });
  };

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <CardTitle className="flex items-center gap-2">
                Annual Compliance Documents
                <Badge
                  variant="outline"
                  className="ml-2"
                  data-testid="badge-compliance-overall"
                >
                  {overallCompliance}% Compliant
                </Badge>
              </CardTitle>
              <CardDescription className="mt-1 flex items-center gap-2 flex-wrap">
                {yearNavigator}
                <span className="text-muted-foreground">·</span>
                <span>
                  {documents.length} document(s) uploaded · {missingCount} type(s) missing
                </span>
              </CardDescription>
            </div>
            {canManage ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setManageOpen(true)}
                data-testid="button-manage-requirements"
              >
                <Settings2 className="h-4 w-4 mr-2" />
                Manage requirements
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          <div className="mb-6 flex flex-wrap gap-4 text-sm">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-green-600" />
              <span className="text-muted-foreground">Valid ({validCount})</span>
            </div>
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-destructive" />
              <span className="text-muted-foreground">Expired ({expiredCount})</span>
            </div>
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-yellow-600" />
              <span className="text-muted-foreground">Expiring Soon ({expiringCount})</span>
            </div>
            <div className="flex items-center gap-2">
              <Circle className="h-4 w-4 text-muted-foreground/30" />
              <span className="text-muted-foreground">Missing ({missingCount})</span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <div className="min-w-[800px]">
              <div
                className="grid gap-2 mb-2"
                style={{ gridTemplateColumns: "200px repeat(12, 1fr) 100px" }}
              >
                <div className="font-semibold text-sm p-2">Document Type</div>
                {monthAbbreviations.map((month) => (
                  <div key={month} className="font-semibold text-sm text-center p-2">
                    {month}
                  </div>
                ))}
                <div className="font-semibold text-sm text-center p-2">Status</div>
              </div>

              {documentTypeData.map((docType) => {
                const hasDocs = documentsByType[docType.documentType]?.length > 0;
                return (
                  <div
                    key={docType.documentType}
                    className="grid gap-2 mb-2 items-center"
                    style={{ gridTemplateColumns: "200px repeat(12, 1fr) 100px" }}
                  >
                    <div
                      className="text-sm font-medium p-2 truncate"
                      title={docType.documentType}
                    >
                      {docType.documentType}
                    </div>

                    {docType.monthData.map((monthData) => (
                      <StatusCell key={monthData.month} data={monthData} />
                    ))}

                    <div className="text-center p-2">
                      <Badge
                        variant={
                          !hasDocs
                            ? "outline"
                            : docType.status === "valid" || docType.status === "no_expiry"
                              ? "default"
                              : docType.status === "expiring_soon"
                                ? "secondary"
                                : "destructive"
                        }
                        className={`${
                          !hasDocs
                            ? "text-muted-foreground"
                            : docType.status === "valid" || docType.status === "no_expiry"
                              ? "bg-green-600"
                              : ""
                        } min-w-[100px] inline-flex justify-center`}
                      >
                        {!hasDocs
                          ? "Missing"
                          : docType.status === "no_expiry"
                            ? "Valid"
                            : docType.status
                                .replace("_", " ")
                                .split(" ")
                                .map(
                                  (word) =>
                                    word.charAt(0).toUpperCase() + word.slice(1),
                                )
                                .join(" ")}
                      </Badge>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {canManage && notApplicable.length > 0 ? (
            <p className="text-sm text-muted-foreground mt-4">
              {notApplicable.length} type
              {notApplicable.length === 1 ? "" : "s"} marked not applicable.{" "}
              <button
                type="button"
                className="underline underline-offset-2 hover:text-foreground"
                onClick={() => setManageOpen(true)}
                data-testid="button-restore-requirements"
              >
                Manage requirements
              </button>
            </p>
          ) : null}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-6 border-t mt-6">
            <div>
              <div className="text-sm text-muted-foreground">Total Documents</div>
              <div className="text-2xl font-bold">{documents.length}</div>
            </div>
            <div>
              <div className="text-sm text-muted-foreground">Valid</div>
              <div className="text-2xl font-bold text-green-600">{validCount}</div>
            </div>
            <div>
              <div className="text-sm text-muted-foreground">Missing</div>
              <div className="text-2xl font-bold text-muted-foreground">{missingCount}</div>
            </div>
            <div>
              <div className="text-sm text-muted-foreground">Attention Needed</div>
              <div className="text-2xl font-bold text-destructive">
                {expiringCount + expiredCount}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {canManage ? (
        <Sheet open={manageOpen} onOpenChange={setManageOpen}>
          <SheetContent className="sm:max-w-md overflow-y-auto">
            <SheetHeader>
              <SheetTitle>Manage requirements</SheetTitle>
              <SheetDescription>
                Not applicable types are hidden from this calendar and do not count as
                missing.
              </SheetDescription>
            </SheetHeader>

            <div className="mt-6 space-y-4">
              {managedTypeList.map((docType) => {
                const hasDocs = typesWithDocs.has(docType);
                const applicable = !draftNotApplicable.includes(docType);
                return (
                  <div
                    key={docType}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border/80 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <Label
                        htmlFor={`applicable-${docType}`}
                        className="text-sm font-medium truncate block"
                      >
                        {docType}
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        {applicable ? "Applicable" : "Not applicable"}
                        {hasDocs ? " · has documents" : ""}
                      </p>
                    </div>
                    <Switch
                      id={`applicable-${docType}`}
                      checked={applicable}
                      disabled={hasDocs && applicable}
                      onCheckedChange={(checked) => toggleDraft(docType, checked)}
                      data-testid={`switch-applicable-${docType}`}
                    />
                  </div>
                );
              })}
            </div>

            <SheetFooter className="mt-6 gap-2 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setManageOpen(false)}
                disabled={saveApplicability.isPending}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => saveApplicability.mutate(draftNotApplicable)}
                disabled={saveApplicability.isPending}
                data-testid="button-save-requirements"
              >
                {saveApplicability.isPending ? "Saving..." : "Save"}
              </Button>
            </SheetFooter>
          </SheetContent>
        </Sheet>
      ) : null}
    </>
  );
}
