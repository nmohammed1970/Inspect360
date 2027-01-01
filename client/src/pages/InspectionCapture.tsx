import { HeaderArt } from "@/components/HeaderArt";
import { SHORT_DATE } from "@/lib/dates";
import React, { useState, useEffect, useRef } from "react";
import { useParams, useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { AiAnalysisProblem } from "@/components/TryAgain";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ChevronDown, ChevronLeft, ChevronRight, Save, CheckCircle2, AlertCircle, WifiOff, Cloud, Sparkles, Loader2, Plus, Minus, Images, ArrowRight, ClipboardList, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { pagePad } from "@/lib/responsive";
import { TenantLoading, TenantPageHeader } from "@/components/tenant/tenantUi";
import type { Inspection } from "@shared/schema";
import { FieldWidget } from "@/components/FieldWidget";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { offlineQueue, useOnlineStatus } from "@/lib/offlineQueue";
import { InspectionQuickActions } from "@/components/InspectionQuickActions";
import { optionPillStyle, resolvePaletteHex } from "@shared/fieldOptionColors";
import { QuickAddAssetSheet } from "@/components/QuickAddAssetSheet";
import { QuickUpdateAssetSheet } from "@/components/QuickUpdateAssetSheet";
import { QuickAddMaintenanceSheet } from "@/components/QuickAddMaintenanceSheet";
import { formatSignerDisplayName, isTenantSignatureField } from "@shared/signature";
import { isGeneralInformationSection } from "@shared/defaultGeneralInformationSection";
import { resolveInspectionTenantNames } from "@shared/inspectionTenantNames";
import {
  applyPropertyCountsToTemplateSnapshot,
  findBathroomCountField,
  findBedroomCountField,
  isPropertyTypeField,
  matchPropertyTypeToOption,
  matchSectionToRoomType,
  parseRepeatableCountValue,
  repeatableCountsFromPropertyLayout,
  type PropertyRoomCountsSnapshot,
} from "@shared/propertyLayout";
import {
  formatDisplayHeading,
  numberedRoomInstanceTitle,
  parseLegacyRepeatableInstanceNumber,
  repeatableCountsFromPropertyRoomInstances,
} from "@shared/propertyRooms";
import {
  listRepeatableInstances,
  matchesSectionScope,
  mergePhotoUrlLists,
  sectionShouldExpandAsInstances,
} from "@shared/inspectionGallery";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { InspectionGalleryPanel } from "@/components/inspection-gallery/InspectionGalleryPanel";
import type { GalleryImage } from "@/components/inspection-gallery/types";
import {
  CompletionChecklistPanel,
  useInspectionCompletionChecklist,
} from "@/components/CompletionChecklistPanel";
import { COMPLETION_CHECKLIST_INSPECTION_UI_VISIBLE } from "@shared/completionChecklist";
import {
  cipCountFieldKey,
  cipExpandedFieldKey,
  cipInstanceLabel,
  expandCipFieldsForCount,
  getCipsForSection,
  isCipRepeatable,
  parseCipCountValue,
  parseCipExpandedFieldKey,
  resolveCipInstanceCount,
  type CustomInspectionPoint,
} from "@shared/templateCustomInspectionPoints";
import {
  computeInspectionCaptureProgress,
  entryLookupKey,
  formatRequiredIncompleteMessage,
  listRequiredIncompleteFields,
  mergeEntriesAcrossRefs,
  uniqueSectionRefs,
  type RequiredIncompleteField,
} from "@shared/inspectionProgress";

interface AIAnalysisStatus {
  status: "idle" | "processing" | "completed" | "failed";
  progress: number;
  totalFields: number;
  error: string | null;
  /** Items with photos the last run could not analyse. Missing on older servers. */
  failed?: { entryId: string; sectionRef: string; fieldKey: string; label: string }[];
}

interface TemplateSection {
  id: string;
  title: string;
  description?: string;
  repeatable?: boolean;
  propertyRoomAuto?: boolean;
  fields: TemplateField[];
}

interface TemplateField {
  id: string;
  key?: string; // For compatibility with legacy templates
  label: string;
  type: string;
  required?: boolean;
  placeholder?: string;
  options?: string[];
  validation?: Record<string, any>;
  dependsOn?: Record<string, any>;
  includeCondition?: boolean;
  includeCleanliness?: boolean;
  custom?: boolean;
  parentFieldId?: string;
}

interface InspectionEntry {
  id?: string;
  sectionRef: string;
  fieldKey: string;
  fieldType: string;
  valueJson?: any;
  note?: string;
  photos?: string[];
  maintenanceFlag?: boolean;
  markedForReview?: boolean;
}

/** Section-scoped gallery opener — mirrors main Gallery chrome with a softer brand treatment. */
function SectionGalleryButton({
  count,
  onClick,
  testId,
  compact = false,
}: {
  count: number;
  onClick: () => void;
  testId: string;
  compact?: boolean;
}) {
  const countLabel = count > 99 ? "99+" : String(count);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={onClick}
      data-testid={testId}
      title={
        count === 0
          ? "Open section photo gallery"
          : `${count} photo${count === 1 ? "" : "s"} in this section — open gallery`
      }
      aria-label={
        count === 0
          ? "Open section gallery"
          : `Open section gallery, ${count} photo${count === 1 ? "" : "s"}`
      }
      className={cn(
        "group shrink-0 gap-2 border-[#00A89A]/40 bg-gradient-to-br from-[#2DE0C5]/12 via-[#04C6BD]/6 to-transparent",
        "text-[#007F74] font-semibold shadow-xs",
        "hover:border-[#00A89A]/60 hover:from-[#2DE0C5]/20 hover:via-[#04C6BD]/10 hover:to-[#00A89A]/5",
        "hover:text-[#00695C] active:scale-[0.98]",
        compact ? "h-9 min-h-9 pl-1 pr-2" : "h-10 min-h-10 pl-1.5 pr-2.5",
      )}
    >
      <span
        className={cn(
          "inline-flex items-center justify-center rounded-md bg-gradient-to-br from-[#2DE0C5] via-[#04C6BD] to-[#00A89A] shadow-sm shrink-0 ring-1 ring-white/30",
          compact ? "h-6 w-6" : "h-7 w-7",
        )}
      >
        <Images className={cn("text-white", compact ? "h-3 w-3" : "h-3.5 w-3.5")} aria-hidden />
      </span>
      <span className={cn("tracking-wide", compact ? "text-[11px]" : "text-xs sm:text-sm")}>
        Section Gallery
      </span>
      <span
        className={cn(
          "inline-flex items-center justify-center min-w-[1.35rem] h-5 px-1.5 rounded-full text-[10px] font-bold tabular-nums leading-none",
          count > 0
            ? "bg-[#00A89A] text-white shadow-sm"
            : "bg-background/80 text-muted-foreground ring-1 ring-[#00A89A]/25",
        )}
        data-testid={`${testId}-count`}
      >
        {countLabel}
      </span>
      <ArrowRight
        className="h-3.5 w-3.5 opacity-60 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:opacity-100"
        aria-hidden
      />
    </Button>
  );
}

function entryNumericFieldValue(valueJson: any): number | null {
  if (valueJson == null) return null;
  if (typeof valueJson === "number" && Number.isFinite(valueJson)) return valueJson;
  if (typeof valueJson === "object" && valueJson !== null && "value" in valueJson) {
    const n = Number((valueJson as any).value);
    return Number.isFinite(n) ? n : null;
  }
  const n = Number(valueJson);
  return Number.isFinite(n) ? n : null;
}

export default function InspectionCapture() {
  const { id } = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const { user } = useAuth();
  const isTenantPerformer = user?.role === "tenant";
  const inspectionsListPath = isTenantPerformer ? "/tenant/inspections" : "/inspections";
  const [currentSectionIndex, setCurrentSectionIndex] = useState(0);
  const [captureMode, setCaptureMode] = useState<"sections" | "gallery">("sections");
  const [sectionGalleryScope, setSectionGalleryScope] = useState<{
    sectionRef: string;
    aliasRefs: string[];
    label: string;
  } | null>(null);
  /** Entry keys (`sectionRef-fieldKey`) for blank required fields after Complete was blocked. */
  const [requiredErrorKeys, setRequiredErrorKeys] = useState<Set<string>>(() => new Set());
  const [entries, setEntries] = useState<Record<string, InspectionEntry>>({});
  const [repeatableCounts, setRepeatableCounts] = useState<Record<string, number>>({}); // Track counts for repeatable sections
  const repeatableCountsInitialized = React.useRef(false); // Track if we've initialized default counts
  // Prevent stale saves / refetches from resurrecting deleted photos or cleared values.
  // Each local edit bumps the per-key sequence; older in-flight POSTs are ignored on settle.
  const entryWriteSeqRef = React.useRef<Record<string, number>>({});
  const pendingEntryKeysRef = React.useRef<Set<string>>(new Set());
  /** Answers waiting in the offline queue. The screen keeps them until they are sent. */
  const queuedEntryKeysRef = React.useRef<Set<string>>(new Set());
  const keepOnScreen = (sectionRef: string, fieldKey: string) => {
    const key = entryStorageKey(sectionRef, fieldKey);
    pendingEntryKeysRef.current.add(key);
    queuedEntryKeysRef.current.add(key);
  };
  const entriesRef = React.useRef(entries);
  entriesRef.current = entries;

  const entryStorageKey = (sectionRef: string, fieldKey: string) => `${sectionRef}-${fieldKey}`;

  const beginEntryWrite = (sectionRef: string, fieldKey: string) => {
    const key = entryStorageKey(sectionRef, fieldKey);
    const seq = (entryWriteSeqRef.current[key] || 0) + 1;
    entryWriteSeqRef.current[key] = seq;
    pendingEntryKeysRef.current.add(key);
    return { key, seq };
  };
  const isOnline = useOnlineStatus();
  const { tenanciesEnabled, maintenanceEnabled } = useCompanyModules();
  const [pendingCount, setPendingCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [showAssetSheet, setShowAssetSheet] = useState(false);
  const [showUpdateAssetSheet, setShowUpdateAssetSheet] = useState(false);
  const [showMaintenanceSheet, setShowMaintenanceSheet] = useState(false);
  const [maintenanceContext, setMaintenanceContext] = useState<{
    fieldLabel?: string;
    sectionTitle?: string;
    entryId?: string;
    photos?: string[];
    note?: string;
  }>({});

  // Copy from previous check-in state
  const [copyImages, setCopyImages] = useState(false);
  const [copyNotes, setCopyNotes] = useState(false);
  const [showCompleteDialog, setShowCompleteDialog] = useState(false);
  const [instancePendingDelete, setInstancePendingDelete] = useState<{
    sectionRef: string;
    label: string;
    sectionId: string;
  } | null>(null);
  /** Explicit open/closed overrides for inspection points (CIP cards / room shells). */
  const [inspectionPointOpen, setInspectionPointOpen] = useState<Record<string, boolean>>({});
  const [isDeletingInstance, setIsDeletingInstance] = useState(false);
  const [showSendToTenantDialog, setShowSendToTenantDialog] = useState(false);
  const [pendingCompleteWithAI, setPendingCompleteWithAI] = useState(false);
  const [completingAction, setCompletingAction] = useState<"without-ai" | "with-ai" | null>(null);
  const [sendingToTenantAction, setSendingToTenantAction] = useState<"yes" | "no" | null>(null);
  const [showChecklistSoftGate, setShowChecklistSoftGate] = useState(false);
  // Track what was copied so we can remove it when unchecked
  const [copiedImageKeys, setCopiedImageKeys] = useState<Set<string>>(new Set());
  const [copiedNoteKeys, setCopiedNoteKeys] = useState<Set<string>>(new Set());
  /** Avoid re-applying check-in bedroom count after user edits or duplicate effect runs */
  const bedroomCountSeededFromCheckInRef = useRef(false);
  const checklistPanelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    bedroomCountSeededFromCheckInRef.current = false;
  }, [id]);

  // Fetch inspection with template snapshot
  const { data: inspection, isLoading } = useQuery<Inspection>({
    queryKey: ["/api/inspections", id],
  });

  // A finished inspection opens as its report, not as a capture form.
  // Skipped when it is finished on this screen, so the closing steps here can run.
  const completedHereRef = useRef(false);
  useEffect(() => {
    if (!id || !user || isTenantPerformer || completedHereRef.current) return;
    const status = String(inspection?.status || "");
    if (status === "completed" || status === "reviewed") {
      navigate(`/inspections/${id}/report${window.location.search}`, { replace: true });
    }
  }, [id, user, isTenantPerformer, inspection?.status, navigate]);

  const { data: completionChecklist } = useInspectionCompletionChecklist(id);
  const hasCompletionChecklist = !!completionChecklist?.snapshot;
  const checklistRequiredIncomplete =
    completionChecklist?.progress?.requiredIncomplete ?? 0;

  const { data: galleryData } = useQuery<{ images: GalleryImage[] }>({
    queryKey: ["/api/inspections", id, "gallery"],
    queryFn: async () => {
      const res = await fetch(`/api/inspections/${id}/gallery`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load gallery");
      return res.json();
    },
    enabled: !!id,
  });
  const galleryImages = galleryData?.images || [];

  const countSectionGallery = (sectionRef: string, aliasRefs: string[] = []) =>
    galleryImages.filter((img) => matchesSectionScope(img, sectionRef, aliasRefs)).length;

  const scrollToChecklist = () => {
    checklistPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const getRequiredIncomplete = (): RequiredIncompleteField[] =>
    listRequiredIncompleteFields({
      sections,
      entries,
      repeatableCounts,
      propertyRoomInstances,
      templateStructure: templateSnapshot,
      excludeTenantSignatures: !tenanciesEnabled,
    });

  const isRequiredFieldHighlighted = (
    sectionRef: string,
    fieldKey: string,
    aliasRefs: string[] = [],
  ) => {
    if (!requiredErrorKeys.size) return false;
    for (const ref of [sectionRef, ...aliasRefs]) {
      if (requiredErrorKeys.has(entryLookupKey(ref, fieldKey))) return true;
    }
    return false;
  };

  const clearRequiredErrorForField = (sectionRef: string, fieldKey: string, aliasRefs: string[] = []) => {
    setRequiredErrorKeys((prev) => {
      if (!prev.size) return prev;
      const next = new Set(prev);
      let changed = false;
      for (const ref of [sectionRef, ...aliasRefs]) {
        const key = entryLookupKey(ref, fieldKey);
        if (next.delete(key)) changed = true;
      }
      // Also clear primary keys that share this field under any stored incomplete key
      for (const key of Array.from(next)) {
        if (key.endsWith(`-${fieldKey}`)) {
          next.delete(key);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  };

  const focusFirstRequiredIncomplete = (missing: RequiredIncompleteField[]) => {
    if (!missing.length) return;
    const first = missing[0]!;
    const sectionIndex = sections.findIndex((s) => s.id === first.sectionId);
    if (sectionIndex >= 0) {
      setCurrentSectionIndex(sectionIndex);
      setCaptureMode("sections");
    }
    // Scroll after section paints
    window.setTimeout(() => {
      const el =
        document.querySelector(`[data-testid="field-widget-${first.fieldKey}"]`) ||
        document.querySelector(`[data-validation-error="true"]`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 150);
  };

  const requestComplete = () => {
    const missing = getRequiredIncomplete();
    if (missing.length > 0) {
      setRequiredErrorKeys(
        new Set(
          missing.flatMap((f) => [
            f.entryKey,
            ...f.aliasRefs.map((ref) => entryLookupKey(ref, f.fieldKey)),
          ]),
        ),
      );
      toast({
        variant: "destructive",
        title: "Required fields missing",
        description: formatRequiredIncompleteMessage(missing),
      });
      focusFirstRequiredIncomplete(missing);
      return;
    }
    setRequiredErrorKeys(new Set());

    if (
      COMPLETION_CHECKLIST_INSPECTION_UI_VISIBLE &&
      checklistRequiredIncomplete > 0
    ) {
      setShowChecklistSoftGate(true);
      return;
    }
    void continueToComplete();
  };

  /** Last stop before the completion dialog: AI notes nobody has read yet. */
  const continueToComplete = async () => {
    setCheckingAiNotes(true);
    try {
      const rows = await fetchUnreviewedAiNotes();
      if (rows.length > 0) {
        setAiNotesToReview(rows.length);
        return;
      }
    } catch {
      // Offline or an older server: the check is a reminder, never a block.
    } finally {
      setCheckingAiNotes(false);
    }
    setShowCompleteDialog(true);
  };

  const propertyRoomCountsSnapshot =
    (inspection as Inspection & { propertyRoomCountsSnapshot?: PropertyRoomCountsSnapshot | null })
      ?.propertyRoomCountsSnapshot ?? null;
  const propertyRoomsSnapshot = (
    inspection as Inspection & {
      propertyRoomsSnapshot?: {
        rooms?: Array<{
          id: string;
          name: string;
          widthMm?: number | null;
          lengthMm?: number | null;
        }>;
      } | null;
    }
  )?.propertyRoomsSnapshot ?? null;
  const propertyRoomInstances = (
    (inspection?.templateSnapshotJson as any)?.propertyRoomInstances as
      | Array<{ roomId: string; sectionRef: string; title: string }>
      | undefined
  ) || [];
  const roomsLockedFromProperty =
    !!propertyRoomCountsSnapshot || (propertyRoomsSnapshot?.rooms?.length ?? 0) > 0;

  // Fetch property details if inspection has a propertyId
  const { data: property } = useQuery<any>({
    queryKey: [`/api/properties/${inspection?.propertyId}`],
    enabled: !!inspection?.propertyId,
  });

  const propertyLayoutCounts = {
    bedroomCount:
      propertyRoomCountsSnapshot?.bedrooms ??
      (typeof property?.bedrooms === "number" ? property.bedrooms : undefined),
    bathroomCount:
      propertyRoomCountsSnapshot?.bathrooms ??
      (typeof property?.bathrooms === "number" ? property.bathrooms : undefined),
  };

  // Fetch block details if inspection has a blockId
  const { data: block } = useQuery<any>({
    queryKey: [`/api/blocks/${inspection?.blockId}`],
    enabled: !!inspection?.blockId,
  });

  // Fetch inspector details - use /api/users/:userId endpoint
  const { data: inspector } = useQuery<any>({
    queryKey: [`/api/users/${inspection?.inspectorId}`],
    enabled: !!inspection?.inspectorId,
  });

  // Prefer first/last name for signer display (never use internal username slug)
  const assignedInspector =
    inspector ||
    (inspection as any)?.inspector ||
    (inspection as any)?.clerk ||
    null;
  const resolvedInspectorName = formatSignerDisplayName(assignedInspector);

  // Fetch tenant information for property - use existing /api/properties/:id/tenants endpoint
  const { data: tenants = [] } = useQuery<any[]>({
    queryKey: [`/api/properties/${inspection?.propertyId}/tenants`],
    enabled: !!inspection?.propertyId,
  });

  // Fetch existing entries for this inspection
  const { data: existingEntries = [] } = useQuery<any[]>({
    queryKey: [`/api/inspections/${id}/entries`],
    enabled: !!id,
  });

  // Fetch most recent check-in inspection for check-out inspections
  const { data: checkInData, error: checkInError } = useQuery<{
    inspection: Inspection;
    entries: any[];
  } | null>({
    queryKey: [`/api/properties/${inspection?.propertyId}/most-recent-checkin`],
    enabled: !!inspection?.propertyId && inspection?.type === "check_out",
    retry: false,
  });

  // AI Analysis status polling
  const { data: aiAnalysisStatus } = useQuery<AIAnalysisStatus>({
    queryKey: [`/api/ai/analyze-inspection/${id}/status`],
    enabled: !!id,
    refetchInterval: (query) => {
      // Poll every 2 seconds while processing
      const status = query.state.data?.status;
      return status === "processing" ? 2000 : false;
    },
  });

  // Start AI analysis mutation
  const startAIAnalysis = useMutation({
    mutationFn: async (retryFailed: boolean | void) => {
      const response = await apiRequest(
        "POST",
        `/api/ai/analyze-inspection/${id}`,
        retryFailed ? { retryFailed: true } : undefined,
      );
      return response.json();
    },
    onSuccess: (data: any) => {
      toast({
        title: "AI Analysis Started",
        description: data.message || "Analysis is running in the background. You can continue working.",
      });
      // Start polling for status
      queryClient.invalidateQueries({ queryKey: [`/api/ai/analyze-inspection/${id}/status`] });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to start AI analysis",
        description: error.message || "Please try again",
      });
    },
  });

  const aiFailed = aiAnalysisStatus?.failed ?? [];
  const aiTotal = aiAnalysisStatus?.totalFields ?? 0;
  const aiWorked = Math.max(0, aiTotal - aiFailed.length);

  // Refetch entries when AI analysis completes
  useEffect(() => {
    if (aiAnalysisStatus?.status === "completed") {
      queryClient.invalidateQueries({ queryKey: [`/api/inspections/${id}/entries`] });
      const failed = aiAnalysisStatus.failed ?? [];
      if (failed.length > 0) {
        const total = aiAnalysisStatus.totalFields ?? 0;
        const names = failed.slice(0, 5).map((f) => f.label).join(", ");
        toast({
          variant: "destructive",
          title: `AI analysed ${Math.max(0, total - failed.length)} of ${total} items`,
          description: `Not analysed: ${names}${failed.length > 5 ? ` and ${failed.length - 5} more` : ""}. Use "Try failed items again".`,
        });
      } else {
        toast({
          title: "AI Analysis Complete",
          description: "All items with photos were analysed. Please review the AI-generated notes.",
        });
      }
    }
  }, [aiAnalysisStatus?.status, id, toast]);

  // AI-written notes nobody has edited or confirmed, as the server has them.
  const unreviewedAiNoteIds = React.useMemo(
    () =>
      new Set<string>(
        (existingEntries || [])
          .filter((entry: any) => entry?.aiNoteStatus === "unreviewed")
          .map((entry: any) => String(entry.id)),
      ),
    [existingEntries],
  );
  const [aiNotesToReview, setAiNotesToReview] = useState<number | null>(null);
  const [checkingAiNotes, setCheckingAiNotes] = useState(false);

  /** Ask the server which AI notes are still unreviewed, so unsaved typing here is not disturbed. */
  const fetchUnreviewedAiNotes = async (only?: { sectionRef: string; fieldKey: string }) => {
    const response = await apiRequest("GET", `/api/inspections/${id}/entries`);
    const rows: any[] = await response.json();
    return rows.filter(
      (row) =>
        row?.aiNoteStatus === "unreviewed" &&
        (!only || (row.sectionRef === only.sectionRef && row.fieldKey === only.fieldKey)),
    );
  };

  const confirmAiNotes = async (only?: { sectionRef: string; fieldKey: string }) => {
    try {
      const rows = await fetchUnreviewedAiNotes(only);
      if (rows.length > 0) {
        await apiRequest("POST", `/api/inspections/${id}/ai-notes/confirm`, {
          entryIds: rows.map((row) => row.id),
        });
      }
      return true;
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Could not confirm the AI notes",
        description: error?.message || "Please try again",
      });
      return false;
    }
  };

  // Load existing entries into state on mount and auto-populate property address
  useEffect(() => {
    if (!existingEntries) return;
    
    const entriesMap: Record<string, InspectionEntry> = {};
    const countsMap: Record<string, number> = {};
    
    // FIRST PASS: Extract repeatable counts from saved count entries
    // This must happen before processing regular entries to ensure counts are available
    existingEntries.forEach((entry: any) => {
      // Check if this is a repeatable count entry
      if (entry.fieldKey && entry.fieldKey.startsWith('__repeatable_count_')) {
        const sectionId = entry.fieldKey.replace('__repeatable_count_', '');
        countsMap[sectionId] = parseRepeatableCountValue(entry.valueJson, 1);
        // Don't add count entries to entriesMap - they're metadata only
      }
    });
    
    // SECOND PASS: Process regular entries and extract instance counts as fallback
    console.log('[InspectionCapture] Loading entries, total count:', existingEntries.length);
    existingEntries.forEach((entry: any) => {
      const key = `${entry.sectionRef}-${entry.fieldKey}`;
      
      // Skip count entries (already processed)
      if (entry.fieldKey && entry.fieldKey.startsWith('__repeatable_count_')) {
        return;
      }
      
      // Debug: Log all entries to see their structure
      console.log('[InspectionCapture] Processing entry:', {
        key,
        sectionRef: entry.sectionRef,
        fieldKey: entry.fieldKey,
        valueJson: entry.valueJson,
        valueJsonType: typeof entry.valueJson,
        isObject: entry.valueJson && typeof entry.valueJson === 'object',
        hasAudioUrl: entry.valueJson && typeof entry.valueJson === 'object' && 'audioUrl' in entry.valueJson
      });
      
      entriesMap[key] = {
        id: entry.id,
        sectionRef: entry.sectionRef,
        fieldKey: entry.fieldKey,
        fieldType: entry.fieldType,
        valueJson: entry.valueJson,
        note: entry.note || undefined,
        photos: entry.photos || [],
        maintenanceFlag: entry.maintenanceFlag,
        markedForReview: entry.markedForReview,
      };
      
      // Debug: Log entries with audioUrl
      if (entry.valueJson && typeof entry.valueJson === 'object' && 'audioUrl' in entry.valueJson) {
        console.log('[InspectionCapture] ✓ Loaded entry with audioUrl:', {
          key,
          sectionRef: entry.sectionRef,
          fieldKey: entry.fieldKey,
          valueJson: entry.valueJson,
          audioUrl: (entry.valueJson as any).audioUrl
        });
      }
      
      // Legacy only: "Bedrooms/Bedroom 1" → 1. Never treat UUID room ids as counts.
      const legacy = parseLegacyRepeatableInstanceNumber(entry.sectionRef);
      if (legacy) {
        if (!countsMap[legacy.sectionId] || legacy.instanceNum > countsMap[legacy.sectionId]) {
          countsMap[legacy.sectionId] = legacy.instanceNum;
        }
      }
    });
    
    // Set repeatable counts FIRST - this ensures counts are available before entries are processed
    // Property snapshot (if present) always wins over stale __repeatable_count_* rows
    const snapshotCounts = propertyRoomCountsSnapshot
      ? repeatableCountsFromPropertyLayout(
          inspection?.templateSnapshotJson as any,
          propertyRoomCountsSnapshot,
        )
      : {};
    // Floor-plan room instances win for those sections (fixes UUID-digit "Dining Room 39")
    const instanceCounts = repeatableCountsFromPropertyRoomInstances(propertyRoomInstances);
    const mergedCounts = { ...countsMap, ...snapshotCounts, ...instanceCounts };
    if (Object.keys(mergedCounts).length > 0) {
      repeatableCountsInitialized.current = true; // Mark as initialized from saved data
      setRepeatableCounts(prev => {
        const merged = { ...prev };
        Object.keys(mergedCounts).forEach(sectionId => {
          merged[sectionId] = mergedCounts[sectionId];
        });
        return merged;
      });
    }
    
    // Merge server entries, but never clobber keys with an in-flight local edit
    // (that race is what made deleted photos / cleared values reappear intermittently).
    setEntries((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [key, serverEntry] of Object.entries(entriesMap)) {
        if (pendingEntryKeysRef.current.has(key)) {
          const local = prev[key];
          if (local && !local.id && serverEntry.id) {
            next[key] = { ...local, id: serverEntry.id };
            changed = true;
          }
          // Gallery assign can grow entry.photos while a field save is in-flight.
          // Always absorb a longer server photo list so capture stays in sync.
          // Also keep non-empty local notes if a stale GET still has an empty note.
          if (local) {
            const localPhotos = Array.isArray(local.photos) ? local.photos : [];
            const serverPhotos = Array.isArray(serverEntry.photos) ? serverEntry.photos : [];
            const localNote = String(local.note || "").trim();
            const serverNote = String(serverEntry.note || "").trim();
            const absorbPhotos = serverPhotos.length > localPhotos.length;
            const keepLocalNote = Boolean(localNote && !serverNote);
            if (absorbPhotos || keepLocalNote) {
              next[key] = {
                ...local,
                id: serverEntry.id || local.id,
                photos: absorbPhotos ? serverPhotos : local.photos,
                note: keepLocalNote ? local.note : local.note,
              };
              changed = true;
            }
          }
          continue;
        }
        const oldEntry = prev[key];
        if (
          !oldEntry ||
          oldEntry.id !== serverEntry.id ||
          oldEntry.valueJson !== serverEntry.valueJson ||
          oldEntry.note !== serverEntry.note ||
          JSON.stringify(oldEntry.photos) !== JSON.stringify(serverEntry.photos) ||
          oldEntry.markedForReview !== serverEntry.markedForReview
        ) {
          // After pending clears, a late stale GET can still arrive with empty note
          // while local still has InspectAI text — keep the non-empty local note.
          const oldNote = String(oldEntry?.note || "").trim();
          const serverNote = String(serverEntry.note || "").trim();
          if (oldEntry && oldNote && !serverNote) {
            next[key] = { ...serverEntry, note: oldEntry.note };
          } else {
            next[key] = serverEntry;
          }
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [
    existingEntries,
    propertyRoomCountsSnapshot,
    inspection?.templateSnapshotJson,
    propertyRoomInstances,
  ]);

  // Parse template structure from snapshot and migrate old templates
  const rawTemplateStructure = inspection?.templateSnapshotJson as {
    sections: TemplateSection[];
  } | null;

  const templateSnapshot = inspection?.templateSnapshotJson as any;
  const showRecommendedActions = templateSnapshot?.aiIncludeRecommendedActions === true;
  const showMaintenanceIssues = templateSnapshot?.aiIncludeMaintenanceIssues === true;

  const sectionCipsFor = React.useCallback(
    (section: TemplateSection | null | undefined) =>
      getCipsForSection(templateSnapshot, section as any),
    [templateSnapshot],
  );

  // Migrate old templates: ensure all fields have both id and key.
  // Do not inject extra inspection points into existing custom sections.
  // property snapshot forces Kitchen/Living repeatable for this inspection.
  const sections = React.useMemo(() => {
    if (!rawTemplateStructure?.sections) return [] as TemplateSection[];

    const migrated = rawTemplateStructure.sections.map((section: any) => ({
      ...section,
      propertyRoomAuto: !!(section as TemplateSection).propertyRoomAuto,
      fields: (section.fields || []).map((field: any) => ({
        ...field,
        id: field.id || field.key,
        key: field.key || field.id,
      })),
    }));

    if (!propertyRoomCountsSnapshot) return migrated as TemplateSection[];

    const applied = applyPropertyCountsToTemplateSnapshot(
      { sections: migrated },
      propertyRoomCountsSnapshot,
    );
    return (applied.structure.sections || []) as TemplateSection[];
  }, [rawTemplateStructure, propertyRoomCountsSnapshot]);

  // Update entry mutation (supports concurrent edits per field via client write seq)
  type EntryWritePayload = InspectionEntry & { _clientKey?: string; _clientSeq?: number };
  const updateEntry = useMutation({
    mutationFn: async (entry: EntryWritePayload) => {
      let _clientKey = entry._clientKey;
      let _clientSeq = entry._clientSeq;
      if (!_clientKey || _clientSeq == null) {
        const started = beginEntryWrite(entry.sectionRef, entry.fieldKey);
        _clientKey = started.key;
        _clientSeq = started.seq;
      }
      const { _clientKey: _k, _clientSeq: _s, ...payload } = entry;
      // Kept here and sent by the queue: a photo still has to upload, or the connection dropped.
      const keep = () => {
        offlineQueue.enqueue({
          inspectionId: id!,
          sectionRef: payload.sectionRef,
          fieldKey: payload.fieldKey,
          fieldType: payload.fieldType,
          valueJson: payload.valueJson,
          note: payload.note,
          photos: payload.photos,
          markedForReview: payload.markedForReview,
        });
        keepOnScreen(payload.sectionRef, payload.fieldKey);
        setPendingCount(offlineQueue.getPendingCount());
        return { saved: null, _clientKey: _clientKey!, _clientSeq: _clientSeq!, payload };
      };
      if (offlineQueue.mustQueue({ inspectionId: id!, ...payload })) return keep();
      let response: Response;
      try {
        response = await fetch(`/api/inspection-entries`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            inspectionId: id,
            ...payload,
          }),
        });
      } catch {
        return keep();
      }
      if (!response.ok) throw new Error(await response.text());
      const saved = await response.json();
      return { saved, _clientKey: _clientKey!, _clientSeq: _clientSeq!, payload };
    },
    onSuccess: (result) => {
      const { saved, _clientKey, _clientSeq, payload } = result;
      const latestSeq = entryWriteSeqRef.current[_clientKey] || 0;

      // An older in-flight save finished after a newer local edit (e.g. upload then delete).
      // Re-save the latest local state so the server cannot resurrect deleted photos/values.
      if (_clientSeq !== latestSeq) {
        const latestLocal = entriesRef.current[_clientKey];
        if (latestLocal) {
          const retry = beginEntryWrite(latestLocal.sectionRef, latestLocal.fieldKey);
          updateEntry.mutate({
            ...latestLocal,
            _clientKey: retry.key,
            _clientSeq: retry.seq,
          });
        }
        return;
      }

      // Still waiting to be sent, so what the server has is older than what is on screen.
      if (!saved) return;

      pendingEntryKeysRef.current.delete(_clientKey);
      setEntries((prev) => {
        const local = prev[_clientKey];
        if (!local) {
          return {
            ...prev,
            [_clientKey]: {
              ...payload,
              id: saved?.id || payload.id,
              photos: payload.photos ?? [],
            },
          };
        }
        return {
          ...prev,
          [_clientKey]: {
            ...local,
            id: saved?.id || local.id,
            // Prefer union of local + server (server merge may restore gallery-assigned URLs).
            photos: mergePhotoUrlLists(local.photos, saved?.photos),
            valueJson: local.valueJson,
            note: local.note,
          },
        };
      });

      if (inspection?.status === "draft") {
        fetch(`/api/inspections/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "in_progress",
            startedAt: new Date().toISOString(),
          }),
        }).then(() => {
          queryClient.invalidateQueries({ queryKey: ["/api/inspections", id] });
          queryClient.invalidateQueries({ queryKey: ["/api/inspections"] });
        });
      }
      // Soft invalidate only — forced refetch here raced with in-flight deletes
      queryClient.invalidateQueries({ queryKey: [`/api/inspections/${id}/entries`] });
      queryClient.invalidateQueries({ queryKey: ["/api/inspections", id] });
    },
    onError: (error: Error, entry) => {
      const key = entry._clientKey || entryStorageKey(entry.sectionRef, entry.fieldKey);
      pendingEntryKeysRef.current.delete(key);
      toast({
        variant: "destructive",
        title: "Error saving field",
        description: error.message,
      });
    },
  });

  const saveInspectionEntry = (entry: InspectionEntry) => {
    const { key, seq } = beginEntryWrite(entry.sectionRef, entry.fieldKey);
    setEntries((prev) => ({ ...prev, [key]: entry }));
    updateEntry.mutate({ ...entry, _clientKey: key, _clientSeq: seq });
  };

  // Property layout snapshot wins for all room-type repeatable sections
  const propertyCountsAppliedRef = React.useRef<string | null>(null);
  useEffect(() => {
    if (!propertyRoomCountsSnapshot || !sections.length || !id) return;

    const fromProperty = repeatableCountsFromPropertyLayout(
      { sections },
      propertyRoomCountsSnapshot,
    );
    if (!Object.keys(fromProperty).length) return;

    const fingerprint = JSON.stringify(fromProperty);
    setRepeatableCounts((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [sectionId, count] of Object.entries(fromProperty)) {
        if (next[sectionId] !== count) {
          next[sectionId] = count;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    repeatableCountsInitialized.current = true;

    // Persist / repair __repeatable_count_* so gallery destinations + reloads match
    if (propertyCountsAppliedRef.current === fingerprint) return;
    propertyCountsAppliedRef.current = fingerprint;

    for (const [sectionId, count] of Object.entries(fromProperty)) {
      const countFieldKey = `__repeatable_count_${sectionId}`;
      const countEntry: InspectionEntry = {
        sectionRef: sectionId,
        fieldKey: countFieldKey,
        fieldType: "number",
        valueJson: count,
      };
      if (isOnline) {
        updateEntry.mutate(countEntry);
      } else {
        offlineQueue.enqueue({
          inspectionId: id,
          sectionRef: sectionId,
          fieldKey: countFieldKey,
          fieldType: "number",
          valueJson: count,
        });
      }
    }
  }, [propertyRoomCountsSnapshot, sections, id, isOnline, updateEntry]);

  // Initialize repeatable sections to 1 by default (only if not already set from entries / property)
  useEffect(() => {
    if (roomsLockedFromProperty) return;
    if (sections.length > 0 && existingEntries && existingEntries.length === 0 && !repeatableCountsInitialized.current) {
      // Only set defaults if we have no existing entries (new inspection) and haven't initialized yet
      const defaultCounts: Record<string, number> = {};
      sections.forEach(section => {
        if (section.repeatable && !repeatableCounts[section.id]) {
          defaultCounts[section.id] = 1;
        }
      });
      if (Object.keys(defaultCounts).length > 0) {
        repeatableCountsInitialized.current = true;
        setRepeatableCounts(prev => ({ ...prev, ...defaultCounts }));
        // Also save the default counts
        Object.keys(defaultCounts).forEach(sectionId => {
          const countFieldKey = `__repeatable_count_${sectionId}`;
          const countEntry: InspectionEntry = {
            sectionRef: sectionId,
            fieldKey: countFieldKey,
            fieldType: 'number',
            valueJson: defaultCounts[sectionId],
          };
          if (isOnline) {
            updateEntry.mutate(countEntry);
          } else {
            offlineQueue.enqueue({
              inspectionId: id!,
              sectionRef: sectionId,
              fieldKey: countFieldKey,
              fieldType: 'number',
              valueJson: defaultCounts[sectionId],
            });
          }
        });
      }
    }
  }, [sections, existingEntries, repeatableCounts, isOnline, updateEntry, id, roomsLockedFromProperty]);

  // Server-side copy mutation
  const copyFromCheckIn = useMutation({
    mutationFn: async (data: { copyImages: boolean; copyNotes: boolean }) => {
      const response = await apiRequest("POST", `/api/inspections/${id}/copy-from-checkin`, data);
      return response.json();
    },
    onSuccess: async (data) => {
      console.log('[Copy] Server response:', data);
      
      if (data.modifiedImageKeys?.length) {
        setCopiedImageKeys(prev => {
          const next = new Set(prev);
          data.modifiedImageKeys.forEach((k: string) => next.add(k));
          return next;
        });
      }
      if (data.modifiedNoteKeys?.length) {
        setCopiedNoteKeys(prev => {
          const next = new Set(prev);
          data.modifiedNoteKeys.forEach((k: string) => next.add(k));
          return next;
        });
      }

      // Invalidate and refetch entries to get updated data
      queryClient.invalidateQueries({ queryKey: [`/api/inspections/${id}/entries`] });
      if (inspection?.propertyId) {
        queryClient.invalidateQueries({
          queryKey: [`/api/properties/${inspection.propertyId}/most-recent-checkin`],
        });
      }

      // Wait a bit for the server to finish processing, then refetch
      setTimeout(async () => {
        const result = await queryClient.refetchQueries({ 
          queryKey: [`/api/inspections/${id}/entries`] 
        });
        console.log('[Copy] Refetched entries result:', result);
      }, 500);

      toast({
        title: "Data copied",
        description: "Successfully copied data from previous check-in",
      });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Copy failed",
        description: error.message
      });
    }
  });

  // Copy images from check-in when checkbox is checked
  useEffect(() => {
    if (!checkInData || !checkInData.entries || !inspection || inspection.type !== "check_out") {
      return;
    }

    if (copyImages) {
      // Trigger server-side copy
      copyFromCheckIn.mutate({ copyImages: true, copyNotes: false });
    } else {
      // If unchecked, remove copied images locally
      if (copiedImageKeys.size > 0) {
        setEntries((currentEntries) => {
          const updatedEntries = { ...currentEntries };
          const entriesToSave: InspectionEntry[] = [];

          // Collect all check-in photos for robust removal
          const allCheckInPhotos = new Set(checkInData.entries.flatMap((e: any) => e.photos || []));

          copiedImageKeys.forEach((key) => {
            const existingEntry = updatedEntries[key];
            if (existingEntry && existingEntry.photos) {
              // Remove photos that exist in check-in
              const newPhotos = existingEntry.photos.filter((photo: string) => !allCheckInPhotos.has(photo));

              if (newPhotos.length !== existingEntry.photos.length) {
                const newEntry: InspectionEntry = {
                  ...existingEntry,
                  photos: newPhotos,
                };
                updatedEntries[key] = newEntry;
                entriesToSave.push(newEntry);
              }
            }
          });

          // Save updated entries
          entriesToSave.forEach((entry) => {
            updateEntry.mutate(entry);
          });

          setCopiedImageKeys(new Set());
          return updatedEntries;
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copyImages]);

  // Copy notes from check-in when checkbox is checked
  useEffect(() => {
    if (!checkInData || !checkInData.entries || !inspection || inspection.type !== "check_out") {
      return;
    }

    if (copyNotes) {
      // Trigger server-side copy
      copyFromCheckIn.mutate({ copyImages: false, copyNotes: true });
    } else {
      // If unchecked, remove copied notes
      if (copiedNoteKeys.size > 0) {
        setEntries((currentEntries) => {
          const updatedEntries = { ...currentEntries };
          const entriesToSave: InspectionEntry[] = [];

          // Collect all check-in notes
          const allCheckInNotes = new Set(checkInData.entries.map((e: any) => e.note).filter(Boolean));

          copiedNoteKeys.forEach((key) => {
            const existingEntry = updatedEntries[key];
            if (existingEntry && existingEntry.note) {
              // Clear note if it matches any check-in note
              if (allCheckInNotes.has(existingEntry.note)) {
                const newEntry: InspectionEntry = {
                  ...existingEntry,
                  note: undefined,
                };
                updatedEntries[key] = newEntry;
                entriesToSave.push(newEntry);
              }
            }
          });

          // Save updated entries
          entriesToSave.forEach((entry) => {
            updateEntry.mutate(entry);
          });

          setCopiedNoteKeys(new Set());
          return updatedEntries;
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copyNotes]);

  // Update pending count periodically
  useEffect(() => {
    const updateCount = () => {
      setPendingCount(offlineQueue.getPendingCount());
    };
    updateCount();
    const interval = setInterval(updateCount, 2000);
    return () => clearInterval(interval);
  }, []);

  // Everything went out: show what the server has again
  useEffect(() => {
    if (pendingCount > 0 || queuedEntryKeysRef.current.size === 0) return;
    queuedEntryKeysRef.current.forEach((key) => pendingEntryKeysRef.current.delete(key));
    queuedEntryKeysRef.current.clear();
    queryClient.invalidateQueries({ queryKey: [`/api/inspections/${id}/entries`] });
  }, [pendingCount, id]);

  // Auto-sync when coming online
  useEffect(() => {
    if (isOnline && pendingCount > 0 && !isSyncing) {
      handleSync();
    }
  }, [isOnline]);

  const handleSync = async () => {
    if (isSyncing || pendingCount === 0) return;
    offlineQueue.retryAll();

    setIsSyncing(true);
    try {
      const result = await offlineQueue.syncAll(apiRequest);
      if (result.success > 0) {
        toast({
          title: "Sync Complete",
          description: `${result.success} ${result.success === 1 ? 'entry' : 'entries'} synced successfully`,
        });
        queryClient.invalidateQueries({ queryKey: [`/api/inspections/${id}/entries`] });
      }
      if (result.failed > 0) {
        toast({
          variant: "destructive",
          title: "Sync Issues",
          description: `${result.failed} ${result.failed === 1 ? 'entry' : 'entries'} failed to sync`,
        });
      }
      setPendingCount(offlineQueue.getPendingCount());
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Sync Failed",
        description: "Unable to sync offline entries",
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const currentSection = sections[currentSectionIndex];

  // Auto-start inspection on first visit
  useEffect(() => {
    if (inspection && inspection.status === "scheduled" && !inspection.startedAt) {
      // Update status to in_progress
      fetch(`/api/inspections/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "in_progress",
          startedAt: new Date().toISOString(),
        }),
      }).then(() => {
        queryClient.invalidateQueries({ queryKey: ["/api/inspections", id] });
      });
    }
  }, [inspection, id]);

  // Progress uses the same field set the UI renders (instances × fields + CIPs).
  // Never count raw entries — orphans / __repeatable_count_* inflate completed > total.
  const { totalFields, completedFields, progress, bySection } = React.useMemo(
    () =>
      computeInspectionCaptureProgress({
        sections,
        entries,
        repeatableCounts,
        propertyRoomInstances,
        templateStructure: templateSnapshot,
        excludeTenantSignatures: !tenanciesEnabled,
      }),
    [
      sections,
      entries,
      repeatableCounts,
      propertyRoomInstances,
      templateSnapshot,
      tenanciesEnabled,
    ],
  );



  // Auto-populate property address - use ref to track if already populated to prevent infinite loops
  const addressPopulatedRef = React.useRef(false);
  
  useEffect(() => {
    if (!property?.address || !sections.length || !id) return;
    
    // If already populated, don't run again
    if (addressPopulatedRef.current) return;

    // Check if entry already exists in existingEntries (from server)
    const hasExistingEntry = existingEntries.some((entry: any) => {
      const labelLower = entry.fieldKey?.toLowerCase() || "";
      return labelLower.includes("property_address") || labelLower.includes("property_address");
    });

    if (hasExistingEntry) {
      addressPopulatedRef.current = true;
      return; // Don't overwrite existing entries
    }

    // Find the property address field in the General Information section
    const generalInfoSection = sections.find(section =>
      section.title.toLowerCase().includes("general") ||
      section.id?.toLowerCase().includes("general")
    );

    if (!generalInfoSection) return;

    // Find property address field by label or common field IDs
    const addressField = generalInfoSection.fields.find(field => {
      const labelLower = field.label?.toLowerCase() || "";
      const fieldIdLower = field.id?.toLowerCase() || "";
      const fieldKeyLower = field.key?.toLowerCase() || "";

      return (
        labelLower.includes("property address") ||
        (labelLower.includes("address") && labelLower.includes("property")) ||
        fieldIdLower.includes("property_address") ||
        fieldKeyLower.includes("property_address")
      );
    });

    if (!addressField) return;

    const entryKey = `${generalInfoSection.id}-${addressField.id}`;
    
    // Check current entries state without including it in dependencies
    setEntries(prev => {
      const existingEntry = prev[entryKey];

    // Only auto-populate if the field is empty
    if (!existingEntry || !existingEntry.valueJson) {
      // Create entry directly (similar to handleFieldChange but without currentSection dependency)
      const entry: InspectionEntry = {
        sectionRef: generalInfoSection.id,
        fieldKey: addressField.id,
        fieldType: addressField.type as any,
        valueJson: property.address,
      };

        // Mark as populated
        addressPopulatedRef.current = true;

      // Save to backend if online
      if (isOnline) {
        updateEntry.mutate(entry);
      } else {
        // If offline, queue the entry
        offlineQueue.enqueue({
          inspectionId: id,
          sectionRef: generalInfoSection.id,
          fieldKey: addressField.id,
          fieldType: addressField.type,
          valueJson: property.address,
        });
        setPendingCount(offlineQueue.getPendingCount());
      }

        return {
          ...prev,
          [entryKey]: entry,
        };
      }
      
      // Mark as populated if entry already exists
      addressPopulatedRef.current = true;
      return prev;
    });
  }, [property?.address, sections, existingEntries, id, isOnline, updateEntry]);

  // Auto-populate Property Type from the property record when the field is empty
  const propertyTypePopulatedRef = React.useRef(false);

  useEffect(() => {
    if (!property?.propertyType || !sections.length || !id) return;
    if (propertyTypePopulatedRef.current) return;

    const generalInfoSection = sections.find(
      (section) =>
        section.title?.toLowerCase().includes("general") ||
        section.id?.toLowerCase().includes("general"),
    );
    if (!generalInfoSection) return;

    const propertyTypeField = generalInfoSection.fields.find((field) =>
      isPropertyTypeField(field),
    );
    if (!propertyTypeField) return;

    const matched = matchPropertyTypeToOption(
      property.propertyType,
      propertyTypeField.options,
    );
    if (!matched) {
      propertyTypePopulatedRef.current = true;
      return;
    }

    const entryKey = `${generalInfoSection.id}-${propertyTypeField.id}`;
    const hasExistingEntry = existingEntries.some(
      (entry: any) =>
        entry.sectionRef === generalInfoSection.id &&
        entry.fieldKey === propertyTypeField.id &&
        entry.valueJson != null &&
        entry.valueJson !== "",
    );
    if (hasExistingEntry) {
      propertyTypePopulatedRef.current = true;
      return;
    }

    setEntries((prev) => {
      const existingEntry = prev[entryKey];
      if (existingEntry?.valueJson != null && existingEntry.valueJson !== "") {
        propertyTypePopulatedRef.current = true;
        return prev;
      }

      const entry: InspectionEntry = {
        sectionRef: generalInfoSection.id,
        fieldKey: propertyTypeField.id,
        fieldType: (propertyTypeField.type as any) || "select",
        valueJson: matched,
      };
      propertyTypePopulatedRef.current = true;

      if (isOnline) {
        updateEntry.mutate(entry);
      } else {
        offlineQueue.enqueue({
          inspectionId: id,
          sectionRef: generalInfoSection.id,
          fieldKey: propertyTypeField.id,
          fieldType: propertyTypeField.type || "select",
          valueJson: matched,
        });
        setPendingCount(offlineQueue.getPendingCount());
      }

      return {
        ...prev,
        [entryKey]: entry,
      };
    });
  }, [property?.propertyType, sections, existingEntries, id, isOnline, updateEntry]);

  useEffect(() => {
    const syncCountToSection = (
      found: ReturnType<typeof findBedroomCountField>,
      roomType: "bedrooms" | "bathrooms",
    ) => {
      if (!found) return;
      const targetSection = sections.find(
        (section) =>
          (section.repeatable ||
            matchSectionToRoomType(section) === roomType) &&
          matchSectionToRoomType(section) === roomType,
      );
      if (!targetSection) return;

      const countEntry = entries[`${found.section.id}-${found.field.id}`];
      const rawValue =
        typeof countEntry?.valueJson === "object" && countEntry?.valueJson !== null
          ? (countEntry.valueJson as any).value
          : countEntry?.valueJson;
      const parsedCount = Number(rawValue);
      if (!Number.isFinite(parsedCount) || parsedCount < 1) return;

      const desiredCount = Math.max(1, Math.min(50, Math.floor(parsedCount)));
      const currentCount = repeatableCounts[targetSection.id] ?? 1;
      if (currentCount !== desiredCount) {
        handleRepeatableCountChange(targetSection.id, desiredCount);
      }
    };

    syncCountToSection(findBedroomCountField(sections), "bedrooms");
    syncCountToSection(findBathroomCountField(sections), "bathrooms");
  }, [entries, sections, repeatableCounts]);

  // Handle repeatable count change (also used when user overrides floor-plan counts)
  const handleRepeatableCountChange = (sectionId: string, count: number) => {
    const newCount = Math.max(1, Math.min(50, count)); // Limit between 1 and 50
    const prevCount = repeatableCounts[sectionId] ?? 1;
    
    setRepeatableCounts(prev => ({
      ...prev,
      [sectionId]: newCount,
    }));
    
    // Save repeatable count as a special entry to persist it
    const countFieldKey = `__repeatable_count_${sectionId}`;
    const countEntryKey = `${sectionId}-${countFieldKey}`;
    const countEntry: InspectionEntry = {
      sectionRef: sectionId,
      fieldKey: countFieldKey,
      fieldType: 'number',
      valueJson: newCount,
    };
    
    // Update local state
    setEntries(prev => ({
      ...prev,
      [countEntryKey]: countEntry,
    }));
    
    // Save to backend
    if (isOnline) {
      updateEntry.mutate(countEntry);
    } else {
      offlineQueue.enqueue({
        inspectionId: id!,
        sectionRef: sectionId,
        fieldKey: countFieldKey,
        fieldType: 'number',
        valueJson: newCount,
      });
      setPendingCount(offlineQueue.getPendingCount());
    }
    
    // If count is reduced, remove entries for instances beyond the new count
    if (newCount < prevCount) {
      setEntries(prev => {
        const updated = { ...prev };
        const section = sections.find(s => s.id === sectionId);
        if (section) {
          // Remove entries for instances beyond new count
          for (let i = newCount + 1; i <= prevCount; i++) {
            const instanceName = `${section.title} ${i}`;
            section.fields.forEach(field => {
              const entryKey = `${sectionId}/${instanceName}-${field.id}`;
              delete updated[entryKey];
            });
          }
        }
        return updated;
      });
    }
  };

  // Auto-fill "Number of Bedrooms" on check-out from the latest check-in (same property)
  useEffect(() => {
    if (!inspection || inspection.type !== "check_out" || !id) return;
    if (roomsLockedFromProperty) return;
    if (!checkInData?.entries?.length) return;
    if (!sections.length) return;

    const foundBedroom = findBedroomCountField(sections);
    const bedroomsSection = sections.find(
      (section) => matchSectionToRoomType(section) === "bedrooms",
    );
    if (!foundBedroom || !bedroomsSection) return;

    const alreadySaved = existingEntries.some((e: any) => {
      if (e.sectionRef !== foundBedroom.section.id || e.fieldKey !== foundBedroom.field.id) {
        return false;
      }
      const n = entryNumericFieldValue(e.valueJson);
      return n != null && n >= 1;
    });
    if (alreadySaved) {
      bedroomCountSeededFromCheckInRef.current = true;
      return;
    }
    if (bedroomCountSeededFromCheckInRef.current) return;

    const checkInBedroomEntry = checkInData.entries.find((e: any) => {
      const fk = String(e.fieldKey || "").toLowerCase();
      const ft = String(e.fieldType || "").toLowerCase();
      return fk.includes("num_bedroom") || ft === "auto_bedroom_count";
    });
    if (!checkInBedroomEntry) {
      bedroomCountSeededFromCheckInRef.current = true;
      return;
    }

    const raw = entryNumericFieldValue(checkInBedroomEntry.valueJson);
    if (raw == null || raw < 1 || !Number.isFinite(raw)) {
      bedroomCountSeededFromCheckInRef.current = true;
      return;
    }

    const desiredCount = Math.max(1, Math.min(50, Math.floor(raw)));
    const valueJson =
      typeof checkInBedroomEntry.valueJson === "object" &&
      checkInBedroomEntry.valueJson !== null &&
      "value" in checkInBedroomEntry.valueJson
        ? { ...(checkInBedroomEntry.valueJson as object), value: desiredCount }
        : desiredCount;

    const entry: InspectionEntry = {
      sectionRef: foundBedroom.section.id,
      fieldKey: foundBedroom.field.id,
      fieldType: (foundBedroom.field.type || "number") as any,
      valueJson,
    };

    bedroomCountSeededFromCheckInRef.current = true;

    const entryKey = `${foundBedroom.section.id}-${foundBedroom.field.id}`;
    setEntries((prev) => ({ ...prev, [entryKey]: entry }));

    if (isOnline) {
      updateEntry.mutate(entry);
    } else {
      offlineQueue.enqueue({
        inspectionId: id,
        sectionRef: entry.sectionRef,
        fieldKey: entry.fieldKey,
        fieldType: entry.fieldType,
        valueJson: entry.valueJson,
      });
      setPendingCount(offlineQueue.getPendingCount());
    }
  }, [
    inspection?.id,
    inspection?.type,
    roomsLockedFromProperty,
    checkInData,
    sections,
    existingEntries,
    isOnline,
    id,
    updateEntry,
  ]);

  // Handle field value change
  const handleFieldChange = (fieldKey: string, value: any, note?: string | undefined, photos?: string[] | undefined, instanceIndex?: number) => {
    const field = currentSection.fields.find(f => f.id === fieldKey);
    if (!field) return;

    // Same instance refs as gallery destinations / renderer (incl. forced room types).
    const snapshot = inspection?.templateSnapshotJson as any;
    const forceExpand =
      !currentSection.repeatable &&
      sectionShouldExpandAsInstances(currentSection, snapshot, repeatableCounts);
    const writeInst =
      instanceIndex !== undefined
        ? listRepeatableInstances(
            snapshot,
            currentSection.id,
            repeatableCounts,
            forceExpand,
          )[instanceIndex]
        : undefined;
    const sectionRef =
      instanceIndex !== undefined
        ? writeInst?.sectionRef ||
          `${currentSection.id}/${currentSection.title} ${instanceIndex + 1}`
        : currentSection.id;
    const aliasRefs = writeInst?.aliasRefs || [];
    clearRequiredErrorForField(sectionRef, fieldKey, aliasRefs);
    
    const entryKey = `${sectionRef}-${fieldKey}`;
    // Merge UUID ↔ synthetic alias rows so writes never drop photos stored under an alias.
    const existingEntry =
      mergeEntriesAcrossRefs(entries, fieldKey, sectionRef, aliasRefs) ||
      entries[entryKey];

    // Check if this is a photo removal operation (photos array passed but possibly empty)
    const isPhotoRemoval = photos !== undefined && existingEntry?.photos && existingEntry.photos.length > 0;

    // Only save if there's a value or note/photos/audioUrl, OR if we're removing photos
    // But for progress calculation, only count as complete if value exists
    // Check if valueJson contains audio (voice notes: audioUrl or audioUrls)
    const hasAudioUrl = value && typeof value === 'object' && (
      ((value as any).audioUrl) ||
      (Array.isArray((value as any).audioUrls) && (value as any).audioUrls.length > 0)
    );
    
    if (value === null || value === undefined) {
      // If only notes/photos/audioUrl without value, still save but don't count as complete
      // Also save if we're removing photos (to persist the removal)
      if (!note && (!photos || photos.length === 0) && !isPhotoRemoval && !hasAudioUrl) {
        return; // Nothing to save
      }
    }

    const resolvedPhotos = photos !== undefined ? photos : existingEntry?.photos;

    // If offline, queue the entry
    if (!isOnline) {
      offlineQueue.enqueue({
        inspectionId: id!,
        sectionRef,
        fieldKey,
        fieldType: field.type,
        valueJson: value,
        note,
        photos: resolvedPhotos,
      });
      keepOnScreen(sectionRef, fieldKey);

      // Update local state optimistically (canonical primary only)
      setEntries((prev) => {
        const next: typeof prev = {
          ...prev,
          [entryKey]: {
            sectionRef,
            fieldKey,
            fieldType: field.type,
            valueJson: value,
            note,
            photos: resolvedPhotos,
          },
        };
        for (const alias of uniqueSectionRefs(aliasRefs)) {
          if (alias === sectionRef) continue;
          delete next[entryLookupKey(alias, fieldKey)];
          delete next[`${alias}-${fieldKey}`];
        }
        return next;
      });

      setPendingCount(offlineQueue.getPendingCount());

      toast({
        title: "Saved Offline",
        description: "Entry will sync when connection is restored",
      });
      return;
    }

    // FieldWidget passes photos=undefined for note/condition/AI edits meaning "keep
    // existing photos". Never write undefined into state — that wiped thumbnails while
    // notes (e.g. InspectAI text) remained.
    const entry: InspectionEntry = {
      id: existingEntry?.id, // Include ID if entry exists (for update)
      sectionRef,
      fieldKey,
      fieldType: field.type,
      valueJson: value,
      note,
      photos: resolvedPhotos,
      markedForReview: existingEntry?.markedForReview || false,
    };

    // Debug: Log when saving entry with audioUrl
    if (value && typeof value === 'object' && 'audioUrl' in value) {
      console.log('[InspectionCapture] Saving entry with audioUrl:', {
        entryKey,
        entryId: entry.id,
        sectionRef,
        fieldKey,
        valueJson: value,
        audioUrl: (value as any).audioUrl,
        existingEntryId: existingEntry?.id
      });
    }

    // Optimistic local + sequenced server write (blocks stale upload/delete races).
    // Drop alias keys locally — server consolidation deletes those rows.
    if (aliasRefs.length) {
      setEntries((prev) => {
        const next = { ...prev, [entryKey]: entry };
        for (const alias of uniqueSectionRefs(aliasRefs)) {
          if (alias === sectionRef) continue;
          delete next[entryLookupKey(alias, fieldKey)];
          delete next[`${alias}-${fieldKey}`];
        }
        return next;
      });
    }
    saveInspectionEntry(entry);
  };

  // Handle mark for review change
  const handleMarkedForReviewChange = async (fieldKey: string, marked: boolean, instanceIndex?: number) => {
    const snapshot = inspection?.templateSnapshotJson as any;
    const forceExpand =
      !currentSection.repeatable &&
      sectionShouldExpandAsInstances(currentSection, snapshot, repeatableCounts);
    const writeInst =
      instanceIndex !== undefined
        ? listRepeatableInstances(
            snapshot,
            currentSection.id,
            repeatableCounts,
            forceExpand,
          )[instanceIndex]
        : undefined;
    const sectionRef =
      instanceIndex !== undefined
        ? writeInst?.sectionRef ||
          `${currentSection.id}/${currentSection.title} ${instanceIndex + 1}`
        : currentSection.id;
    const entryKey = `${sectionRef}-${fieldKey}`;
    const entry =
      mergeEntriesAcrossRefs(entries, fieldKey, sectionRef, writeInst?.aliasRefs || []) ||
      entries[entryKey];

    // Update local state optimistically
    setEntries(prev => ({
      ...prev,
      [entryKey]: {
        ...prev[entryKey],
        markedForReview: marked,
      }
    }));

    if (!entry?.id) {
      // Entry doesn't exist yet - will be saved with markedForReview when created
      return;
    }

    // Update on server
    try {
      const response = await fetch(`/api/inspection-entries/${entry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markedForReview: marked }),
      });
      if (!response.ok) throw new Error(await response.text());
      queryClient.invalidateQueries({ queryKey: [`/api/inspections/${id}/entries`] });
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to update mark for review",
      });
      // Revert optimistic update
      setEntries(prev => ({
        ...prev,
        [entryKey]: {
          ...prev[entryKey],
          markedForReview: !marked,
        }
      }));
    }
  };

  const persistInspectionEntry = (entry: InspectionEntry) => {
    const entryKey = `${entry.sectionRef}-${entry.fieldKey}`;
    if (!isOnline) {
      beginEntryWrite(entry.sectionRef, entry.fieldKey);
      keepOnScreen(entry.sectionRef, entry.fieldKey);
      setEntries((prev) => ({ ...prev, [entryKey]: entry }));
      offlineQueue.enqueue({
        inspectionId: id!,
        sectionRef: entry.sectionRef,
        fieldKey: entry.fieldKey,
        fieldType: entry.fieldType,
        valueJson: entry.valueJson,
        note: entry.note,
        photos: entry.photos,
      });
      setPendingCount(offlineQueue.getPendingCount());
      toast({
        title: "Saved Offline",
        description: "Entry will sync when connection is restored",
      });
      return;
    }
    saveInspectionEntry(entry);
  };

  const handleScopedFieldChange = (
    sectionRef: string,
    field: Pick<TemplateField, "id" | "type" | "label">,
    fieldKey: string,
    value: any,
    note?: string,
    photos?: string[],
    aliasRefs: string[] = [],
  ) => {
    clearRequiredErrorForField(sectionRef, fieldKey, aliasRefs);
    const entryKey = `${sectionRef}-${fieldKey}`;
    const existingEntry =
      mergeEntriesAcrossRefs(entries, fieldKey, sectionRef, aliasRefs) ||
      entries[entryKey];
    const isPhotoRemoval =
      photos !== undefined && existingEntry?.photos && existingEntry.photos.length > 0;
    const hasAudioUrl =
      value &&
      typeof value === "object" &&
      (((value as any).audioUrl) ||
        (Array.isArray((value as any).audioUrls) && (value as any).audioUrls.length > 0));

    if (value === null || value === undefined) {
      if (!note && (!photos || photos.length === 0) && !isPhotoRemoval && !hasAudioUrl) {
        return;
      }
    }

    const entry: InspectionEntry = {
      id: existingEntry?.id,
      sectionRef,
      fieldKey,
      fieldType: field.type,
      valueJson: value,
      note,
      // undefined photos = keep existing (note/AI/condition edits must not drop images)
      photos: photos !== undefined ? photos : existingEntry?.photos,
      markedForReview: existingEntry?.markedForReview || false,
    };
    if (aliasRefs.length) {
      setEntries((prev) => {
        const next = { ...prev, [entryKey]: entry };
        for (const alias of uniqueSectionRefs(aliasRefs)) {
          if (alias === sectionRef) continue;
          delete next[entryLookupKey(alias, fieldKey)];
          delete next[`${alias}-${fieldKey}`];
        }
        return next;
      });
    }
    persistInspectionEntry(entry);
  };

  const handleScopedMarkedForReviewChange = async (
    sectionRef: string,
    fieldKey: string,
    marked: boolean,
    aliasRefs: string[] = [],
  ) => {
    const entryKey = `${sectionRef}-${fieldKey}`;
    const entry =
      mergeEntriesAcrossRefs(entries, fieldKey, sectionRef, aliasRefs) ||
      entries[entryKey];

    setEntries((prev) => ({
      ...prev,
      [entryKey]: {
        ...prev[entryKey],
        markedForReview: marked,
      },
    }));

    if (!entry?.id) return;

    try {
      const response = await fetch(`/api/inspection-entries/${entry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markedForReview: marked }),
      });
      if (!response.ok) throw new Error(await response.text());
      queryClient.invalidateQueries({ queryKey: [`/api/inspections/${id}/entries`] });
    } catch {
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to update mark for review",
      });
      setEntries((prev) => ({
        ...prev,
        [entryKey]: {
          ...prev[entryKey],
          markedForReview: !marked,
        },
      }));
    }
  };

  const handleCipCountChange = (
    sectionRef: string,
    cip: CustomInspectionPoint,
    count: number,
    aliasRefs: string[] = [],
  ) => {
    const newCount = Math.max(0, Math.min(50, Math.floor(Number(count) || 0)));
    const countFieldKey = cipCountFieldKey(cip.id);
    const countEntryKey = `${sectionRef}-${countFieldKey}`;
    const prevCount = parseCipCountValue(
      mergeEntriesAcrossRefs(entries, countFieldKey, sectionRef, aliasRefs)?.valueJson ??
        entries[countEntryKey]?.valueJson,
    );

    const countEntry: InspectionEntry = {
      id: entries[countEntryKey]?.id,
      sectionRef,
      fieldKey: countFieldKey,
      fieldType: "number",
      valueJson: newCount,
    };
    persistInspectionEntry(countEntry);

    if (newCount < prevCount) {
      setEntries((prev) => {
        const updated = { ...prev };
        for (let i = newCount + 1; i <= prevCount; i++) {
          for (const field of cip.fields || []) {
            const baseId = String(field.id || field.key || "").trim();
            if (!baseId) continue;
            const fk = cipExpandedFieldKey(cip.id, i, baseId);
            delete updated[`${sectionRef}-${fk}`];
          }
        }
        return updated;
      });
    }
  };

  const renderCipCountInputs = (
    sectionRef: string,
    sectionCips: CustomInspectionPoint[],
    aliasRefs: string[] = [],
  ) => {
    const repeatableCips = sectionCips.filter((cip) => isCipRepeatable(cip));
    if (!repeatableCips.length) return null;
    return (
      <div className="space-y-4 mb-6 pb-4 border-b border-border">
        {repeatableCips.map((cip) => {
          const countFieldKey = cipCountFieldKey(cip.id);
          const countEntryKey = `${sectionRef}-${countFieldKey}`;
          const countValue = parseCipCountValue(
            mergeEntriesAcrossRefs(entries, countFieldKey, sectionRef, aliasRefs)?.valueJson ??
              entries[countEntryKey]?.valueJson,
          );
          return (
            <div key={`cip-count-${sectionRef}-${cip.id}`} className="space-y-2 min-w-0">
              <Label htmlFor={`cip-count-${sectionRef}-${cip.id}`}>
                How many {cip.label} are there?
              </Label>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="min-h-11 min-w-11 shrink-0"
                  onClick={() => handleCipCountChange(sectionRef, cip, countValue - 1, aliasRefs)}
                  disabled={countValue <= 0}
                >
                  <Minus className="h-4 w-4" />
                </Button>
                <Input
                  id={`cip-count-${sectionRef}-${cip.id}`}
                  type="number"
                  min={0}
                  max={50}
                  value={countValue}
                  onChange={(e) => {
                    const n = parseInt(e.target.value, 10);
                    handleCipCountChange(
                      sectionRef,
                      cip,
                      Number.isFinite(n) ? n : 0,
                      aliasRefs,
                    );
                  }}
                  className="w-24 min-h-11 text-center"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="min-h-11 min-w-11 shrink-0"
                  onClick={() => handleCipCountChange(sectionRef, cip, countValue + 1, aliasRefs)}
                  disabled={countValue >= 50}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const isInspectionPointOpen = (key: string, defaultOpen: boolean) =>
    inspectionPointOpen[key] !== undefined ? inspectionPointOpen[key]! : defaultOpen;

  const setInspectionPointOpenState = (key: string, open: boolean) => {
    setInspectionPointOpen((prev) => ({ ...prev, [key]: open }));
  };

  const renderCipInstanceCards = (
    sectionRef: string,
    instanceName: string,
    sectionCips: CustomInspectionPoint[],
    pointsDefaultOpen = false,
    aliasRefs: string[] = [],
  ) => {
    if (!sectionCips.length) return null;

    const getAddress = () => {
      if (property) {
        return [property.address, property.city, property.state, property.postalCode]
          .filter(Boolean)
          .join(", ");
      }
      if (block) {
        return [block.address, block.city, block.state, block.postalCode]
          .filter(Boolean)
          .join(", ");
      }
      return "";
    };

    const getTenantNames = () =>
      resolveInspectionTenantNames(tenants, (inspection as any)?.tenantId);

    const autoContext = {
      inspectorName: resolvedInspectorName,
      address: getAddress(),
      tenantNames: getTenantNames(),
      inspectionDate: inspection?.scheduledDate
        ? new Date(inspection.scheduledDate).toISOString().split("T")[0]
        : new Date().toISOString().split("T")[0],
      bedroomCount: propertyLayoutCounts.bedroomCount,
      bathroomCount: propertyLayoutCounts.bathroomCount,
    };

    return (
      <div className="space-y-6 mt-8">
        {sectionCips.map((cip) => {
          const countFieldKey = cipCountFieldKey(cip.id);
          const count = resolveCipInstanceCount(
            cip,
            mergeEntriesAcrossRefs(entries, countFieldKey, sectionRef, aliasRefs)?.valueJson ??
              entries[`${sectionRef}-${countFieldKey}`]?.valueJson,
          );
          if (count < 1) return null;
          return Array.from({ length: count }, (_, idx) => idx + 1).map((instanceIndex) => {
            const expandedForInstance = expandCipFieldsForCount(cip, count).filter(
              (f) => f.cipInstanceIndex === instanceIndex,
            );
            const pointKey = `cip:${sectionRef}:${cip.id}:${instanceIndex}`;
            const pointOpen = isInspectionPointOpen(pointKey, pointsDefaultOpen);
            const pointTitle = cipInstanceLabel(cip.label, instanceIndex);
            return (
              <Collapsible
                key={`cip-card-${sectionRef}-${cip.id}-${instanceIndex}`}
                open={pointOpen}
                onOpenChange={(open) => setInspectionPointOpenState(pointKey, open)}
                className="border-2 rounded-xl bg-muted/30 min-w-0 overflow-hidden"
              >
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 p-3 sm:p-4 text-left hover:bg-muted/50 transition-colors"
                    data-testid={`button-toggle-cip-${cip.id}-${instanceIndex}`}
                    aria-expanded={pointOpen}
                  >
                    {pointOpen ? (
                      <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                    )}
                    <h4 className="text-base font-semibold text-primary break-words min-w-0">
                      {pointTitle}
                    </h4>
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="space-y-6 px-3 sm:px-5 pb-3 sm:pb-5">
                    {expandedForInstance.map((expanded) => {
                      const baseField = (cip.fields || []).find(
                        (f) =>
                          String(f.id || f.key || "") ===
                          parseCipExpandedFieldKey(expanded.id)?.fieldId,
                      );
                      const fieldForWidget: TemplateField = {
                        ...(baseField as TemplateField),
                        id: expanded.id,
                        key: expanded.id,
                        label: (baseField?.label as string) || expanded.label,
                      };
                      if (
                        !tenanciesEnabled &&
                        fieldForWidget.type === "signature" &&
                        isTenantSignatureField(fieldForWidget)
                      ) {
                        return null;
                      }
                      const entry =
                        mergeEntriesAcrossRefs(
                          entries,
                          expanded.id,
                          sectionRef,
                          aliasRefs,
                        ) || entries[`${sectionRef}-${expanded.id}`];
                      return (
                        <div key={expanded.id} className="min-w-0">
                          <FieldWidget
                            field={fieldForWidget}
                            value={entry?.valueJson}
                            note={entry?.note}
                            photos={entry?.photos}
                            inspectionId={id}
                            entryId={entry?.id}
                            aiNoteUnreviewed={!!entry?.id && unreviewedAiNoteIds.has(String(entry.id))}
                            onConfirmAiNote={() =>
                              void confirmAiNotes({ sectionRef: entry?.sectionRef || sectionRef, fieldKey: entry?.fieldKey || expanded.id })
                            }
                            isCheckOut={inspection?.type === "check_out"}
                            markedForReview={entry?.markedForReview || false}
                            sectionName={instanceName}
                            sectionRef={sectionRef}
                            galleryAliasRefs={aliasRefs}
                            autoContext={autoContext}
                            showRecommendedActions={showRecommendedActions}
                            showMaintenanceIssues={showMaintenanceIssues}
                            validationError={isRequiredFieldHighlighted(
                              sectionRef,
                              expanded.id,
                              aliasRefs,
                            )}
                            onChange={(value: any, note?: string, photos?: string[]) =>
                              handleScopedFieldChange(
                                sectionRef,
                                fieldForWidget,
                                expanded.id,
                                value,
                                note,
                                photos,
                                aliasRefs,
                              )
                            }
                            onMarkedForReviewChange={(marked: boolean) =>
                              handleScopedMarkedForReviewChange(
                                sectionRef,
                                expanded.id,
                                marked,
                                aliasRefs,
                              )
                            }
                            onLogMaintenance={
                              maintenanceEnabled
                                ? (fieldLabel: string, photos: string[], fieldNote?: string) => {
                                    const fieldPhotos = (
                                      photos?.length ? photos : entry?.photos || []
                                    ).filter(Boolean);
                                    setMaintenanceContext({
                                      fieldLabel,
                                      sectionTitle: instanceName,
                                      entryId: entry?.id,
                                      photos: fieldPhotos,
                                      note: fieldNote || entry?.note || undefined,
                                    });
                                    setShowMaintenanceSheet(true);
                                  }
                                : undefined
                            }
                          />
                        </div>
                      );
                    })}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            );
          });
        })}
      </div>
    );
  };

  const scrollCaptureToTop = () => {
    requestAnimationFrame(() => {
      const main = document.querySelector("main");
      if (main instanceof HTMLElement) {
        main.scrollTo({ top: 0, behavior: "smooth" });
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  };

  const sectionTabsScrollRef = useRef<HTMLDivElement>(null);
  const sectionTabButtonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  /**
   * Scroll the section tab strip so the given tab sits at the leftmost edge.
   * Uses direct scrollLeft (not scrollIntoView) so the page body does not jump,
   * and retries after focus-scroll so the browser cannot leave the tab mid-strip.
   */
  const scrollSectionTabToLeft = React.useCallback(
    (index: number, behavior: ScrollBehavior = "smooth") => {
      const container = sectionTabsScrollRef.current;
      const tab = sectionTabButtonRefs.current[index];
      if (!container || !tab) return;
      const nextLeft = Math.max(
        0,
        container.scrollLeft +
          (tab.getBoundingClientRect().left - container.getBoundingClientRect().left),
      );
      if (behavior === "smooth") {
        container.scrollTo({ left: nextLeft, behavior: "smooth" });
      } else {
        container.scrollLeft = nextLeft;
      }
    },
    [],
  );

  useEffect(() => {
    if (captureMode !== "sections") return;
    const index = currentSectionIndex;
    // Smooth pass for UX, then an instant correction after focus/layout settles.
    const frame = requestAnimationFrame(() => {
      scrollSectionTabToLeft(index, "smooth");
    });
    const correct = window.setTimeout(() => {
      scrollSectionTabToLeft(index, "auto");
    }, 80);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(correct);
    };
  }, [captureMode, currentSectionIndex, sections.length, scrollSectionTabToLeft]);

  // Navigate sections
  const goToNextSection = () => {
    if (currentSectionIndex < sections.length - 1) {
      setCurrentSectionIndex(currentSectionIndex + 1);
      scrollCaptureToTop();
    }
  };

  const goToPreviousSection = () => {
    if (currentSectionIndex > 0) {
      setCurrentSectionIndex(currentSectionIndex - 1);
      scrollCaptureToTop();
    }
  };

  const confirmDeleteInstance = async () => {
    if (!id || !instancePendingDelete) return;
    setIsDeletingInstance(true);
    try {
      const response = await fetch(`/api/inspections/${id}/section-instances/remove`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sectionRef: instancePendingDelete.sectionRef }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(
          typeof body.message === "string" ? body.message : "Failed to remove inspection point",
        );
      }
      const result = await response.json();
      const deletedRef = instancePendingDelete.sectionRef;
      const deletedSectionId = instancePendingDelete.sectionId;
      const sectionRemoved = !!result.sectionRemoved;
      const remaining = Number(result.remainingInstanceCount) || 0;
      const deletedIndex = sections.findIndex((s) => s.id === deletedSectionId);

      setEntries((prev) => {
        const next = { ...prev };
        for (const key of Object.keys(next)) {
          const entry = next[key];
          const fk = entry.fieldKey || "";
          if (entry.sectionRef === deletedRef) {
            delete next[key];
            continue;
          }
          if (
            sectionRemoved &&
            (entry.sectionRef === deletedSectionId ||
              entry.sectionRef.startsWith(`${deletedSectionId}/`) ||
              fk === `__repeatable_count_${deletedSectionId}`)
          ) {
            delete next[key];
          }
        }
        return next;
      });
      setRepeatableCounts((prev) => {
        const next = { ...prev };
        if (sectionRemoved) {
          delete next[deletedSectionId];
        } else {
          next[deletedSectionId] = Math.max(1, remaining);
        }
        return next;
      });

      await queryClient.invalidateQueries({ queryKey: ["/api/inspections", id] });
      await queryClient.invalidateQueries({ queryKey: [`/api/inspections/${id}/entries`] });
      await queryClient.invalidateQueries({
        queryKey: [`/api/inspections/${id}/gallery`],
      });

      if (sectionRemoved && deletedIndex >= 0) {
        setCurrentSectionIndex((idx) => {
          if (idx > deletedIndex) return Math.max(0, idx - 1);
          if (idx === deletedIndex) return Math.max(0, Math.min(idx, sections.length - 2));
          return idx;
        });
      }

      toast({
        title: sectionRemoved ? "Section removed" : "Inspection point removed",
        description: sectionRemoved
          ? `"${formatDisplayHeading(result.removedSectionTitle || instancePendingDelete.label)}" had no points left and was removed.`
          : `"${formatDisplayHeading(instancePendingDelete.label)}" was removed.`,
      });
      setInstancePendingDelete(null);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Could not remove inspection point",
        description: error?.message || "Please try again.",
      });
    } finally {
      setIsDeletingInstance(false);
    }
  };

  // Complete inspection
  const markInspectionComplete = async (sendToTenantForReview = false) => {
    completedHereRef.current = true;
    const response = await fetch(`/api/inspections/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        status: "completed",
        completedDate: new Date().toISOString(),
        sendToTenantForReview,
      }),
    });
    if (!response.ok) throw new Error(await response.text());
    return response.json();
  };

  const startBackgroundAIAnalysis = async (): Promise<{ started: boolean }> => {
    const statusResponse = await fetch(`/api/ai/analyze-inspection/${id}/status`, {
      credentials: "include",
    });
    const currentStatus: AIAnalysisStatus = statusResponse.ok
      ? await statusResponse.json()
      : { status: "idle", progress: 0, totalFields: 0, error: null };

    if (currentStatus.status === "completed" || currentStatus.status === "processing") {
      return { started: false };
    }

    const response = await fetch(`/api/ai/analyze-inspection/${id}`, {
      method: "POST",
      credentials: "include",
    });

    if (response.ok) {
      queryClient.invalidateQueries({ queryKey: [`/api/ai/analyze-inspection/${id}/status`] });
      return { started: true };
    }

    const errorBody = await response.json().catch(() => ({}));
    const message = typeof errorBody.message === "string" ? errorBody.message : "";

    if (response.status === 409) {
      return { started: false };
    }
    // Nothing to analyse — skip quietly (e.g. complete with AI but no photos uploaded)
    if (response.status === 400 && message.includes("No photos found")) {
      return { started: false };
    }

    throw new Error(message || "Failed to start AI analysis");
  };

  const completeInspection = useMutation({
    mutationFn: ({ sendToTenantForReview }: { sendToTenantForReview: boolean }) =>
      markInspectionComplete(sendToTenantForReview),
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Error completing inspection",
        description: error.message,
      });
    },
  });

  const shouldOfferTenantReview =
    !isTenantPerformer &&
    tenanciesEnabled &&
    (inspection?.type === "check_in" || inspection?.type === "check_out") &&
    !!inspection?.propertyId;

  const finalizeComplete = async (opts: { withAI: boolean; sendToTenant: boolean }) => {
    const missing = getRequiredIncomplete();
    if (missing.length > 0) {
      setRequiredErrorKeys(
        new Set(
          missing.flatMap((f) => [
            f.entryKey,
            ...f.aliasRefs.map((ref) => entryLookupKey(ref, f.fieldKey)),
          ]),
        ),
      );
      setShowCompleteDialog(false);
      setShowSendToTenantDialog(false);
      toast({
        variant: "destructive",
        title: "Required fields missing",
        description: formatRequiredIncompleteMessage(missing),
      });
      focusFirstRequiredIncomplete(missing);
      return;
    }

    setCompletingAction(opts.withAI ? "with-ai" : "without-ai");
    if (opts.sendToTenant) {
      setSendingToTenantAction("yes");
    } else if (shouldOfferTenantReview) {
      setSendingToTenantAction("no");
    }

    try {
      let aiStarted = false;
      if (opts.withAI) {
        if (!isOnline) {
          toast({
            variant: "destructive",
            title: "You are offline",
            description: "Connect to the internet to run AI analysis before completing.",
          });
          return;
        }
        try {
          const result = await startBackgroundAIAnalysis();
          aiStarted = result.started;
        } catch (aiError: any) {
          toast({
            variant: "destructive",
            title: "AI analysis could not start",
            description: aiError.message || "The inspection will still be completed.",
          });
        }
      }

      await completeInspection.mutateAsync({ sendToTenantForReview: opts.sendToTenant });
      setShowCompleteDialog(false);
      setShowSendToTenantDialog(false);

      const description = opts.sendToTenant
        ? "Sent to the tenant for review and signature."
        : aiStarted
          ? "AI analysis is running in the background on this report."
          : "All entries have been saved successfully.";

      toast({
        title: "Inspection completed",
        description,
      });
      navigate(inspectionsListPath);
    } catch {
      // Error toast handled by mutation
    } finally {
      setCompletingAction(null);
      setSendingToTenantAction(null);
    }
  };

  const handleCompleteWithoutAI = () => {
    if (shouldOfferTenantReview) {
      setPendingCompleteWithAI(false);
      setShowCompleteDialog(false);
      setShowSendToTenantDialog(true);
      return;
    }
    void finalizeComplete({ withAI: false, sendToTenant: false });
  };

  const handleCompleteWithAI = () => {
    if (!isOnline) {
      toast({
        variant: "destructive",
        title: "You are offline",
        description: "Connect to the internet to run AI analysis before completing.",
      });
      return;
    }
    if (shouldOfferTenantReview) {
      setPendingCompleteWithAI(true);
      setShowCompleteDialog(false);
      setShowSendToTenantDialog(true);
      return;
    }
    void finalizeComplete({ withAI: true, sendToTenant: false });
  };

  if (isLoading) {
    return isTenantPerformer ? (
      <TenantLoading variant="form" />
    ) : (
      <div className="container mx-auto px-4 py-8 space-y-6">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-[500px] w-full" />
      </div>
    );
  }

  if (!inspection) {
    return (
      <div className="container mx-auto px-4 py-8">
        <Card>
          <CardContent className="p-8 text-center">
            <AlertCircle className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
            <h2 className="text-2xl font-semibold mb-2">Inspection not found</h2>
            <p className="text-muted-foreground mb-6">
              The inspection you're looking for doesn't exist or has been removed.
            </p>
            <Button onClick={() => navigate(inspectionsListPath)} data-testid="button-back-to-inspections">
              Back to Inspections
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!rawTemplateStructure || sections.length === 0) {
    return (
      <div className="container mx-auto px-4 py-8">
        <Card>
          <CardContent className="p-8 text-center">
            <AlertCircle className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
            <h2 className="text-2xl font-semibold mb-2">No template available</h2>
            <p className="text-muted-foreground mb-6">
              This inspection doesn't have a template structure to fill out.
            </p>
            <Button onClick={() => navigate(inspectionsListPath)} data-testid="button-back-to-inspections">
              Back to Inspections
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className={cn("container mx-auto min-w-0 space-y-4 sm:space-y-6", pagePad, isTenantPerformer && "tp-page")}>
      {/* Header */}
      {isTenantPerformer ? (
        <TenantPageHeader
          title="Inspection Capture"
          subtitle={`${inspection.propertyId ? "Property" : "Block"} inspection`}
          testId="text-inspection-title"
        />
      ) : null}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4 min-w-0">
        {isTenantPerformer ? (
          <div className="flex-1" />
        ) : (
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl md:text-3xl font-bold tracking-tight font-heading mb-1 sm:mb-2 break-words" data-testid="text-inspection-title">
            Inspection Capture
          </h1>
          <p className="text-xs sm:text-sm md:text-base text-muted-foreground">
            {inspection.propertyId ? "Property" : "Block"} Inspection
          </p>
        </div>
        )}
        {isTenantPerformer ? null : <HeaderArt />}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 md:gap-4 min-w-0">
          {/* Only show connectivity when offline — Online badge was noisy in the header */}
          {!isOnline && (
            <Badge
              variant="secondary"
              data-testid="badge-online-status"
              className="gap-2 text-xs sm:text-sm rounded-button"
            >
              <WifiOff className="w-3 h-3" />
              Offline
            </Badge>
          )}

          {/* Pending sync count */}
          {pendingCount > 0 && (
            <Badge variant="outline" data-testid="badge-pending-sync" className="text-xs sm:text-sm">
              <Cloud className="w-3 h-3 mr-1" />
              {pendingCount} pending
            </Badge>
          )}

          {/* Manual sync button */}
          {isOnline && pendingCount > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleSync}
              disabled={isSyncing}
              data-testid="button-sync"
              className="text-xs sm:text-sm h-7 sm:h-8"
            >
              {isSyncing ? "Syncing..." : "Sync"}
            </Button>
          )}

          <Badge variant="secondary" data-testid="badge-progress" className="text-xs sm:text-sm">
            {completedFields} / {totalFields} fields
          </Badge>

          {/* AI Analysis Button */}
          {aiAnalysisStatus?.status === "processing" ? (
            <Button variant="outline" disabled data-testid="button-ai-analyzing" size="sm" className="text-xs sm:text-sm h-7 sm:h-8">
              <Loader2 className="w-3 h-3 sm:w-4 sm:h-4 mr-1 sm:mr-2 animate-spin" />
              <span className="hidden sm:inline">Analysing ({aiAnalysisStatus.progress}/{aiAnalysisStatus.totalFields})</span>
              <span className="sm:hidden">Analysing</span>
            </Button>
          ) : aiAnalysisStatus?.status === "completed" && aiFailed.length > 0 ? (
            <>
              <span
                data-testid="badge-ai-partial"
                title={`Not analysed: ${aiFailed.map((f) => f.label).join(", ")}`}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs sm:text-sm font-medium tracking-normal"
                style={optionPillStyle(resolvePaletteHex("amber")) || undefined}
              >
                <span className="hidden sm:inline">AI analysed {aiWorked} of {aiTotal}</span>
                <span className="sm:hidden">AI {aiWorked}/{aiTotal}</span>
              </span>
              <Button
                variant="outline"
                size="sm"
                className="text-xs sm:text-sm h-7 sm:h-8"
                disabled={startAIAnalysis.isPending}
                onClick={() => startAIAnalysis.mutate(true)}
                data-testid="button-ai-retry-failed"
              >
                <span className="hidden sm:inline">Try failed items again</span>
                <span className="sm:hidden">Retry</span>
              </Button>
            </>
          ) : aiAnalysisStatus?.status === "completed" ? (
            <span
              data-testid="badge-ai-complete"
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs sm:text-sm font-medium tracking-normal"
              style={optionPillStyle(resolvePaletteHex("green")) || undefined}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden />
              <span className="hidden sm:inline">AI Analysis Complete</span>
              <span className="sm:hidden">AI Done</span>
            </span>
          ) : (
            <Button
              variant="brand"
              className="text-xs sm:text-sm min-h-9"
              onClick={() => startAIAnalysis.mutate()}
              disabled={startAIAnalysis.isPending || !isOnline}
              data-testid="button-analyze-report"
              size="sm"
            >
              <Sparkles className="w-3 h-3 sm:w-4 sm:h-4 mr-1 sm:mr-2" />
              <span className="hidden md:inline">{startAIAnalysis.isPending ? "Starting..." : "Analyse Report Using AI"}</span>
              <span className="md:hidden">{startAIAnalysis.isPending ? "Starting..." : "AI Analyse"}</span>
            </Button>
          )}

          {COMPLETION_CHECKLIST_INSPECTION_UI_VISIBLE && hasCompletionChecklist && (
            <Button
              variant="outline"
              onClick={scrollToChecklist}
              data-testid="button-go-to-checklist"
              size="sm"
              className="text-xs sm:text-sm min-h-9"
            >
              <ClipboardList className="w-3 h-3 sm:w-4 sm:h-4 mr-1 sm:mr-2" />
              <span className="hidden sm:inline">Checklist</span>
              <span className="sm:hidden">List</span>
              {checklistRequiredIncomplete > 0 && (
                <Badge variant="destructive" className="ml-1.5 h-5 px-1.5 text-[10px]">
                  {checklistRequiredIncomplete}
                </Badge>
              )}
            </Button>
          )}

          <Button
            variant="brand"
            onClick={requestComplete}
            disabled={completeInspection.isPending || completingAction !== null || sendingToTenantAction !== null}
            data-testid="button-complete-inspection"
            size="sm"
            className="text-xs sm:text-sm min-h-9"
          >
            <CheckCircle2 className="w-3 h-3 sm:w-4 sm:h-4 mr-1 sm:mr-2" />
            <span className="hidden sm:inline">
              {completingAction ? "Completing..." : "Complete Inspection"}
            </span>
            <span className="sm:hidden">{completingAction ? "..." : "Complete"}</span>
          </Button>
        </div>
      </div>

      <AlertDialog
        open={aiNotesToReview !== null}
        onOpenChange={(open) => {
          if (!open) setAiNotesToReview(null);
        }}
      >
        <AlertDialogContent data-testid="dialog-ai-notes-review">
          <AlertDialogHeader>
            <AlertDialogTitle>AI notes not reviewed yet</AlertDialogTitle>
            <AlertDialogDescription>
              {aiNotesToReview} note{aiNotesToReview === 1 ? "" : "s"} written by AI{" "}
              {aiNotesToReview === 1 ? "has" : "have"} not been edited or confirmed. These notes are marked
              "AI-generated" in the form. Go back to read them, or confirm that you have reviewed them all.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <AlertDialogCancel data-testid="button-ai-notes-go-back">Go back</AlertDialogCancel>
            <AlertDialogAction
              disabled={checkingAiNotes}
              onClick={async (e) => {
                e.preventDefault();
                setCheckingAiNotes(true);
                const ok = await confirmAiNotes();
                setCheckingAiNotes(false);
                if (!ok) return;
                queryClient.invalidateQueries({ queryKey: [`/api/inspections/${id}/entries`] });
                setAiNotesToReview(null);
                setShowCompleteDialog(true);
              }}
              data-testid="button-ai-notes-confirm-all"
            >
              I have reviewed them — continue
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={COMPLETION_CHECKLIST_INSPECTION_UI_VISIBLE && showChecklistSoftGate}
        onOpenChange={setShowChecklistSoftGate}
      >
        <AlertDialogContent data-testid="dialog-checklist-soft-gate">
          <AlertDialogHeader>
            <AlertDialogTitle>Completion checklist unfinished</AlertDialogTitle>
            <AlertDialogDescription>
              {checklistRequiredIncomplete} required checklist step
              {checklistRequiredIncomplete === 1 ? " is" : "s are"} still unfinished. You can finish
              them now or complete the inspection anyway.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                setShowChecklistSoftGate(false);
                void continueToComplete();
              }}
              className="bg-secondary text-secondary-foreground hover:bg-secondary/80"
              data-testid="button-soft-gate-complete-anyway"
            >
              Complete anyway
            </AlertDialogAction>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                setShowChecklistSoftGate(false);
                scrollToChecklist();
              }}
              data-testid="button-soft-gate-go-to-checklist"
            >
              Complete checklist
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showCompleteDialog} onOpenChange={(open) => {
        if (!completingAction) setShowCompleteDialog(open);
      }}>
        <AlertDialogContent data-testid="dialog-complete-inspection">
          <AlertDialogHeader>
            <AlertDialogTitle>Complete this inspection?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>
                  Once completed, this inspection cannot be edited again. Make sure all fields and photos are correct before continuing.
                </p>
                <p>
                  Would you like to analyse this inspection with AI? This uses the same full report analysis as{" "}
                  <span className="font-medium text-foreground">Analyse Report Using AI</span> and runs in the background while the inspection is marked complete.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <AlertDialogCancel disabled={completingAction !== null}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleCompleteWithoutAI();
              }}
              disabled={completingAction !== null}
              className="bg-secondary text-secondary-foreground hover:bg-secondary/80"
              data-testid="button-complete-without-ai"
            >
              {completingAction === "without-ai" ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Completing...
                </>
              ) : (
                "No, complete now"
              )}
            </AlertDialogAction>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleCompleteWithAI();
              }}
              disabled={completingAction !== null || !isOnline}
              data-testid="button-complete-with-ai"
            >
              {completingAction === "with-ai" ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Completing...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 mr-2" />
                  Yes, analyse with AI
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!instancePendingDelete}
        onOpenChange={(open) => {
          if (!open && !isDeletingInstance) setInstancePendingDelete(null);
        }}
      >
        <AlertDialogContent data-testid="dialog-delete-section-instance">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this inspection point?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  Remove{" "}
                  <span className="font-medium text-foreground">
                    {formatDisplayHeading(instancePendingDelete?.label || "")}
                  </span>{" "}
                  and its answers from this inspection. If it is the last point in the section,
                  the section tab is removed too.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeletingInstance}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmDeleteInstance();
              }}
              disabled={isDeletingInstance}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-confirm-delete-section-instance"
            >
              {isDeletingInstance ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Removing...
                </>
              ) : (
                "Remove"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={showSendToTenantDialog}
        onOpenChange={(open) => {
          if (!completingAction && !sendingToTenantAction) setShowSendToTenantDialog(open);
        }}
      >
        <AlertDialogContent data-testid="dialog-send-to-tenant">
          <AlertDialogHeader>
            <AlertDialogTitle>Send to tenant for review?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>
                  Would you like to send this inspection to the tenant for review? They will be notified in their portal and can view the report and sign the Tenant Signature field. They cannot edit other fields.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <AlertDialogCancel disabled={completingAction !== null || sendingToTenantAction !== null}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void finalizeComplete({ withAI: pendingCompleteWithAI, sendToTenant: false });
              }}
              disabled={completingAction !== null || sendingToTenantAction !== null}
              className="bg-secondary text-secondary-foreground hover:bg-secondary/80"
              data-testid="button-complete-without-tenant"
            >
              {sendingToTenantAction === "no" ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Completing...
                </>
              ) : (
                "No"
              )}
            </AlertDialogAction>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void finalizeComplete({ withAI: pendingCompleteWithAI, sendToTenant: true });
              }}
              disabled={completingAction !== null || sendingToTenantAction !== null}
              data-testid="button-complete-send-to-tenant"
            >
              {sendingToTenantAction === "yes" ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Completing...
                </>
              ) : (
                "Yes, send for review"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {id && inspection?.status !== "reviewed" && (
        <div
          ref={checklistPanelRef}
          id="completion-checklist-panel"
          style={{
            display: COMPLETION_CHECKLIST_INSPECTION_UI_VISIBLE ? undefined : "none",
          }}
        >
          <CompletionChecklistPanel
            inspectionId={id}
            readOnly={inspection?.status === "completed"}
            compact
            className="mt-4"
          />
        </div>
      )}

      {/* Copy from Previous Check-In (only for check-out inspections) - Show at top for visibility */}
      {inspection?.type === "check_out" && (
        <Card className="border-primary/20 bg-primary/5">
          <CardContent className="p-4">
            <div className="space-y-3">
              <div className="font-medium text-sm">Copy from Previous Check-In</div>
              {checkInData ? (
                <>
                  <div className="text-xs text-muted-foreground mb-3">
                    Copy data from the most recent check-in inspection ({checkInData.inspection.scheduledDate ? new Date(checkInData.inspection.scheduledDate).toLocaleDateString("en-GB", SHORT_DATE) : 'N/A'})
                  </div>
                  <div className="flex flex-wrap gap-4">
                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id="copy-images"
                        checked={copyImages}
                        onCheckedChange={(checked) => setCopyImages(checked === true)}
                      />
                      <Label htmlFor="copy-images" className="text-sm font-normal cursor-pointer">
                        Copy Images
                      </Label>
                    </div>
                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id="copy-notes"
                        checked={copyNotes}
                        onCheckedChange={(checked) => setCopyNotes(checked === true)}
                      />
                      <Label htmlFor="copy-notes" className="text-sm font-normal cursor-pointer">
                        Copy Notes
                      </Label>
                    </div>
                  </div>
                  {(copyImages || copyNotes) && (
                    <div className="text-xs text-green-600 dark:text-green-400 flex items-center gap-1 mt-2">
                      <CheckCircle2 className="w-3 h-3" />
                      {copyImages && copyNotes
                        ? "Images and notes copied from check-in inspection"
                        : copyImages
                          ? "Images copied from check-in inspection"
                          : "Notes copied from check-in inspection"}
                    </div>
                  )}
                </>
              ) : (
                <div className="text-xs text-muted-foreground">
                  No previous check-in inspection found for this property.
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* AI Analysis Progress */}
      {aiAnalysisStatus?.status === "processing" && (
        <Card className="border-primary/20 bg-primary/5">
          <CardContent className="p-4">
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-primary" />
                  AI Analysis in Progress
                </span>
                <span className="font-medium">
                  {aiAnalysisStatus.progress} / {aiAnalysisStatus.totalFields} fields
                </span>
              </div>
              <Progress
                value={(aiAnalysisStatus.progress / aiAnalysisStatus.totalFields) * 100}
                className="h-2"
                data-testid="progress-ai-analysis"
              />
              <p className="text-xs text-muted-foreground">
                You can continue working while the AI analyzes your inspection photos in the background.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* AI Analysis Error */}
      {id && <AiAnalysisProblem inspectionId={id} />}

      {/* Progress bar */}
      <Card>
        <CardContent className="p-4 sm:p-6">
          <div className="space-y-2">
            <div className="flex justify-between text-xs sm:text-sm">
              <span className="text-muted-foreground">Progress</span>
              <span className="font-medium">{Math.round(progress)}%</span>
            </div>
            <Progress value={progress} data-testid="progress-inspection" className="h-2" />
          </div>
        </CardContent>
      </Card>

      {/* Section tabs + Gallery: divider separates them; brand Gallery chrome restored */}
      <div className="flex flex-nowrap items-start gap-5 sm:gap-6 min-w-0 pb-2 -mx-3 sm:mx-0 px-3 sm:px-0">
        <div
          ref={sectionTabsScrollRef}
          className="relative flex-1 min-w-0 overflow-x-auto overflow-y-hidden flex flex-nowrap items-center gap-2 pr-3"
        >
          {sections.map((section, index) => {
            const isActive = captureMode === "sections" && index === currentSectionIndex;
            const remaining = bySection[section.id]?.remainingFields ?? 0;
            return (
            <Button
              key={section.id}
              ref={(el) => {
                sectionTabButtonRefs.current[index] = el;
              }}
              variant="ghost"
              size="sm"
              onMouseDown={(e) => {
                // Stop the browser from auto-scrolling this overflow strip on focus
                // (it leaves the tab mid-view instead of leftmost).
                e.preventDefault();
              }}
              onClick={() => {
                setCaptureMode("sections");
                setCurrentSectionIndex(index);
                scrollCaptureToTop();
                requestAnimationFrame(() => {
                  scrollSectionTabToLeft(index, "smooth");
                  window.setTimeout(() => scrollSectionTabToLeft(index, "auto"), 80);
                });
              }}
              data-testid={`button-section-${index}`}
              aria-pressed={isActive}
              title={
                remaining > 0
                  ? `${remaining} field${remaining === 1 ? "" : "s"} remaining in this section`
                  : "Section complete"
              }
              className={cn(
                "relative text-xs sm:text-sm whitespace-nowrap shrink-0 h-11 min-h-11 px-3 gap-1.5 rounded-md",
                isActive
                  ? // Match dashboard Action Required TabsTrigger: soft primary on sides + thick bottom
                    "bg-background text-foreground font-semibold shadow-sm " +
                    "ring-1 ring-primary/25 " +
                    "border border-primary/25 border-b-2 border-b-primary " +
                    "hover:bg-background hover:text-foreground"
                  : "border border-transparent bg-transparent text-muted-foreground font-medium hover:text-foreground hover:bg-background/60",
              )}
            >
              <span>{formatDisplayHeading(section.title)}</span>
              {remaining > 0 && (
                <span
                  className="inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1 rounded-full text-[10px] font-bold tabular-nums leading-none bg-amber-100 text-amber-800 ring-1 ring-amber-300/80"
                  data-testid={`badge-section-remaining-${index}`}
                  aria-label={`${remaining} remaining`}
                >
                  {remaining > 99 ? "99+" : remaining}
                </span>
              )}
            </Button>
            );
          })}
        </div>

        <div
          className="shrink-0 flex items-center pl-3 sm:pl-4 border-l border-border/70"
          role="group"
          aria-label="Inspection tools"
        >
          <Button
            type="button"
            variant="brand"
            size="sm"
            onClick={() => setCaptureMode("gallery")}
            data-testid="button-mode-gallery"
            title="Inspection photo gallery"
            aria-pressed={captureMode === "gallery"}
            className={cn(
              "group h-11 min-h-11 gap-2 pl-1.5 pr-3",
              captureMode === "gallery" &&
                "from-[#00A89A] via-[#009688] to-[#007F74]",
            )}
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-white/20 ring-1 ring-white/25 shrink-0">
              <Images className="h-3.5 w-3.5 text-white" aria-hidden />
            </span>
            <span className="tracking-wide text-xs sm:text-sm">Gallery</span>
            <ArrowRight className="h-4 w-4 text-white/95 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
          </Button>
        </div>
      </div>

      {captureMode === "gallery" && id && (
        <Card className="min-w-0">
          <CardContent className="p-4 sm:p-6">
            <InspectionGalleryPanel
              inspectionId={id}
              canEdit={inspection.status !== "completed"}
              onEntriesChanged={() => {
                queryClient.invalidateQueries({ queryKey: [`/api/inspections/${id}/entries`] });
              }}
            />
          </CardContent>
        </Card>
      )}

      {captureMode === "sections" && (
      <>
      {/* Current section */}
      {currentSection && (
        <Card className="border border-border shadow-sm min-w-0 overflow-hidden">
          <CardHeader className="p-4 sm:p-6 border-b bg-muted/30">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <CardTitle data-testid="text-section-title" className="text-lg sm:text-xl font-bold break-words">
                  {formatDisplayHeading(currentSection.title)}
                </CardTitle>
                {currentSection.description && (
                  <p className="text-sm text-muted-foreground break-words" data-testid="text-section-description">
                    {currentSection.description}
                  </p>
                )}
              </div>
              {!currentSection.repeatable && id && (
                <SectionGalleryButton
                  testId="button-section-gallery"
                  count={countSectionGallery(currentSection.id)}
                  onClick={() =>
                    setSectionGalleryScope({
                      sectionRef: currentSection.id,
                      aliasRefs: [],
                      label: formatDisplayHeading(currentSection.title),
                    })
                  }
                />
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-8 p-4 sm:p-6 pt-6 bg-muted/20">
            {/* Repeatable section count input (hidden when locked from property — instances render below) */}
            {currentSection.repeatable && !roomsLockedFromProperty && (
              <div className="p-3 sm:p-4 bg-muted/50 rounded-lg border-2 border-dashed">
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <Label htmlFor={`repeatable-count-${currentSection.id}`} className="text-base font-semibold break-words">
                    {`How many ${currentSection.title.toLowerCase()}?`}
                  </Label>
                </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="min-h-11 min-w-11 shrink-0"
                      onClick={() => {
                        const currentCount = repeatableCounts[currentSection.id] ?? 1;
                        handleRepeatableCountChange(currentSection.id, currentCount - 1);
                      }}
                      disabled={(repeatableCounts[currentSection.id] ?? 1) <= 1}
                    >
                      <Minus className="h-4 w-4" />
                    </Button>
                    <Input
                      id={`repeatable-count-${currentSection.id}`}
                      type="number"
                      min="1"
                      max="50"
                      value={repeatableCounts[currentSection.id] ?? 1}
                      onChange={(e) => {
                        const count = parseInt(e.target.value, 10) || 1;
                        handleRepeatableCountChange(currentSection.id, count);
                      }}
                      className="w-24 min-h-11 text-center"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="min-h-11 min-w-11 shrink-0"
                      onClick={() => {
                        const currentCount = repeatableCounts[currentSection.id] ?? 1;
                        handleRepeatableCountChange(currentSection.id, currentCount + 1);
                      }}
                      disabled={(repeatableCounts[currentSection.id] ?? 1) >= 50}
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                    <span className="text-sm text-muted-foreground break-words min-w-0 basis-full sm:basis-auto">
                      {(repeatableCounts[currentSection.id] ?? 1) > 0
                        ? `${repeatableCounts[currentSection.id] ?? 1} ${currentSection.title.toLowerCase()} will be created`
                        : "Enter the number of items to inspect"}
                    </span>
                  </div>
              </div>
            )}

            {/* Render fields - for repeatable / forced room-type sections (same as gallery) */}
            {(() => {
              const snapshot = inspection?.templateSnapshotJson as any;
              const expandAsInstances =
                !!currentSection.repeatable ||
                sectionShouldExpandAsInstances(
                  currentSection,
                  snapshot,
                  repeatableCounts,
                );
              return expandAsInstances && (repeatableCounts[currentSection.id] ?? 1) > 0;
            })() ? (
              // Render instances (same refs as gallery destinations)
              (() => {
                const snapshot = inspection?.templateSnapshotJson as any;
                const forceExpand =
                  !currentSection.repeatable &&
                  sectionShouldExpandAsInstances(
                    currentSection,
                    snapshot,
                    repeatableCounts,
                  );
                const repeatableInstances = listRepeatableInstances(
                  snapshot,
                  currentSection.id,
                  repeatableCounts,
                  forceExpand,
                );
                const instanceCount = Math.max(1, repeatableInstances.length || (repeatableCounts[currentSection.id] ?? 1));
                return Array.from({ length: instanceCount }).map((_, instanceIndex) => {
                const inst = repeatableInstances[instanceIndex];
                const roomInst = propertyRoomInstances.find(
                  (r) => r.sectionRef === inst?.sectionRef,
                );
                const snapRoom = propertyRoomsSnapshot?.rooms?.find(
                  (r) => r.id === roomInst?.roomId,
                );
                const instanceName =
                  inst?.sectionLabel ||
                  numberedRoomInstanceTitle(
                    roomInst?.title,
                    currentSection.title,
                    instanceIndex,
                  );
                const dimLabel = (() => {
                  if (!snapRoom?.widthMm || !snapRoom?.lengthMm) return "";
                  const area =
                    Math.round(
                      ((snapRoom.widthMm / 1000) * (snapRoom.lengthMm / 1000)) * 100,
                    ) / 100;
                  if (Math.abs(snapRoom.widthMm - snapRoom.lengthMm) < 2) {
                    return ` · ${area} m²`;
                  }
                  return ` · ${(snapRoom.widthMm / 1000).toFixed(2)} m × ${(
                    snapRoom.lengthMm / 1000
                  ).toFixed(2)} m (${area} m²)`;
                })();
                const sectionRef =
                  inst?.sectionRef ||
                  `${currentSection.id}/${currentSection.title} ${instanceIndex + 1}`;
                const aliasRefs = inst?.aliasRefs || [];
                const canDeleteInstance = inspection?.status !== "completed";
                const roomShellKey = `room:${sectionRef}`;
                const roomShellOpen = isInspectionPointOpen(roomShellKey, instanceIndex === 0);
                return (
                  <Collapsible
                    key={roomInst?.roomId || `instance-${instanceIndex}`}
                    open={roomShellOpen}
                    onOpenChange={(open) => setInspectionPointOpenState(roomShellKey, open)}
                    className="border-2 rounded-xl bg-background min-w-0 overflow-hidden"
                  >
                    <div className="flex items-start justify-between gap-3 p-3 sm:p-5 pb-0 sm:pb-0">
                      <CollapsibleTrigger asChild>
                        <button
                          type="button"
                          className="flex items-center gap-2 min-w-0 flex-1 text-left hover:opacity-90"
                          data-testid={`button-toggle-room-instance-${instanceIndex}`}
                          aria-expanded={roomShellOpen}
                        >
                          {roomShellOpen ? (
                            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                          ) : (
                            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                          )}
                          <h3 className="text-base sm:text-lg font-semibold text-primary break-words min-w-0">
                            {instanceName}
                            {dimLabel && (
                              <span className="text-sm font-normal text-muted-foreground">{dimLabel}</span>
                            )}
                          </h3>
                        </button>
                      </CollapsibleTrigger>
                      <div className="flex items-center gap-1 shrink-0">
                        {id && (
                          <SectionGalleryButton
                            compact
                            testId={`button-section-gallery-${instanceIndex}`}
                            count={countSectionGallery(sectionRef, aliasRefs)}
                            onClick={() =>
                              setSectionGalleryScope({
                                sectionRef,
                                aliasRefs,
                                label: instanceName,
                              })
                            }
                          />
                        )}
                        {canDeleteInstance && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="shrink-0 h-9 w-9 text-destructive hover:text-destructive hover:bg-destructive/10"
                            title={`Remove ${instanceName}`}
                            aria-label={`Remove ${instanceName}`}
                            data-testid={`button-delete-instance-${instanceIndex}`}
                            onClick={() =>
                              setInstancePendingDelete({
                                sectionRef,
                                label: instanceName,
                                sectionId: currentSection.id,
                              })
                            }
                          >
                            <Trash2 className="h-4 w-4" aria-hidden />
                          </Button>
                        )}
                      </div>
                    </div>
                    <CollapsibleContent>
                    <div className="space-y-8 p-3 sm:p-5 pt-3">
                    {(() => {
                      const sectionCips = sectionCipsFor(currentSection);
                      return sectionCips.length
                        ? renderCipCountInputs(sectionRef, sectionCips, aliasRefs)
                        : null;
                    })()}
                    {currentSection.fields.map((field) => {
                      if (
                        !tenanciesEnabled &&
                        field.type === "signature" &&
                        isTenantSignatureField(field)
                      ) {
                        return null;
                      }
                      const fieldSectionRef =
                        inst?.sectionRef ||
                        roomInst?.sectionRef ||
                        `${currentSection.id}/${currentSection.title} ${instanceIndex + 1}`;
                      const mergeRefs = uniqueSectionRefs(
                        fieldSectionRef,
                        aliasRefs,
                        `${currentSection.id}/${currentSection.title} ${instanceIndex + 1}`,
                        roomInst?.sectionRef,
                      );
                      // Union UUID ↔ synthetic ↔ Overview alias rows (photos + value + note).
                      const entry =
                        mergeEntriesAcrossRefs(
                          entries,
                          field.id,
                          fieldSectionRef,
                          mergeRefs.slice(1),
                        ) ||
                        mergeEntriesAcrossRefs(
                          entries,
                          (field as any).key,
                          fieldSectionRef,
                          mergeRefs.slice(1),
                        );
                      const sectionRef = fieldSectionRef;

                      const getAddress = () => {
                        if (property) {
                          return [property.address, property.city, property.state, property.postalCode]
                            .filter(Boolean).join(", ");
                        }
                        if (block) {
                          return [block.address, block.city, block.state, block.postalCode]
                            .filter(Boolean).join(", ");
                        }
                        return "";
                      };

                      const getTenantNames = () =>
                        resolveInspectionTenantNames(tenants, (inspection as any)?.tenantId);

                      const autoContext = {
                        inspectorName: resolvedInspectorName,
                        address: getAddress(),
                        tenantNames: getTenantNames(),
                        inspectionDate: inspection?.scheduledDate
                          ? new Date(inspection.scheduledDate).toISOString().split("T")[0]
                          : new Date().toISOString().split("T")[0],
                        bedroomCount: propertyLayoutCounts.bedroomCount,
                        bathroomCount: propertyLayoutCounts.bathroomCount,
                      };

                      return (
                        <div key={`${instanceIndex}-${field.id}`} className="min-w-0">
                          <FieldWidget
                            field={field}
                            value={entry?.valueJson}
                            note={entry?.note}
                            photos={entry?.photos}
                            inspectionId={id}
                            entryId={entry?.id}
                            aiNoteUnreviewed={!!entry?.id && unreviewedAiNoteIds.has(String(entry.id))}
                            onConfirmAiNote={() =>
                              void confirmAiNotes({ sectionRef: entry?.sectionRef || sectionRef, fieldKey: entry?.fieldKey || field.id })
                            }
                            isCheckOut={inspection?.type === "check_out"}
                            markedForReview={entry?.markedForReview || false}
                            sectionName={instanceName}
                            sectionRef={sectionRef}
                            galleryAliasRefs={aliasRefs}
                            autoContext={autoContext}
                            showRecommendedActions={showRecommendedActions}
                            showMaintenanceIssues={showMaintenanceIssues}
                            validationError={isRequiredFieldHighlighted(
                              sectionRef,
                              field.id,
                              aliasRefs,
                            )}
                            onChange={(value: any, note?: string, photos?: string[]) =>
                              handleFieldChange(field.id, value, note, photos, instanceIndex)
                            }
                            onMarkedForReviewChange={(marked: boolean) =>
                              handleMarkedForReviewChange(field.id, marked, instanceIndex)
                            }
                            onLogMaintenance={
                              maintenanceEnabled
                                ? (fieldLabel: string, photos: string[], fieldNote?: string) => {
                                    const fieldPhotos = (photos?.length ? photos : entry?.photos || []).filter(Boolean);
                                    setMaintenanceContext({
                                      fieldLabel,
                                      sectionTitle: instanceName,
                                      entryId: entry?.id,
                                      photos: fieldPhotos,
                                      note: fieldNote || entry?.note || undefined,
                                    });
                                    setShowMaintenanceSheet(true);
                                  }
                                : undefined
                            }
                          />
                        </div>
                      );
                    })}
                    {(() => {
                      const cipSectionRef =
                        inst?.sectionRef ||
                        roomInst?.sectionRef ||
                        `${currentSection.id}/${currentSection.title} ${instanceIndex + 1}`;
                      const sectionCips = sectionCipsFor(currentSection);
                      return sectionCips.length
                        ? renderCipInstanceCards(
                            cipSectionRef,
                            instanceName,
                            sectionCips,
                            isGeneralInformationSection(currentSection),
                            aliasRefs,
                          )
                        : null;
                    })()}
                    </div>
                    </CollapsibleContent>
                  </Collapsible>
                );
                });
              })()
            ) : !sectionShouldExpandAsInstances(
                currentSection,
                inspection?.templateSnapshotJson as any,
                repeatableCounts,
              ) ? (
              <>
                {(() => {
                  const sectionCips = sectionCipsFor(currentSection);
                  return sectionCips.length
                    ? renderCipCountInputs(currentSection.id, sectionCips)
                    : null;
                })()}
              {currentSection.fields.map((field) => {
                if (
                  !tenanciesEnabled &&
                  field.type === "signature" &&
                  isTenantSignatureField(field)
                ) {
                  return null;
                }
                const entryKey = `${currentSection.id}-${field.id}`;
                const entry = entries[entryKey];

                const getAddress = () => {
                  if (property) {
                    return [property.address, property.city, property.state, property.postalCode]
                      .filter(Boolean).join(", ");
                  }
                  if (block) {
                    return [block.address, block.city, block.state, block.postalCode]
                      .filter(Boolean).join(", ");
                  }
                  return "";
                };

                const getTenantNames = () =>
                  resolveInspectionTenantNames(tenants, (inspection as any)?.tenantId);

                const autoContext = {
                  inspectorName: resolvedInspectorName,
                  address: getAddress(),
                  tenantNames: getTenantNames(),
                  inspectionDate: inspection?.scheduledDate
                    ? new Date(inspection.scheduledDate).toISOString().split("T")[0]
                    : new Date().toISOString().split("T")[0],
                  bedroomCount: propertyLayoutCounts.bedroomCount,
                  bathroomCount: propertyLayoutCounts.bathroomCount,
                };

                return (
                  <div key={field.id} className="min-w-0">
                    <FieldWidget
                      field={field}
                      value={entry?.valueJson}
                      note={entry?.note}
                      photos={entry?.photos}
                      inspectionId={id}
                      entryId={entry?.id}
                      aiNoteUnreviewed={!!entry?.id && unreviewedAiNoteIds.has(String(entry.id))}
                      onConfirmAiNote={() =>
                        void confirmAiNotes({ sectionRef: entry?.sectionRef || currentSection.id, fieldKey: entry?.fieldKey || field.id })
                      }
                      isCheckOut={inspection?.type === "check_out"}
                      markedForReview={entry?.markedForReview || false}
                      sectionName={currentSection.title}
                      sectionRef={currentSection.id}
                      galleryAliasRefs={[]}
                      disabled={false}
                      autoContext={autoContext}
                      showRecommendedActions={showRecommendedActions}
                      showMaintenanceIssues={showMaintenanceIssues}
                      validationError={isRequiredFieldHighlighted(
                        currentSection.id,
                        field.id,
                      )}
                      onChange={(value: any, note?: string, photos?: string[]) => {
                        handleFieldChange(field.id, value, note, photos);
                      }}
                      onMarkedForReviewChange={(marked: boolean) =>
                        handleMarkedForReviewChange(field.id, marked)
                      }
                      onLogMaintenance={
                        maintenanceEnabled
                          ? (fieldLabel: string, photos: string[], fieldNote?: string) => {
                              const fieldPhotos = (photos?.length ? photos : entry?.photos || []).filter(Boolean);
                              setMaintenanceContext({
                                fieldLabel,
                                sectionTitle: currentSection.title,
                                entryId: entry?.id,
                                photos: fieldPhotos,
                                note: fieldNote || entry?.note || undefined,
                              });
                              setShowMaintenanceSheet(true);
                            }
                          : undefined
                      }
                    />
                  </div>
                );
              })}
                {(() => {
                  const sectionCips = sectionCipsFor(currentSection);
                  return sectionCips.length
                    ? renderCipInstanceCards(
                        currentSection.id,
                        currentSection.title,
                        sectionCips,
                        isGeneralInformationSection(currentSection),
                      )
                    : null;
                })()}
              </>
            ) : null}
          </CardContent>
        </Card>
      )}

      {/* Navigation buttons */}
      <div className="flex flex-wrap justify-between gap-2">
        <Button
          variant="outline"
          className="min-h-11 flex-1 sm:flex-none"
          onClick={goToPreviousSection}
          disabled={currentSectionIndex === 0}
          data-testid="button-previous-section"
        >
          <ChevronLeft className="w-4 h-4 mr-2 shrink-0" />
          Previous
        </Button>
        <Button
          variant="brand"
          className="min-h-11 flex-1 sm:flex-none"
          onClick={goToNextSection}
          disabled={currentSectionIndex === sections.length - 1}
          data-testid="button-next-section"
        >
          Next
          <ChevronRight className="w-4 h-4 ml-2 shrink-0" />
        </Button>
      </div>
      </>
      )}

      <Dialog
        open={!!sectionGalleryScope}
        onOpenChange={(open) => {
          if (!open) setSectionGalleryScope(null);
        }}
      >
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader className="sr-only">
            <DialogTitle>
              {sectionGalleryScope
                ? `Section Gallery — ${sectionGalleryScope.label}`
                : "Section Gallery"}
            </DialogTitle>
          </DialogHeader>
          {id && sectionGalleryScope && (
            <InspectionGalleryPanel
              inspectionId={id}
              canEdit={inspection?.status !== "completed"}
              embedded
              scopeSectionRef={sectionGalleryScope.sectionRef}
              scopeAliasRefs={sectionGalleryScope.aliasRefs}
              scopeLabel={sectionGalleryScope.label}
              onEntriesChanged={() => {
                queryClient.invalidateQueries({
                  queryKey: [`/api/inspections/${id}/entries`],
                });
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Quick Actions FAB */}
      <InspectionQuickActions
        onAddAsset={() => setShowAssetSheet(true)}
        onUpdateAsset={() => setShowUpdateAssetSheet(true)}
        onLogMaintenance={maintenanceEnabled ? () => setShowMaintenanceSheet(true) : undefined}
      />

      {/* Quick Add Asset Sheet */}
      <QuickAddAssetSheet
        open={showAssetSheet}
        onOpenChange={setShowAssetSheet}
        propertyId={inspection?.propertyId || undefined}
        blockId={inspection?.blockId || undefined}
        inspectionId={id}
      />

      {/* Quick Update Asset Sheet */}
      <QuickUpdateAssetSheet
        open={showUpdateAssetSheet}
        onOpenChange={setShowUpdateAssetSheet}
        propertyId={inspection?.propertyId || undefined}
        blockId={inspection?.blockId || undefined}
        inspectionId={id}
      />

      {/* Quick Add Maintenance Sheet */}
      {maintenanceEnabled && (
      <QuickAddMaintenanceSheet
        open={showMaintenanceSheet}
        onOpenChange={(open) => {
          setShowMaintenanceSheet(open);
          if (!open) {
            setMaintenanceContext({});
          }
        }}
        propertyId={inspection?.propertyId || undefined}
        blockId={inspection?.blockId || undefined}
        inspectionId={id}
        inspectionEntryId={maintenanceContext.entryId}
        fieldLabel={maintenanceContext.fieldLabel}
        sectionTitle={maintenanceContext.sectionTitle}
        fieldNote={maintenanceContext.note}
        initialPhotos={maintenanceContext.photos}
      />
      )}
    </div>
  );
}
