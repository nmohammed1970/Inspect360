import { useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Star, Upload, Calendar, Clock, MapPin, X, Sparkles, Trash2, Save, Eye, Wrench, ZoomIn, Mic, Square, Loader2, Play } from "lucide-react";
import { GalleryPickDialog } from "@/components/inspection-gallery/GalleryPickDialog";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ModernFilePickerInline } from "@/components/ModernFilePickerInline";
import { SignatureDisplay } from "@/components/SignatureDisplay";
import { PreviewableImage } from "@/components/ImagePreview";
import { InspectionNoteSectionsView } from "@/components/InspectionNoteSectionsView";
import {
  formatInspectionNote,
  isLabeledInspectionNote,
  parseInspectionNote,
} from "@shared/inspectionNoteSections";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { extractFileUrlFromUploadResponse } from "@/lib/utils";
import SignatureCanvas from "react-signature-canvas";
import { createSignatureValue, parseSignatureValue, formatSignerDisplayName } from "@shared/signature";
import { offlineQueue, useOnlineStatus } from "@/lib/offlineQueue";
import { fileUploadSync } from "@/lib/fileUploadSync";
import { useLocale } from "@/contexts/LocaleContext";
import { LocaleDateInput } from "@/components/LocaleDateInput";
import { prepareImageForUpload } from "@/lib/compressImage";
import { formatDisplayHeading } from "@shared/propertyRooms";
import {
  fieldOptionValues,
  normalizeFieldOptions,
  resolveBooleanOptionColor,
  resolveOptionColor,
  type BooleanOptionColors,
  type FieldOption,
} from "@shared/fieldOptionColors";
import { OptionValueBadge } from "@/components/OptionValueBadge";
import { fieldAllowsMultiplePhotos } from "@shared/fieldAttachedPhotos";
import { GALLERY_FIELD_PHOTO_MAX, normalizeObjectUrl } from "@shared/inspectionGallery";

interface TemplateField {
  id: string;
  key?: string;
  label: string;
  type: string;
  required?: boolean;
  placeholder?: string;
  options?: FieldOption[];
  booleanColors?: BooleanOptionColors;
  validation?: Record<string, any>;
  dependsOn?: Record<string, any>;
  includeCondition?: boolean;
  includeCleanliness?: boolean;
  /** Optional multi-photo evidence on non-image fields. */
  allowMultiplePhotos?: boolean;
  custom?: boolean;
}

interface FieldWidgetProps {
  field: TemplateField;
  value?: any;
  note?: string;
  photos?: string[];
  inspectionId?: string;
  entryId?: string;
  isCheckOut?: boolean;
  markedForReview?: boolean;
  sectionName?: string;
  /** Template sectionRef for gallery assignment (e.g. section_bedrooms/Bedrooms 1). */
  sectionRef?: string;
  /** Alias section refs (UUID room path vs Title N) for section-scoped gallery pick. */
  galleryAliasRefs?: string[];
  /** When true, value inputs are non-editable (e.g. property-seeded bedroom count). */
  disabled?: boolean;
  autoContext?: {
    inspectorName?: string;
    address?: string;
    tenantNames?: string;
    inspectionDate?: string;
    bedroomCount?: number;
    bathroomCount?: number;
  };
  onChange: (value: any, note?: string, photos?: string[]) => void;
  onMarkedForReviewChange?: (marked: boolean) => void;
  onLogMaintenance?: (fieldLabel: string, photos: string[], note?: string) => void;
  /** Template AI setting — Recommended Actions panel (default off). */
  showRecommendedActions?: boolean;
  /** Template AI setting — Maintenance Issues panel (default off). */
  showMaintenanceIssues?: boolean;
  /** When true, highlight this field as a missing required value. */
  validationError?: boolean;
  /** Optional message under the field when validationError is set. */
  validationMessage?: string;
  /** The saved note holds AI-written text that nobody has edited or confirmed yet. */
  aiNoteUnreviewed?: boolean;
  onConfirmAiNote?: () => void;
}

export function FieldWidget({
  field,
  value,
  note,
  photos,
  inspectionId,
  entryId,
  isCheckOut,
  markedForReview,
  sectionName,
  sectionRef,
  galleryAliasRefs = [],
  disabled = false,
  autoContext,
  onChange,
  onMarkedForReviewChange,
  onLogMaintenance,
  showRecommendedActions = false,
  showMaintenanceIssues = false,
  validationError = false,
  validationMessage,
  aiNoteUnreviewed = false,
  onConfirmAiNote,
}: FieldWidgetProps) {
  // What happened to the note on this screen since it loaded; null means go by the saved record.
  const [aiTagHere, setAiTagHere] = useState<boolean | null>(null);
  const showAiTag = aiTagHere ?? aiNoteUnreviewed;
  const isOnline = useOnlineStatus();
  const locale = useLocale();
  const allowsAttachedPhotos = fieldAllowsMultiplePhotos(field);
  const isNativePhotoField = field.type === "photo" || field.type === "photo_array";
  const showsPhotoExtras = isNativePhotoField || allowsAttachedPhotos;
  // Parse value - if field includes condition/cleanliness, value might be an object
  const parseValue = (val: any) => {
    if (val && typeof val === 'object' && (field.includeCondition || field.includeCleanliness)) {
      return {
        value: val.value,
        condition: val.condition,
        cleanliness: val.cleanliness,
      };
    }
    // For non-condition/cleanliness fields, if val is an object with 'value' property,
    // extract it (this handles { value: null, audioUrl: "..." } case)
    if (val && typeof val === 'object' && 'value' in val) {
      return { value: val.value, condition: undefined, cleanliness: undefined };
    }
    return { value: val, condition: undefined, cleanliness: undefined };
  };

  const parsed = parseValue(value);
  const [localValue, setLocalValue] = useState(parsed.value);
  const [localCondition, setLocalCondition] = useState(parsed.condition);
  const [localCleanliness, setLocalCleanliness] = useState(parsed.cleanliness);
  const [localNote, setLocalNote] = useState(note || "");
  const [localPhotos, setLocalPhotos] = useState<string[]>(photos || []);
  /** When true, allow props `photos=[]` through (user just cleared locally). */
  const allowEmptyPhotosPropRef = useRef(false);
  /** When true, allow props `note=""` through (user just cleared notes locally). */
  const allowEmptyNotePropRef = useRef(false);
  /** URLs removed locally — block prop/heal resurrection until unassign+save finish. */
  const recentlyRemovedPhotoKeysRef = useRef<Set<string>>(new Set());
  const [localMarkedForReview, setLocalMarkedForReview] = useState(markedForReview || false);
  // Initialize audioUrls from valueJson (support audioUrls array or legacy audioUrl)
  const getInitialAudioUrls = (): string[] => {
    if (!value || typeof value !== 'object') return [];
    if (Array.isArray((value as any).audioUrls)) return (value as any).audioUrls;
    if ((value as any).audioUrl && typeof (value as any).audioUrl === 'string') return [(value as any).audioUrl];
    return [];
  };
  const initialAudioUrls = getInitialAudioUrls();
  const [audioUrls, setAudioUrls] = useState<string[]>(initialAudioUrls);
  const audioUrlsRef = useRef<string[]>(initialAudioUrls);

  // Update audioUrls when value prop changes (e.g., when entries load from database)
  useEffect(() => {
    if (value && typeof value === 'object' && value !== null) {
      const urls = getInitialAudioUrls();
      if (urls.length > 0 || (value as any).audioUrl === null || (value as any).audioUrls) {
        setAudioUrls((prev) => (JSON.stringify(prev) !== JSON.stringify(urls) ? urls : prev));
        audioUrlsRef.current = urls;
      }
    } else if (value === null || value === undefined) {
      setAudioUrls((prev) => (prev.length > 0 ? [] : prev));
      audioUrlsRef.current = [];
    }
  }, [value, field.includeCondition, field.includeCleanliness, field.id]);

  useEffect(() => {
    audioUrlsRef.current = audioUrls;
  }, [audioUrls]);
  const [showPhotoUpload, setShowPhotoUpload] = useState(false);
  const [showGalleryPick, setShowGalleryPick] = useState(false);
  const [galleryBusy, setGalleryBusy] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [photoUploadProgress, setPhotoUploadProgress] = useState(0);
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [videoUploadProgress, setVideoUploadProgress] = useState(0);
  const signaturePadRef = useRef<SignatureCanvas>(null);
  const [signatureCanvasKey, setSignatureCanvasKey] = useState(0);
  const [aiAnalyses, setAiAnalyses] = useState<Record<string, any>>({});
  const [analyzingPhoto, setAnalyzingPhoto] = useState<string | null>(null);
  const [analyzingField, setAnalyzingField] = useState(false);
  const [analyzingCondition, setAnalyzingCondition] = useState(false);
  const [aiConditionSuggestion, setAiConditionSuggestion] = useState<{
    condition?: string | null;
    cleanliness?: string | null;
    confidence?: string;
    notes?: string;
  } | null>(null);

  // Voice recording state (multiple recordings)
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);
  const [transcribingUrl, setTranscribingUrl] = useState<string | null>(null);
  const [isUploadingAudio, setIsUploadingAudio] = useState(false);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const { toast } = useToast();
  const { user } = useAuth();

  // Fetch Check-In reference for photo / attached-photo fields during Check-Out
  const { data: checkInReference } = useQuery({
    queryKey: inspectionId ? ["/api/inspections", inspectionId, "check-in-reference"] : ["no-check-in"],
    queryFn: async () => {
      if (!inspectionId || !isCheckOut || !showsPhotoExtras) {
        return null;
      }
      const response = await apiRequest("GET", `/api/inspections/${inspectionId}/check-in-reference`);
      return response.json();
    },
    enabled: !!inspectionId && !!isCheckOut && showsPhotoExtras,
  });

  // Find matching check-in entry for this field
  // Try matching by fieldRef first (for compatibility), then by fieldKey with mapping
  const expectedInstanceNumber = (() => {
    const match = sectionName?.match(/(\d+)\s*$/);
    return match ? Number(match[1]) : null;
  })();

  const entryMatchesInstance = (entry: any) => {
    if (expectedInstanceNumber == null) return true;
    const sectionRef = String(entry?.sectionRef || "");
    const match = sectionRef.match(/(\d+)\s*$/);
    if (!match) return false;
    return Number(match[1]) === expectedInstanceNumber;
  };

  const checkInEntry = checkInReference?.checkInEntries?.find((entry: any) => {
    if (!entryMatchesInstance(entry)) return false;

    // Direct match on fieldRef (if it exists)
    if (entry.fieldRef === field.id) return true;

    // Try field key mapping: convert check-out field key to check-in field key
    // e.g., "field_checkout_entry_door_condition" -> "field_checkin_entry_door_condition"
    const checkOutFieldKey = field.id || field.key || "";
    const mappedCheckInFieldKey = checkOutFieldKey.replace(/field_checkout_/g, "field_checkin_");
    const entryFieldKey = entry.fieldKey || entry.fieldRef || "";

    // Match if entry's fieldKey matches the mapped check-in field key
    if (entryFieldKey.toLowerCase() === mappedCheckInFieldKey.toLowerCase()) return true;

    // Also try reverse: if entry has check-in field key, map it to check-out and compare
    const mappedCheckOutFieldKey = entryFieldKey.replace(/field_checkin_/g, "field_checkout_");
    if (checkOutFieldKey.toLowerCase() === mappedCheckOutFieldKey.toLowerCase()) return true;

    return false;
  });
  const checkInPhotos = checkInEntry?.photos || [];

  // Rehydrate local state when props change (e.g., when existing entries load)
  useEffect(() => {
    const parsed = parseValue(value);
    setLocalValue(parsed.value);
    setLocalCondition(parsed.condition);
    setLocalCleanliness(parsed.cleanliness);
  }, [value]);

  useEffect(() => {
    const next = note || "";
    // Mirror the photo guard: ignore empty prop updates while local notes are
    // non-empty. Stale /entries refetches after InspectAI used to wipe Kitchen notes.
    setLocalNote((prev) => {
      const nextTrim = next.trim();
      const prevTrim = (prev || "").trim();
      if (!nextTrim && prevTrim) {
        if (allowEmptyNotePropRef.current) {
          allowEmptyNotePropRef.current = false;
          return next;
        }
        return prev;
      }
      if (next === prev) return prev;
      if (nextTrim) allowEmptyNotePropRef.current = false;
      return next;
    });
  }, [note]);

  useEffect(() => {
    const next = (photos || []).filter((url) => {
      const key = normalizeObjectUrl(url) || url;
      return !recentlyRemovedPhotoKeysRef.current.has(key);
    });
    // Ignore empty / shorter prop updates while we already show more photos —
    // stale entry refetches after note/AI saves (or gallery-assign races) used to
    // blank the grid or shrink 8 → 1. Allow shrink only when the user cleared
    // locally or the missing URLs were just removed intentionally.
    setLocalPhotos((prev) => {
      if (next.length < prev.length) {
        if (next.length === 0 && allowEmptyPhotosPropRef.current) {
          allowEmptyPhotosPropRef.current = false;
          return next;
        }
        const nextKeys = new Set(
          next.map((url) => normalizeObjectUrl(url) || url).filter(Boolean),
        );
        const removedWereIntentional = prev.every((url) => {
          const key = normalizeObjectUrl(url) || url;
          return nextKeys.has(key) || recentlyRemovedPhotoKeysRef.current.has(key);
        });
        if (!removedWereIntentional) return prev;
      }
      if (next.length > 0) allowEmptyPhotosPropRef.current = false;
      if (
        next.length === prev.length &&
        next.every((url, i) => url === prev[i])
      ) {
        return prev;
      }
      return next;
    });
  }, [photos]);

  // Cleanup recording timer and media recorder on unmount
  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
        mediaRecorderRef.current.stream?.getTracks().forEach(track => track.stop());
      }
    };
  }, []);

  useEffect(() => {
    setLocalMarkedForReview(markedForReview || false);
  }, [markedForReview]);

  // Auto-clear markedForReview when all photos are deleted
  useEffect(() => {
    if (isCheckOut && localPhotos.length === 0 && localMarkedForReview) {
      setLocalMarkedForReview(false);
      onMarkedForReviewChange?.(false);
    }
  }, [localPhotos, localMarkedForReview, isCheckOut, onMarkedForReviewChange]);

  // Track if auto-save has been triggered for this field instance
  const autoSaveTriggeredRef = useRef(false);

  // Auto-save auto-populated field values when they first render with autoContext
  useEffect(() => {
    if (!autoContext) return;
    if (autoSaveTriggeredRef.current) return;

    const isAutoField = field.type.startsWith("auto_");
    if (!isAutoField) return;

    // Get the auto-populated value
    let autoValue: string | number = "";
    switch (field.type) {
      case "auto_inspector":
        autoValue = autoContext.inspectorName || "";
        break;
      case "auto_address":
        autoValue = autoContext.address || "";
        break;
      case "auto_tenant_names":
        autoValue = autoContext.tenantNames || "";
        break;
      case "auto_inspection_date":
        autoValue = autoContext.inspectionDate || "";
        break;
      case "auto_bedroom_count":
        autoValue =
          autoContext.bedroomCount != null && Number.isFinite(autoContext.bedroomCount)
            ? autoContext.bedroomCount
            : "";
        break;
      case "auto_bathroom_count":
        autoValue =
          autoContext.bathroomCount != null && Number.isFinite(autoContext.bathroomCount)
            ? autoContext.bathroomCount
            : "";
        break;
    }

    // Wait until inspector name is resolved before locking this field
    if (field.type === "auto_inspector" && !autoValue) return;

    if (autoValue === "" || autoValue == null) {
      autoSaveTriggeredRef.current = true;
      return;
    }

    const savedValue =
      typeof value === "string"
        ? value
        : value && typeof value === "object" && "value" in value
          ? String((value as any).value ?? "")
          : value != null
            ? String(value)
            : "";

    // One-shot only: prevents Maximum update depth (#185) when parent
    // re-renders recreate autoContext/onChange and entries refetch overwrites value
    autoSaveTriggeredRef.current = true;

    if (field.type === "auto_inspector") {
      if (savedValue !== String(autoValue)) {
        setLocalValue(autoValue);
        onChange(autoValue, undefined, undefined);
      }
      return;
    }

    if (field.type === "auto_bedroom_count" || field.type === "auto_bathroom_count") {
      const savedNum = Number(savedValue);
      const autoNum = Number(autoValue);
      if (!Number.isFinite(savedNum) || savedNum < 1) {
        setLocalValue(autoNum);
        onChange({ value: autoNum }, undefined, undefined);
      }
      return;
    }

    // Tenant Name is derived from the inspection's selected tenant — correct
    // stale multi-tenant joins that were saved before tenantId was persisted.
    if (field.type === "auto_tenant_names") {
      if (savedValue !== String(autoValue)) {
        setLocalValue(autoValue);
        onChange(autoValue, undefined, undefined);
      }
      return;
    }

    // Only auto-save if there's no existing saved value
    if (!savedValue) {
      setLocalValue(autoValue);
      onChange(autoValue, undefined, undefined);
    }
  }, [
    field.type,
    autoContext?.inspectorName,
    autoContext?.address,
    autoContext?.tenantNames,
    autoContext?.inspectionDate,
    autoContext?.bedroomCount,
    autoContext?.bathroomCount,
    value,
    onChange,
  ]);

  const composeValue = (val: any, condition?: string, cleanliness?: string, explicitAudioUrls?: string[] | null) => {
    const urls = explicitAudioUrls !== undefined ? (explicitAudioUrls ?? []) : audioUrlsRef.current;

    if (field.includeCondition || field.includeCleanliness) {
      const result: any = {
        value: val,
        ...(field.includeCondition && { condition }),
        ...(field.includeCleanliness && { cleanliness }),
      };
      if (urls.length > 0) {
        result.audioUrls = urls;
        result.audioUrl = urls[0];
      }
      return result;
    }
    if (urls.length > 0) {
      if (typeof val === 'object' && val !== null) {
        return { ...val, audioUrls: urls, audioUrl: urls[0] };
      }
      return { value: val !== undefined && val !== null ? val : null, audioUrls: urls, audioUrl: urls[0] };
    }
    if (typeof val === 'object' && val !== null && ('audioUrl' in val || 'audioUrls' in val)) {
      return val;
    }
    return val;
  };

  const handleValueChange = (newValue: any) => {
    setLocalValue(newValue);
    const composedValue = composeValue(newValue, localCondition, localCleanliness, audioUrls);
    onChange(composedValue, localNote || undefined, localPhotos.length > 0 ? localPhotos : undefined);
  };

  const updateEntryWithAudioUrls = (urls: string[]) => {
    audioUrlsRef.current = urls;
    setAudioUrls(urls);
    const composedValue = composeValue(localValue, localCondition, localCleanliness, urls);
    onChange(composedValue, localNote || undefined, localPhotos.length > 0 ? localPhotos : undefined);
  };

  const handleConditionChange = (condition: string) => {
    setLocalCondition(condition);
    const composedValue = composeValue(localValue, condition, localCleanliness, audioUrls);
    onChange(composedValue, localNote || undefined, localPhotos.length > 0 ? localPhotos : undefined);
  };

  const handleCleanlinessChange = (cleanliness: string) => {
    setLocalCleanliness(cleanliness);
    const composedValue = composeValue(localValue, localCondition, cleanliness, audioUrls);
    onChange(composedValue, localNote || undefined, localPhotos.length > 0 ? localPhotos : undefined);
  };

  // Debounce note changes to prevent lag - only save after user stops typing
  const noteDebounceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleNoteChange = (newNote: string) => {
    // Update local state immediately for responsive UI
    if (!newNote.trim()) allowEmptyNotePropRef.current = true;
    else allowEmptyNotePropRef.current = false;
    setLocalNote(newNote);
    setAiTagHere(false); // editing the note counts as reviewing it

    // Clear existing timeout
    if (noteDebounceTimeoutRef.current) {
      clearTimeout(noteDebounceTimeoutRef.current);
    }

    // Debounce the save operation - wait 800ms after user stops typing
    noteDebounceTimeoutRef.current = setTimeout(() => {
      const composedValue = composeValue(localValue, localCondition, localCleanliness, audioUrlsRef.current);
      onChange(composedValue, newNote || undefined, localPhotos.length > 0 ? localPhotos : undefined);
    }, 800);
  };

  /** Append voice transcription to notes (description when structured) on a new line. */
  const appendVoiceTranscription = (existingNote: string, rawText: string) => {
    const label = `Inspector Comments: ${rawText.trim()}`.trim();
    if (!label || label === "Inspector Comments:") return existingNote;

    if (isLabeledInspectionNote(existingNote)) {
      const current = parseInspectionNote(existingNote);
      const desc = (current.description || "").trim();
      const usableDesc = desc && desc.toLowerCase() !== "none" ? desc : "";
      return formatInspectionNote({
        ...current,
        description: usableDesc ? `${usableDesc}\n${label}` : label,
      });
    }

    const existing = (existingNote || "").trim();
    return existing ? `${existing}\n${label}` : label;
  };

  const commitNoteImmediately = (newNote: string) => {
    if (noteDebounceTimeoutRef.current) {
      clearTimeout(noteDebounceTimeoutRef.current);
      noteDebounceTimeoutRef.current = null;
    }
    if (!newNote.trim()) allowEmptyNotePropRef.current = true;
    else allowEmptyNotePropRef.current = false;
    setLocalNote(newNote);
    const composedValue = composeValue(
      localValue,
      localCondition,
      localCleanliness,
      audioUrlsRef.current,
    );
    // Pass photos when present so InspectAI note saves keep the gallery list.
    // undefined means "keep existing" for note-only edits with no local photos yet.
    onChange(
      composedValue,
      newNote || undefined,
      localPhotos.length > 0 ? localPhotos : undefined,
    );
  };

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (noteDebounceTimeoutRef.current) {
        clearTimeout(noteDebounceTimeoutRef.current);
      }
    };
  }, []);

  // AI-powered condition/cleanliness suggestion for Check-Out inspections
  const triggerAiConditionSuggestion = async (photoUrl: string, currentPhotos: string[]) => {
    // Only trigger for Check-Out inspections with condition/cleanliness fields
    if (!isCheckOut || (!field.includeCondition && !field.includeCleanliness)) {
      return;
    }

    setAnalyzingCondition(true);
    setAiConditionSuggestion(null);

    try {
      // apiRequest throws on non-2xx, returns Response on success
      const response = await apiRequest("POST", "/api/ai/suggest-condition", {
        photoUrl,
        fieldLabel: field.label,
        sectionName: sectionName,
      });

      const suggestion = await response.json();
      setAiConditionSuggestion(suggestion);

      // Auto-apply the AI suggestions if confidence is high or medium
      const missing = [
        field.includeCondition && !suggestion.condition ? "condition" : null,
        field.includeCleanliness && !suggestion.cleanliness ? "cleanliness" : null,
      ].filter(Boolean);
      const rated = (field.includeCondition && suggestion.condition) || (field.includeCleanliness && suggestion.cleanliness);
      if (!rated) {
        toast({ title: "Please choose the rating yourself", description: `The AI could not judge the ${missing.join(" or ")} from this photo.` });
      } else if (suggestion.confidence !== "low") {
        const newCondition = (field.includeCondition && suggestion.condition) || localCondition;
        const newCleanliness = (field.includeCleanliness && suggestion.cleanliness) || localCleanliness;

        // Update local state immediately
        if (field.includeCondition && suggestion.condition) {
          setLocalCondition(suggestion.condition);
        }
        if (field.includeCleanliness && suggestion.cleanliness) {
          setLocalCleanliness(suggestion.cleanliness);
        }

        // Trigger onChange with AI-suggested values (use suggestion values directly, not stale state)
        const composedValue = composeValue(localValue, newCondition, newCleanliness, audioUrls);
        onChange(composedValue, localNote || undefined, currentPhotos);

        toast({
          title: "AI Suggestion Applied",
          description: missing.length
            ? `Check it before you continue. Please choose the ${missing.join(" and ")} yourself.`
            : "Check the ratings before you continue.",
        });
      } else {
        toast({
          title: "AI Suggestion Available",
          description: "Low confidence rating - please review and select manually",
        });
      }

    } catch (error: any) {
      console.error("Error getting AI condition suggestion:", error);
      toast({
        title: "AI Analysis Failed",
        description:
          error?.status === 402 || error?.status === 429
            ? error.message
            : "Could not analyze photo. Please set condition/cleanliness manually.",
        variant: "destructive",
      });
    } finally {
      setAnalyzingCondition(false);
    }
  };

  const syncPhotosToGallery = async (urls: string[]) => {
    if (!inspectionId || !urls.length || !navigator.onLine) return;
    const fieldKey = String(field.id || field.key || "").trim();
    if (!fieldKey) return;

    const normalized = urls
      .map((u) => {
        if (!u || typeof u !== "string") return null;
        if (u.startsWith("offline://") || u.startsWith("blob:")) return null;
        if (u.startsWith("/objects/")) return u.split("?")[0];
        if (u.includes("/objects/")) {
          try {
            if (u.startsWith("http://") || u.startsWith("https://")) {
              return new URL(u).pathname.split("?")[0];
            }
          } catch {
            /* fall through */
          }
          return `/objects/${u.split("/objects/")[1]?.split("?")[0] || ""}`;
        }
        return null;
      })
      .filter((u): u is string => !!u && u.startsWith("/objects/"));

    if (!normalized.length) return;

    const assign =
      sectionRef && fieldKey
        ? { sectionRef, fieldKey }
        : null;

    try {
      await apiRequest("POST", `/api/inspections/${inspectionId}/gallery/register`, {
        images: normalized.map((objectUrl) => ({ objectUrl })),
        ...(assign ? { assign } : {}),
      });
      queryClient.invalidateQueries({
        queryKey: ["/api/inspections", inspectionId, "gallery"],
      });
    } catch (e) {
      // Do NOT fall back to register-without-assign. Queue retry with assign
      // (same as mobile) so Gallery stays consistent once the destination is valid.
      console.warn("[FieldWidget] Gallery register/assign failed, queueing retry:", e);
      try {
        offlineQueue.enqueueGalleryRegister({
          inspectionId,
          images: normalized.map((objectUrl) => ({ objectUrl })),
          assign,
        });
      } catch (qe) {
        console.warn("[FieldWidget] Failed to queue gallery register:", qe);
      }
    }
  };

  const handlePhotoAdd = (photoUrl: string, opts?: { skipGallerySync?: boolean }) => {
    // Use functional updater to handle concurrent uploads correctly
    setLocalPhotos((prevPhotos) => {
      const newPhotos = [...prevPhotos, photoUrl];

      // Parent save is sequenced; do not force-refetch here — that raced with deletes
      // and could resurrect the previous photo list from a stale GET.
      setTimeout(() => {
        const composedValue = composeValue(localValue, localCondition, localCleanliness, audioUrls);
        onChange(composedValue, localNote || undefined, newPhotos);

        if (!opts?.skipGallerySync) {
          void syncPhotosToGallery([photoUrl]);
        }

        if (
          newPhotos.length === 1 &&
          isCheckOut &&
          (field.includeCondition || field.includeCleanliness)
        ) {
          triggerAiConditionSuggestion(photoUrl, newPhotos);
        }
      }, 0);

      return newPhotos;
    });

    toast({
      title: "Success",
      description: "Photo uploaded successfully",
    });
  };

  const unassignPhotoFromGallery = async (photoUrl: string) => {
    if (!inspectionId || !sectionRef) return;
    const fieldKey = field.id || (field as { key?: string }).key || "";
    if (!fieldKey) return;
    const refs = [
      sectionRef,
      ...(Array.isArray(galleryAliasRefs) ? galleryAliasRefs : []),
    ]
      .map((r) => String(r || "").trim())
      .filter(Boolean);
    try {
      await Promise.all(
        refs.map((ref) =>
          apiRequest("POST", `/api/inspections/${inspectionId}/gallery/unassign`, {
            items: [{ objectUrl: photoUrl, sectionRef: ref, fieldKey }],
          }).catch(() => null),
        ),
      );
      queryClient.invalidateQueries({
        queryKey: ["/api/inspections", inspectionId, "gallery"],
      });
    } catch (e) {
      console.warn("[FieldWidget] Gallery unassign on remove failed:", e);
    }
  };

  const handlePhotoRemove = (photoUrl: string) => {
    const targetKey = normalizeObjectUrl(photoUrl) || photoUrl;
    recentlyRemovedPhotoKeysRef.current.add(targetKey);

    // Optimistic UI — block prop/heal resurrection via recentlyRemovedPhotoKeysRef.
    let newPhotos: string[] = [];
    setLocalPhotos((prev) => {
      newPhotos = prev.filter(
        (p) => p !== photoUrl && (normalizeObjectUrl(p) || p) !== targetKey,
      );
      if (newPhotos.length === 0) allowEmptyPhotosPropRef.current = true;
      return newPhotos;
    });

    // Unassign before entry save so mergeEntryPhotosWithAssignments cannot restore it.
    void unassignPhotoFromGallery(photoUrl).finally(() => {
      const composedValue = composeValue(
        localValue,
        localCondition,
        localCleanliness,
        audioUrls,
      );
      onChange(composedValue, localNote || undefined, newPhotos);
      // Keep the block briefly so a concurrent GET heal cannot flash the photo back.
      setTimeout(() => {
        recentlyRemovedPhotoKeysRef.current.delete(targetKey);
      }, 2000);
    });
  };

  const handleInspectField = async () => {
    if (!inspectionId || localPhotos.length === 0) {
      toast({
        title: "Cannot Analyze",
        description: "Please upload at least one photo to use InspectAI",
        variant: "destructive",
      });
      return;
    }

    setAnalyzingField(true);

    try {
      const response = await apiRequest("POST", "/api/ai/inspect-field", {
        inspectionId,
        fieldKey: field.id,
        fieldLabel: field.label,
        fieldDescription: field.placeholder,
        sectionName: sectionName,
        photos: localPhotos,
      });

      const { analysis, tokenExceeded } = await response.json();

      // Check if token limit was exceeded
      if (tokenExceeded) {
        toast({
          title: "Token Limit Exceeded",
          description: "Token limit exceeded. Please try again later.",
          variant: "destructive",
        });
        return;
      }

      // Auto-populate notes with AI analysis (prepend). Clear any pending debounce
      // so an older empty/partial note save cannot fire after this write.
      const existingNote = localNote || "";
      const newNote = existingNote
        ? `${analysis}\n\n${existingNote}`
        : analysis;
      commitNoteImmediately(newNote);
      setAiTagHere(true);

      // Invalidate organization query to update credit balance on dashboard and billing pages
      if (user?.organizationId) {
        queryClient.invalidateQueries({ queryKey: [`/api/organizations/${user.organizationId}`] });
      }

      // Do NOT invalidate entries here — updateEntry.onSuccess already does.
      // An extra refetch raced the note save and cleared Kitchen InspectAI notes.

      toast({
        title: "InspectAI Complete",
        description: "AI analysis has been added to the notes field",
      });
    } catch (error: any) {
      console.error("Error analyzing field:", error);
      toast({
        title: "Analysis Failed",
        description: error.message || "Failed to analyze inspection point",
        variant: "destructive",
      });
    } finally {
      setAnalyzingField(false);
    }
  };

  // Compress image before upload to reduce file size and improve upload speed
  // (shared helper — images are also compressed in ModernFilePickerInline / fileUploadSync)

  const handlePhotoFilesSelected = async (files: File[]) => {
    if (files.length === 0) return;

    setIsUploadingPhoto(true);
    setPhotoUploadProgress(0);

    try {
      for (let i = 0; i < files.length; i++) {
        let file = files[i];

        if (file.type.startsWith('image/')) {
          try {
            file = await prepareImageForUpload(file);
          } catch (compressError) {
            console.warn('[FieldWidget] Image compression failed, using original:', compressError);
          }
        }

        // Check if offline
        if (!navigator.onLine) {
          try {
            const result = await fileUploadSync.uploadFile(
              file,
              '/api/objects/upload-file',
              false
            );

            if (result.success && result.url) {
              let displayUrl = result.url;
              if (displayUrl.startsWith('offline://')) {
                displayUrl = await fileUploadSync.getFileUrl(displayUrl) || displayUrl;
              }

              let photoUrl = displayUrl;
              if (photoUrl.startsWith('http://') || photoUrl.startsWith('https://')) {
                try {
                  const urlObj = new URL(photoUrl);
                  photoUrl = urlObj.pathname;
                } catch (e) {
                  // If parsing fails, use as is
                }
              } else if (photoUrl.startsWith('blob:')) {
                photoUrl = result.url; // Store the offline:// URL
              }

              handlePhotoAdd(photoUrl);

              toast({
                title: "Saved Offline",
                description: "Photo will upload when connection is restored",
              });
            } else {
              throw new Error(result.error || 'Upload failed');
            }
          } catch (offlineError: any) {
            console.error('[FieldWidget] Offline upload failed:', offlineError);
            toast({
              title: "Upload Failed",
              description: `Failed to save photo: ${offlineError.message}`,
              variant: "destructive",
            });
          }
        } else {
          // Online upload
          try {
            const response = await fetch("/api/objects/upload", {
              method: "POST",
              credentials: "include",
            });

            if (!response.ok) {
              throw new Error(`Failed to get upload URL: ${response.statusText}`);
            }

            const data = await response.json();
            if (!data.uploadURL) {
              throw new Error("Invalid upload URL response");
            }

            let uploadURL = data.uploadURL;
            if (uploadURL.startsWith('/')) {
              uploadURL = `${window.location.origin}${uploadURL}`;
            }

            // Upload file
            const uploadResponse = await fetch(uploadURL, {
              method: 'PUT',
              body: file,
              headers: {
                'Content-Type': file.type,
              },
            });

            if (!uploadResponse.ok) {
              throw new Error(`Upload failed: ${uploadResponse.statusText}`);
            }

            // Extract file URL
            let uploadUrl: string | null = null;
            try {
              const text = await uploadResponse.text();
              let responseBody: any = null;
              if (text) {
                try {
                  responseBody = JSON.parse(text);
                } catch {
                  responseBody = text;
                }
              }

              const mockFile = {
                response: {
                  body: responseBody,
                  url: uploadResponse.headers.get('Location') || undefined,
                },
                meta: {
                  originalUploadURL: uploadURL,
                },
              };

              uploadUrl = extractFileUrlFromUploadResponse(mockFile, responseBody);
            } catch (e) {
              try {
                const urlObj = new URL(uploadURL);
                uploadUrl = urlObj.pathname;
              } catch {
                uploadUrl = uploadURL;
              }
            }

            if (uploadUrl) {
              handlePhotoAdd(uploadUrl);

              // Set ACL in background
              const absolutePhotoUrl = `${window.location.origin}${uploadUrl}`;
              fetch("/api/objects/set-acl", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify({ photoUrl: absolutePhotoUrl }),
              }).catch((err) => {
                console.warn('[FieldWidget] Error setting photo ACL (non-blocking):', err);
              });
            }
          } catch (error: any) {
            console.error('[FieldWidget] Upload error:', error);
            toast({
              title: "Upload Error",
              description: error?.message || "Failed to upload photo",
              variant: "destructive",
            });
          }
        }

        setPhotoUploadProgress(Math.round(((i + 1) / files.length) * 100));
      }

      setShowPhotoUpload(false);
    } catch (error: any) {
      console.error('[FieldWidget] Upload error:', error);
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const createPhotoUppy_DEPRECATED = () => {
    // Allow up to 10 photos for all photo field types
    const maxFiles = 10;
    const uppy = new Uppy({
      restrictions: {
        maxNumberOfFiles: maxFiles,
        allowedFileTypes: ["image/*"],
        maxFileSize: 50 * 1024 * 1024, // Allow large phone photos; compressed before upload if >10MB
      },
      autoProceed: false,
    })
      .use(Webcam, {
        modes: ['picture'],
        facingMode: 'environment', // Default to back camera
        showVideoSourceDropdown: true, // Enable camera switching on mobile
      } as any)
      .use(AwsS3, {
        shouldUseMultipart: false,
        async getUploadParameters(file: any) {
          // Check if offline - if so, we'll handle via before-upload hook
          if (!navigator.onLine) {
            // Store flag in file metadata for before-upload handler
            uppy.setFileMeta(file.id, { isOffline: true });
            // Return a dummy URL - the upload will be intercepted
            return {
              method: "PUT" as const,
              url: "offline://placeholder",
              headers: {
                "Content-Type": file.type || "application/octet-stream",
              },
            };
          }

          try {
            const response = await fetch("/api/objects/upload", {
              method: "POST",
              credentials: "include",
            });

            if (!response.ok) {
              throw new Error(`Failed to get upload URL: ${response.statusText}`);
            }

            const data = await response.json();

            if (!data.uploadURL) {
              throw new Error("Invalid upload URL response");
            }

            // Ensure URL is absolute
            let uploadURL = data.uploadURL;
            if (uploadURL.startsWith('/')) {
              // Convert relative URL to absolute
              uploadURL = `${window.location.origin}${uploadURL}`;
            }

            // Validate URL
            try {
              const urlObj = new URL(uploadURL);

              // Extract objectId from upload URL and store in metadata for fallback
              const objectId = urlObj.searchParams.get('objectId');
              if (objectId) {
                uppy.setFileMeta(file.id, {
                  originalUploadURL: uploadURL,
                  objectId: objectId,
                });
              } else {
                uppy.setFileMeta(file.id, {
                  originalUploadURL: uploadURL,
                });
              }
            } catch (e) {
              throw new Error(`Invalid upload URL format: ${uploadURL}`);
            }

            return {
              method: "PUT" as const,
              url: uploadURL,
              headers: {
                "Content-Type": file.type || "application/octet-stream",
              },
            };
          } catch (error: any) {
            console.error("[FieldWidget] Upload URL error:", error);
            throw new Error(`Failed to get upload URL: ${error.message}`);
          }
        },
      });

    // Intercept uploads when offline
    uppy.on("upload", async (data) => {
      const file = data.file;

      // Check if this is an offline upload
      if (file?.meta?.isOffline || !navigator.onLine) {
        // Cancel the Uppy upload
        uppy.cancelUpload(file.id);

        try {
          console.log('[FieldWidget] Handling offline upload for:', file.name);

          // Get the file object
          const fileData = file.data;
          if (!fileData) {
            throw new Error('File data not available');
          }

          // Use fileUploadSync to handle offline upload
          const result = await fileUploadSync.uploadFile(
            fileData,
            '/api/objects/upload-file',
            navigator.onLine
          );

          if (result.success && result.url) {
            // Get display URL (blob URL for offline files)
            let displayUrl = result.url;
            if (displayUrl.startsWith('offline://')) {
              displayUrl = await fileUploadSync.getFileUrl(displayUrl) || displayUrl;
            }

            // Convert to relative path if it's a full URL
            let photoUrl = displayUrl;
            if (photoUrl.startsWith('http://') || photoUrl.startsWith('https://')) {
              try {
                const urlObj = new URL(photoUrl);
                photoUrl = urlObj.pathname;
              } catch (e) {
                // If parsing fails, use as is
              }
            } else if (photoUrl.startsWith('blob:')) {
              // For blob URLs, we need to keep the original offline:// URL for syncing
              // But we'll store it in metadata
              const originalUrl = result.url;
              photoUrl = originalUrl; // Store the offline:// URL
            }

            // Add photo with the URL (will be offline:// URL for offline files)
            handlePhotoAdd(photoUrl);

            // Mark upload as successful in Uppy
            uppy.setFileState(file.id, {
              progress: { uploadComplete: true, uploadStarted: true },
              uploadURL: result.url,
            });

            toast({
              title: result.url.startsWith("offline://") ? "Saved Offline" : "Upload Successful",
              description: !result.url.startsWith("offline://")
                ? "Photo uploaded successfully"
                : "Photo will upload when connection is restored",
            });
          } else {
            throw new Error(result.error || 'Upload failed');
          }
        } catch (offlineError: any) {
          console.error('[FieldWidget] Offline upload failed:', offlineError);
          toast({
            title: "Upload Failed",
            description: `Failed to save photo: ${offlineError.message}`,
            variant: "destructive",
          });
        }
      }
    });

    // Handle upload errors (for other error scenarios)
    uppy.on("upload-error", async (file: any, error: any) => {
      // Skip if this was already handled as offline upload
      if (file?.meta?.isOffline) {
        return;
      }
      // If offline or network error, use fileUploadSync
      if (!navigator.onLine || error?.message?.includes('network') || error?.message?.includes('fetch')) {
        try {
          console.log('[FieldWidget] Handling offline upload for:', file.name);

          // Get the file object
          const fileData = file.data;
          if (!fileData) {
            throw new Error('File data not available');
          }

          // Use fileUploadSync to handle offline upload
          const result = await fileUploadSync.uploadFile(
            fileData,
            '/api/objects/upload-file',
            navigator.onLine
          );

          if (result.success && result.url) {
            // Get display URL (blob URL for offline files)
            let displayUrl = result.url;
            if (displayUrl.startsWith('offline://')) {
              displayUrl = await fileUploadSync.getFileUrl(displayUrl) || displayUrl;
            }

            // Convert to relative path if it's a full URL
            let photoUrl = displayUrl;
            if (photoUrl.startsWith('http://') || photoUrl.startsWith('https://')) {
              try {
                const urlObj = new URL(photoUrl);
                photoUrl = urlObj.pathname;
              } catch (e) {
                // If parsing fails, use as is
              }
            } else if (photoUrl.startsWith('blob:')) {
              photoUrl = result.url; // The queue can only send the offline:// one
            }

            // Add photo with the URL (will be offline:// URL for offline files)
            handlePhotoAdd(photoUrl);

            // Mark upload as successful in Uppy
            uppy.setFileState(file.id, {
              progress: { uploadComplete: true, uploadStarted: true },
              uploadURL: result.url,
            });

            toast({
              title: result.url.startsWith("offline://") ? "Saved Offline" : "Upload Successful",
              description: !result.url.startsWith("offline://")
                ? "Photo uploaded successfully"
                : "Photo will upload when connection is restored",
            });
          } else {
            throw new Error(result.error || 'Upload failed');
          }
        } catch (offlineError: any) {
          console.error('[FieldWidget] Offline upload failed:', offlineError);
          toast({
            title: "Upload Failed",
            description: `Failed to save photo: ${offlineError.message}`,
            variant: "destructive",
          });
        }
        return;
      }

      // For other errors, show error message
      toast({
        title: "Upload Error",
        description: error?.message || "Failed to upload photo",
        variant: "destructive",
      });
    });

    uppy.on("upload-success", async (file: any, response: any) => {
      // Extract the file URL from the PUT response using the utility function
      let uploadUrl = extractFileUrlFromUploadResponse(file, response);

      // If extraction failed, try to use objectId from metadata as fallback
      if (!uploadUrl && file?.meta?.objectId) {
        uploadUrl = `/objects/${file.meta.objectId}`;
        console.log('[FieldWidget] Using objectId fallback:', uploadUrl);
      }

      if (uploadUrl) {
        // Add photo immediately - don't wait for ACL setting
        // uploadUrl is already normalized to a relative path starting with /objects/
        handlePhotoAdd(uploadUrl);

        // Set ACL to public in the background (non-blocking)
        // This allows OpenAI to access the photo for AI analysis
        const absolutePhotoUrl = `${window.location.origin}${uploadUrl}`;
        fetch("/api/objects/set-acl", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ photoUrl: absolutePhotoUrl }),
        })
          .then(async (aclResponse) => {
            if (aclResponse.ok) {
              const { objectPath } = await aclResponse.json();
              // If objectPath is different, we could update it, but usually it's the same
              if (objectPath && objectPath !== uploadUrl) {
                console.log('[FieldWidget] ACL set, objectPath:', objectPath);
              }
            } else {
              const errorData = await aclResponse.json().catch(() => ({ error: "Unknown error" }));
              console.warn('[FieldWidget] ACL setting failed (non-blocking):', errorData.error || `Status ${aclResponse.status}`);
            }
          })
          .catch((err) => {
            // Log but don't block - photo is already added
            console.warn('[FieldWidget] Error setting photo ACL (non-blocking):', err);
          });
      } else {
        // Enhanced debugging - log the full structure to help diagnose
        console.error('[FieldWidget] No upload URL found in response. Debug info:', {
          fileKeys: file ? Object.keys(file) : null,
          fileResponse: file?.response,
          fileResponseBody: file?.response?.body,
          fileMeta: file?.meta,
          responseKeys: response ? Object.keys(response) : null,
          responseBody: response?.body,
          fullFile: file,
          fullResponse: response
        });
        toast({
          title: "Upload Error",
          description: "Upload succeeded but could not get photo URL. Please try again.",
          variant: "destructive",
        });
      }
    });

    uppy.on("complete", () => {
      setShowPhotoUpload(false);
    });

    return uppy;
  };

  const handleVideoFileSelected = async (files: File[]) => {
    if (files.length === 0) return;

    const file = files[0]; // Only one video allowed
    setIsUploadingVideo(true);
    setVideoUploadProgress(0);

    try {
      // Get upload parameters
      const response = await fetch("/api/objects/upload", {
        method: "POST",
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error(`Failed to get upload URL: ${response.statusText}`);
      }

      const data = await response.json();
      if (!data.uploadURL) {
        throw new Error("Invalid upload URL response");
      }

      let uploadURL = data.uploadURL;
      if (uploadURL.startsWith('/')) {
        uploadURL = `${window.location.origin}${uploadURL}`;
      }

      // Upload file
      const uploadResponse = await fetch(uploadURL, {
        method: 'PUT',
        body: file,
        headers: {
          'Content-Type': file.type,
        },
      });

      if (!uploadResponse.ok) {
        throw new Error(`Upload failed: ${uploadResponse.statusText}`);
      }

      // Extract file URL
      let uploadUrl: string | null = null;
      try {
        const text = await uploadResponse.text();
        let responseBody: any = null;
        if (text) {
          try {
            responseBody = JSON.parse(text);
          } catch {
            responseBody = text;
          }
        }

        const mockFile = {
          response: {
            body: responseBody,
            url: uploadResponse.headers.get('Location') || undefined,
          },
          meta: {
            originalUploadURL: uploadURL,
          },
        };

        uploadUrl = extractFileUrlFromUploadResponse(mockFile, responseBody);
      } catch (e) {
        try {
          const urlObj = new URL(uploadURL);
          uploadUrl = urlObj.pathname;
        } catch {
          uploadUrl = uploadURL;
        }
      }

      if (uploadUrl) {
        onChange(uploadUrl);
        toast({
          title: "Video uploaded",
          description: "Video has been uploaded successfully",
        });
      }

      setVideoUploadProgress(100);
      setShowPhotoUpload(false);
    } catch (error: any) {
      console.error('[FieldWidget] Video upload error:', error);
      toast({
        title: "Upload Error",
        description: error?.message || "Failed to upload video",
        variant: "destructive",
      });
    } finally {
      setIsUploadingVideo(false);
    }
  };

  const createVideoUppy_DEPRECATED = () => {
    const uppy = new Uppy({
      restrictions: {
        maxNumberOfFiles: 1,
        allowedFileTypes: ["video/*"],
        maxFileSize: 104857600, // 100MB
      },
      autoProceed: false,
    }).use(AwsS3, {
      shouldUseMultipart: false,
      async getUploadParameters(file: any) {
        try {
          const response = await fetch("/api/objects/upload", {
            method: "POST",
            credentials: "include",
          });

          if (!response.ok) {
            throw new Error(`Failed to get upload URL: ${response.statusText}`);
          }

          const data = await response.json();

          if (!data.uploadURL) {
            throw new Error("Invalid upload URL response");
          }

          // Ensure URL is absolute
          let uploadURL = data.uploadURL;
          if (uploadURL.startsWith('/')) {
            // Convert relative URL to absolute
            uploadURL = `${window.location.origin}${uploadURL}`;
          }

          // Validate URL
          try {
            new URL(uploadURL);
          } catch (e) {
            throw new Error(`Invalid upload URL format: ${uploadURL}`);
          }

          return {
            method: "PUT" as const,
            url: uploadURL,
            headers: {
              "Content-Type": file.type || "application/octet-stream",
            },
          };
        } catch (error: any) {
          console.error("[FieldWidget] Video upload URL error:", error);
          throw new Error(`Failed to get upload URL: ${error.message}`);
        }
      },
    });

    uppy.on("upload-success", (file: any, response: any) => {
      // Extract the file URL from the PUT response
      let uploadUrl: string | null = null;

      // Check file.response.body (most reliable location)
      if (file?.response?.body) {
        try {
          const body = typeof file.response.body === 'string'
            ? JSON.parse(file.response.body)
            : file.response.body;
          uploadUrl = body?.url || body?.uploadURL;
        } catch (e) {
          // Not JSON
        }
      }

      // Fallback: check response.body
      if (!uploadUrl && response?.body) {
        try {
          const body = typeof response.body === 'string'
            ? JSON.parse(response.body)
            : response.body;
          uploadUrl = body?.url || body?.uploadURL;
        } catch (e) {
          // Not JSON
        }
      }

      // Fallback: check top-level properties
      if (!uploadUrl) {
        uploadUrl = response?.uploadURL || response?.url || file?.response?.uploadURL || file?.response?.url;
      }

      if (uploadUrl) {
        const videoUrl = uploadUrl.split("?")[0];
        handleValueChange(videoUrl);
        toast({
          title: "Success",
          description: "Video uploaded successfully",
        });
      } else {
        console.error('[FieldWidget] No video URL found in response:', { file, response });
        toast({
          title: "Upload Error",
          description: "Upload succeeded but could not get video URL. Please try again.",
          variant: "destructive",
        });
      }
    });

    uppy.on("complete", () => {
      setShowPhotoUpload(false);
    });

    return uppy;
  };

  const handleAnalyzePhoto = async (photoUrl: string) => {
    if (!inspectionId || !photoUrl) {
      toast({
        variant: "destructive",
        title: "Error",
        description: "Unable to analyze photo - missing inspection data",
      });
      return;
    }

    setAnalyzingPhoto(photoUrl);

    try {
      const response = await apiRequest("POST", "/api/ai-analyses", {
        inspectionId,
        inspectionEntryId: entryId,
        imageUrl: photoUrl,
        context: `Analyze this photo for ${field.label}. Provide a detailed assessment of the condition, noting any issues, damage, or concerns.`,
      });

      const result = await response.json();

      setAiAnalyses((prev) => ({
        ...prev,
        [photoUrl]: result,
      }));

      // Invalidate organization query to update credit balance on dashboard and billing pages
      if (user?.organizationId) {
        queryClient.invalidateQueries({ queryKey: [`/api/organizations/${user.organizationId}`] });
      }

      toast({
        title: "Analysis Complete",
        description: "AI analysis generated successfully",
      });
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Analysis Failed",
        description: error.message || "Failed to analyze photo",
      });
    } finally {
      setAnalyzingPhoto(null);
    }
  };

  /** Multi-photo evidence UI for non-image fields with allowMultiplePhotos. */
  const renderAttachedPhotosSection = () => (
    <div className="space-y-3 pt-2" data-testid={`attached-photos-${field.id}`}>
      <Label className="text-sm font-bold text-muted-foreground">Photos (optional)</Label>
      {isCheckOut && checkInPhotos.length > 0 && (
        <Alert className="border-primary/50 bg-primary/5">
          <Eye className="h-4 w-4 text-primary" />
          <AlertDescription>
            <div className="space-y-2">
              <p className="font-medium text-sm">Check-In Reference Photos</p>
              <p className="text-xs text-muted-foreground">
                Match these angles when taking your Check-Out photos for accurate comparison
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 mt-2">
                {checkInPhotos.map((photoUrl: string, index: number) => (
                  <div key={index} className="relative group">
                    <PreviewableImage
                      src={photoUrl}
                      alt={`Check-In Reference ${index + 1}`}
                      title={`${field.label} - Check-in reference`}
                      caption={`Reference ${index + 1}`}
                      gallery={checkInPhotos.map((src: string, photoIndex: number) => ({
                        src,
                        alt: `Check-In Reference ${photoIndex + 1}`,
                        title: `${field.label} - Check-in reference`,
                        caption: `Reference ${photoIndex + 1}`,
                      }))}
                      index={index}
                      className="w-full h-32 object-cover rounded-md border-2 border-primary/30"
                      data-testid={`img-check-in-reference-attached-${index}`}
                    />
                  </div>
                ))}
              </div>
            </div>
          </AlertDescription>
        </Alert>
      )}

      {localPhotos.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {localPhotos.map((photoUrl, index) => (
            <Card key={index} className="overflow-hidden">
              <CardContent className="p-0">
                <div className="relative bg-muted group">
                  <PreviewableImage
                    src={photoUrl}
                    alt={`${field.label} ${index + 1}`}
                    title={field.label}
                    caption={`Photo ${index + 1}`}
                    showHint={false}
                    gallery={localPhotos.map((src, photoIndex) => ({
                      src,
                      alt: `${field.label} ${photoIndex + 1}`,
                      title: field.label,
                      caption: `Photo ${photoIndex + 1}`,
                    }))}
                    index={index}
                    className="w-full h-auto max-h-64 object-contain cursor-pointer"
                    data-testid={`img-attached-photo-${index}`}
                  />
                  <Button
                    size="icon"
                    variant="destructive"
                    className="absolute top-2 right-2 z-10 min-h-11 min-w-11"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handlePhotoRemove(photoUrl);
                    }}
                    data-testid={`button-remove-attached-photo-${index}`}
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {!disabled && localPhotos.length < GALLERY_FIELD_PHOTO_MAX && (
        <ModernFilePickerInline
          onFilesSelected={handlePhotoFilesSelected}
          maxFiles={Math.max(1, GALLERY_FIELD_PHOTO_MAX - localPhotos.length)}
          maxFileSize={50 * 1024 * 1024}
          accept="image/*"
          multiple={true}
          isUploading={isUploadingPhoto}
          uploadProgress={photoUploadProgress}
          height={300}
          onChooseFromGallery={
            inspectionId && sectionRef ? () => setShowGalleryPick(true) : undefined
          }
          galleryDisabled={galleryBusy}
        />
      )}

      {inspectionId && sectionRef && (
        <GalleryPickDialog
          open={showGalleryPick}
          onOpenChange={setShowGalleryPick}
          inspectionId={inspectionId}
          alreadyUrls={localPhotos}
          maxSelectable={GALLERY_FIELD_PHOTO_MAX}
          destinationLabel={
            sectionName ? `${sectionName} → ${field.label}` : field.label
          }
          scopeSectionRef={sectionRef}
          scopeAliasRefs={galleryAliasRefs}
          scopeLabel={sectionName}
          busy={galleryBusy}
          onConfirm={async (picked) => {
            setGalleryBusy(true);
            try {
              const urls = picked.map((p) => p.objectUrl);
              await apiRequest("POST", `/api/inspections/${inspectionId}/gallery/assign`, {
                imageIds: picked.map((p) => p.id),
                sectionRef,
                fieldKey: field.id || (field as { key?: string }).key || "",
              });
              setLocalPhotos((prev) => {
                const merged = [...prev];
                for (const u of urls) {
                  if (!merged.includes(u)) merged.push(u);
                }
                setTimeout(() => {
                  const composedValue = composeValue(
                    localValue,
                    localCondition,
                    localCleanliness,
                    audioUrls,
                  );
                  onChange(composedValue, localNote || undefined, merged);
                  queryClient.invalidateQueries({
                    queryKey: [`/api/inspections/${inspectionId}/entries`],
                  });
                  queryClient.invalidateQueries({
                    queryKey: ["/api/inspections", inspectionId, "gallery"],
                  });
                }, 0);
                return merged;
              });
              setShowGalleryPick(false);
              toast({ title: "Photos added from gallery" });
            } catch (e: any) {
              toast({
                title: "Unable to add from gallery",
                description: e?.message,
                variant: "destructive",
              });
            } finally {
              setGalleryBusy(false);
            }
          }}
        />
      )}
    </div>
  );

  const renderField = () => {
    switch (field.type) {
      case "short_text":
        return (
          <Input
            value={localValue || ""}
            onChange={(e) => handleValueChange(e.target.value)}
            placeholder={field.placeholder || `Enter ${field.label.toLowerCase()}`}
            data-testid={`input-${field.id}`}
          />
        );

      case "long_text":
        return (
          <Textarea
            value={localValue || ""}
            onChange={(e) => handleValueChange(e.target.value)}
            placeholder={field.placeholder || `Enter ${field.label.toLowerCase()}`}
            rows={4}
            data-testid={`textarea-${field.id}`}
          />
        );

      case "number":
        return (
          <Input
            type="number"
            value={localValue || ""}
            onChange={(e) => {
              if (disabled) return;
              handleValueChange(parseFloat(e.target.value) || 0);
            }}
            placeholder={field.placeholder || "Enter number"}
            disabled={disabled}
            readOnly={disabled}
            data-testid={`input-number-${field.id}`}
          />
        );

      case "rating":
        return (
          <div className="flex flex-wrap items-center gap-1 sm:gap-2">
            {[1, 2, 3, 4, 5].map((rating) => (
              <button
                key={rating}
                type="button"
                onClick={() => handleValueChange(rating)}
                className="focus:outline-none min-h-11 min-w-11 inline-flex items-center justify-center"
                data-testid={`button-rating-${rating}-${field.id}`}
              >
                <Star
                  className={`w-8 h-8 ${(localValue || 0) >= rating
                    ? "fill-primary text-primary"
                    : "text-muted-foreground"
                    }`}
                />
              </button>
            ))}
            {localValue > 0 && (
              <span className="ml-1 sm:ml-2 text-sm text-muted-foreground">
                {localValue} / 5
              </span>
            )}
          </div>
        );

      case "select": {
        const selectOpts = normalizeFieldOptions(field.options);
        const selectedHex = resolveOptionColor(field.options, localValue);
        return (
          <div className="space-y-2">
            {localValue ? (
              <OptionValueBadge label={String(localValue)} colorHex={selectedHex} />
            ) : null}
            <Select value={localValue || ""} onValueChange={handleValueChange}>
              <SelectTrigger data-testid={`select-${field.id}`} className="min-h-11">
                <SelectValue placeholder={field.placeholder || "Select an option"} />
              </SelectTrigger>
              <SelectContent>
                {selectOpts.map((option) => {
                  const hex = resolveOptionColor(field.options, option.value);
                  return (
                    <SelectItem
                      key={option.value}
                      value={option.value}
                      data-testid={`select-option-${option.value}`}
                    >
                      <span className="inline-flex items-center gap-2">
                        {hex ? (
                          <span
                            className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: hex }}
                            aria-hidden
                          />
                        ) : null}
                        {option.label}
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
        );
      }

      case "multiselect": {
        const selectedValues: string[] = Array.isArray(localValue) ? localValue : [];
        const multiOpts = fieldOptionValues(field.options);
        return (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2 mb-2">
              {selectedValues.map((val: string) => (
                <Badge
                  key={val}
                  variant="secondary"
                  className="cursor-pointer"
                  onClick={() => {
                    const newValues = selectedValues.filter((v: string) => v !== val);
                    handleValueChange(newValues);
                  }}
                  data-testid={`badge-selected-${val}`}
                >
                  {val} ×
                </Badge>
              ))}
            </div>
            <Select
              value=""
              onValueChange={(val) => {
                if (!selectedValues.includes(val)) {
                  handleValueChange([...selectedValues, val]);
                }
              }}
            >
              <SelectTrigger data-testid={`select-multiselect-${field.id}`} className="min-h-11">
                <SelectValue placeholder="Add option..." />
              </SelectTrigger>
              <SelectContent>
                {multiOpts
                  .filter((opt) => !selectedValues.includes(opt))
                  .map((option) => (
                    <SelectItem key={option} value={option}>
                      {option}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
        );
      }

      case "boolean": {
        const isYes = localValue === true || localValue === "true";
        const isNo = localValue === false || localValue === "false";
        const yesHex = resolveBooleanOptionColor(field, true);
        const noHex = resolveBooleanOptionColor(field, false);
        return (
          <div className="flex flex-wrap items-center gap-3 min-h-11">
            <button
              type="button"
              onClick={() => handleValueChange(isYes ? null : true)}
              data-testid={`checkbox-yes-${field.id}`}
              className="focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-full"
            >
              <OptionValueBadge
                label="Yes"
                colorHex={isYes ? yesHex : undefined}
                className={!isYes ? "opacity-50" : "ring-1 ring-offset-1 ring-current"}
              />
            </button>
            <button
              type="button"
              onClick={() => handleValueChange(isNo ? null : false)}
              data-testid={`checkbox-no-${field.id}`}
              className="focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-full"
            >
              <OptionValueBadge
                label="No"
                colorHex={isNo ? noHex : undefined}
                className={!isNo ? "opacity-50" : "ring-1 ring-offset-1 ring-current"}
              />
            </button>
          </div>
        );
      }

      case "date":
        return (
          <LocaleDateInput
            value={localValue || ""}
            onChange={(ymd) => handleValueChange(ymd ?? "")}
            data-testid={`input-date-${field.id}`}
          />
        );

      case "time":
        return (
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-muted-foreground" />
            <Input
              type="time"
              value={localValue || ""}
              onChange={(e) => handleValueChange(e.target.value)}
              data-testid={`input-time-${field.id}`}
            />
          </div>
        );

      case "datetime":
        return (
          <Input
            type="datetime-local"
            value={localValue || ""}
            onChange={(e) => handleValueChange(e.target.value)}
            data-testid={`input-datetime-${field.id}`}
          />
        );

      case "photo":
      case "photo_array":
        return (
          <div className="space-y-3">
            {/* Check-In Reference Photos */}
            {isCheckOut && checkInPhotos.length > 0 && (
              <Alert className="border-primary/50 bg-primary/5">
                <Eye className="h-4 w-4 text-primary" />
                <AlertDescription>
                  <div className="space-y-2">
                    <p className="font-medium text-sm">
                      Check-In Reference Photos
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Match these angles when taking your Check-Out photos for accurate comparison
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 mt-2">
                      {checkInPhotos.map((photoUrl: string, index: number) => (
                        <div key={index} className="relative group">
                          <PreviewableImage
                            src={photoUrl}
                            alt={`Check-In Reference ${index + 1}`}
                            title={`${field.label} - Check-in reference`}
                            caption={`Reference ${index + 1}`}
                            gallery={checkInPhotos.map((src: string, photoIndex: number) => ({
                              src,
                              alt: `Check-In Reference ${photoIndex + 1}`,
                              title: `${field.label} - Check-in reference`,
                              caption: `Reference ${photoIndex + 1}`,
                            }))}
                            index={index}
                            className="w-full h-32 object-cover rounded-md border-2 border-primary/30"
                            data-testid={`img-check-in-reference-${index}`}
                          />
                          <div className="pointer-events-none absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors rounded-md flex items-center justify-center">
                            <Badge variant="secondary" className="opacity-0 group-hover:opacity-100 transition-opacity">
                              Reference {index + 1}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </AlertDescription>
              </Alert>
            )}

            {localPhotos.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {localPhotos.map((photoUrl, index) => (
                  <Card key={index} className="overflow-hidden">
                    <CardContent className="p-0">
                      <div className="relative bg-muted group">
                        <PreviewableImage
                          src={photoUrl}
                          alt={`${field.label} ${index + 1}`}
                          title={field.label}
                          caption={`Photo ${index + 1}`}
                          showHint={false}
                          gallery={localPhotos.map((src, photoIndex) => ({
                            src,
                            alt: `${field.label} ${photoIndex + 1}`,
                            title: field.label,
                            caption: `Photo ${photoIndex + 1}`,
                          }))}
                          index={index}
                          className="w-full h-auto max-h-64 object-contain cursor-pointer"
                          data-testid={`img-photo-${index}`}
                        />
                        <div
                          className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors flex items-center justify-center pointer-events-none"
                        >
                          <div className="opacity-0 group-hover:opacity-100 transition-opacity bg-background/80 rounded-full p-2">
                            <ZoomIn className="w-5 h-5 text-foreground" />
                          </div>
                        </div>
                        <Button
                          size="icon"
                          variant="destructive"
                          className="absolute top-2 right-2 z-10 min-h-11 min-w-11"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            handlePhotoRemove(photoUrl);
                          }}
                          data-testid={`button-remove-photo-${index}`}
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                      {aiAnalyses[photoUrl] && (
                        <div className="p-3">
                          <div className="p-3 bg-muted rounded-lg text-sm">
                            <p className="font-medium mb-1 flex items-center gap-2">
                              <Sparkles className="w-4 h-4" />
                              AI Analysis
                            </p>
                            <p className="text-muted-foreground whitespace-pre-wrap">
                              {aiAnalyses[photoUrl].resultJson?.analysis ||
                                aiAnalyses[photoUrl].resultJson?.content ||
                                "Analysis completed"}
                            </p>
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
            {!disabled && localPhotos.length < 10 && (
              <ModernFilePickerInline
                onFilesSelected={handlePhotoFilesSelected}
                maxFiles={Math.max(1, 10 - localPhotos.length)}
                maxFileSize={50 * 1024 * 1024}
                accept="image/*"
                multiple={true}
                isUploading={isUploadingPhoto}
                uploadProgress={photoUploadProgress}
                height={300}
                onChooseFromGallery={
                  inspectionId && sectionRef
                    ? () => setShowGalleryPick(true)
                    : undefined
                }
                galleryDisabled={galleryBusy}
              />
            )}
            {inspectionId && sectionRef && (
              <GalleryPickDialog
                open={showGalleryPick}
                onOpenChange={setShowGalleryPick}
                inspectionId={inspectionId}
                alreadyUrls={localPhotos}
                maxSelectable={10}
                destinationLabel={
                  sectionName ? `${sectionName} → ${field.label}` : field.label
                }
                scopeSectionRef={sectionRef}
                scopeAliasRefs={galleryAliasRefs}
                scopeLabel={sectionName}
                busy={galleryBusy}
                onConfirm={async (picked) => {
                  setGalleryBusy(true);
                  try {
                    const urls = picked.map((p) => p.objectUrl);
                    await apiRequest("POST", `/api/inspections/${inspectionId}/gallery/assign`, {
                      imageIds: picked.map((p) => p.id),
                      sectionRef,
                      fieldKey: field.id || (field as { key?: string }).key || "",
                    });
                    setLocalPhotos((prev) => {
                      const merged = [...prev];
                      for (const u of urls) {
                        if (!merged.includes(u)) merged.push(u);
                      }
                      setTimeout(() => {
                        const composedValue = composeValue(
                          localValue,
                          localCondition,
                          localCleanliness,
                          audioUrls,
                        );
                        onChange(composedValue, localNote || undefined, merged);
                        queryClient.invalidateQueries({
                          queryKey: [`/api/inspections/${inspectionId}/entries`],
                        });
                        queryClient.invalidateQueries({
                          queryKey: ["/api/inspections", inspectionId, "gallery"],
                        });
                      }, 0);
                      return merged;
                    });
                    setShowGalleryPick(false);
                    toast({ title: "Photos added from gallery" });
                  } catch (e: any) {
                    toast({
                      title: "Unable to add from gallery",
                      description: e?.message,
                      variant: "destructive",
                    });
                  } finally {
                    setGalleryBusy(false);
                  }
                }}
              />
            )}
          </div>
        );

      case "video":
        return (
          <div className="space-y-3">
            {localValue && (
              <video
                src={localValue}
                controls
                className="w-full max-h-64 rounded-lg"
                data-testid={`video-preview-${field.id}`}
              />
            )}
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto min-h-11"
              onClick={() => setShowPhotoUpload(true)}
              data-testid={`button-upload-video-${field.id}`}
            >
              <Upload className="w-4 h-4 mr-2 shrink-0" />
              {localValue ? "Replace Video" : "Upload Video"}
            </Button>
            {showPhotoUpload && (
              <ModernFilePickerInline
                onFilesSelected={handleVideoFileSelected}
                maxFiles={1}
                maxFileSize={104857600}
                accept="video/*"
                multiple={false}
                isUploading={isUploadingVideo}
                uploadProgress={videoUploadProgress}
                height={300}
              />
            )}
          </div>
        );

      case "gps":
        return (
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-muted-foreground" />
            <Input
              value={localValue || ""}
              onChange={(e) => handleValueChange(e.target.value)}
              placeholder="Latitude, Longitude"
              data-testid={`input-gps-${field.id}`}
            />
          </div>
        );

      case "signature":
        const handleClearSignature = () => {
          if (signaturePadRef.current) {
            signaturePadRef.current.clear();
          }
          setSignatureCanvasKey((prev) => prev + 1);
          setLocalValue("");
          onChange("", localNote || undefined, localPhotos.length > 0 ? localPhotos : undefined);
        };

        const handleSaveSignature = () => {
          if (signaturePadRef.current && !signaturePadRef.current.isEmpty()) {
            const signatureData = signaturePadRef.current.toDataURL();
            const signerName = formatSignerDisplayName(user);
            const signaturePayload = createSignatureValue(signatureData, signerName);
            handleValueChange(signaturePayload);
            toast({
              title: "Signature saved",
              description: "Your signature has been captured successfully.",
            });
          }
        };

        const parsedSignature = parseSignatureValue(localValue);
        const isTenantSig = `${field.label || ""} ${field.key || ""} ${field.id || ""}`
          .toLowerCase()
          .includes("tenant");

        return (
          <div className="space-y-3">
            {parsedSignature?.image ? (
              <Card>
                <CardContent className="p-4">
                  <div className="space-y-3">
                    <div data-testid={`img-signature-${field.id}`}>
                      <SignatureDisplay
                        signature={parsedSignature}
                        className="max-w-none w-full"
                        imageClassName="w-full h-48 min-h-48"
                        nameLabel={isTenantSig ? "Tenant Name" : "Inspector Name"}
                      />
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleClearSignature}
                      data-testid={`button-clear-signature-${field.id}`}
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
                        key={signatureCanvasKey}
                        ref={signaturePadRef}
                        canvasProps={{
                          className: "w-full h-48 cursor-crosshair",
                          "data-testid": `canvas-signature-${field.id}`
                        }}
                        backgroundColor="transparent"
                      />
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleClearSignature}
                        data-testid={`button-clear-signature-${field.id}`}
                      >
                        <Trash2 className="w-4 h-4 mr-2 text-destructive" />
                        Clear
                      </Button>
                      <Button
                        variant="default"
                        size="sm"
                        onClick={handleSaveSignature}
                        data-testid={`button-save-signature-${field.id}`}
                      >
                        <Save className="w-4 h-4 mr-2" />
                        Save Signature
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Draw your signature above and click "Save Signature" to capture it.
                    </p>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        );

      case "auto_inspector":
        const inspectorValue = autoContext?.inspectorName || localValue || "";
        return (
          <Input
            value={inspectorValue}
            readOnly
            className="bg-muted cursor-not-allowed"
            data-testid={`input-auto-inspector-${field.id}`}
          />
        );

      case "auto_address":
        const addressValue = localValue || autoContext?.address || "";
        return (
          <Input
            value={addressValue}
            readOnly
            className="bg-muted cursor-not-allowed"
            data-testid={`input-auto-address-${field.id}`}
          />
        );

      case "auto_tenant_names":
        const tenantValue = autoContext?.tenantNames || localValue || "";
        return (
          <Input
            value={tenantValue}
            readOnly
            className="bg-muted cursor-not-allowed"
            placeholder="No tenant assigned"
            data-testid={`input-auto-tenant-${field.id}`}
          />
        );

      case "auto_inspection_date":
        const dateValue = localValue || autoContext?.inspectionDate || "";
        return (
          <LocaleDateInput
            value={dateValue}
            onChange={(ymd) => handleValueChange(ymd ?? "")}
            data-testid={`input-auto-date-${field.id}`}
          />
        );

      case "auto_bedroom_count":
      case "auto_bathroom_count": {
        const fromContext =
          field.type === "auto_bedroom_count"
            ? autoContext?.bedroomCount
            : autoContext?.bathroomCount;
        const raw =
          typeof localValue === "object" && localValue !== null && "value" in localValue
            ? (localValue as any).value
            : localValue;
        const display =
          raw !== undefined && raw !== null && raw !== ""
            ? raw
            : fromContext != null
              ? fromContext
              : "";
        return (
          <Input
            type="number"
            min={1}
            max={30}
            value={display}
            onChange={(e) => {
              if (disabled) return;
              const n = parseInt(e.target.value, 10);
              handleValueChange(Number.isFinite(n) ? { value: n } : { value: null });
            }}
            placeholder={
              field.type === "auto_bedroom_count"
                ? "From property floor plan (bedrooms)"
                : "From property floor plan (bathrooms)"
            }
            disabled={disabled}
            readOnly={disabled}
            className={disabled ? "bg-muted cursor-not-allowed" : undefined}
            data-testid={`input-${field.type}-${field.id}`}
          />
        );
      }

      default:
        return (
          <Input
            value={localValue || ""}
            onChange={(e) => handleValueChange(e.target.value)}
            placeholder={field.placeholder || "Enter value"}
            data-testid={`input-default-${field.id}`}
          />
        );
    }
  };

  return (
    <div
      className={
        validationError
          ? "min-w-0 overflow-hidden rounded-xl border-2 border-destructive bg-card shadow-md ring-2 ring-destructive/30"
          : "min-w-0 overflow-hidden rounded-xl border border-input bg-white/70"
      }
      data-testid={`field-widget-${field.id}`}
      data-validation-error={validationError ? "true" : undefined}
    >
      <div
        className={
          validationError
            ? "flex flex-wrap items-start justify-between gap-2 min-w-0 border-b-2 border-destructive/40 bg-destructive/5 px-4 py-3.5 sm:px-5"
            : "flex flex-wrap items-start justify-between gap-2 min-w-0 border-b-2 border-border bg-muted/50 px-4 py-3.5 sm:px-5"
        }
      >
        <Label className="text-base sm:text-lg font-semibold leading-snug flex flex-wrap items-center gap-2 break-words min-w-0">
          <span className="break-words min-w-0">{formatDisplayHeading(field.label)}</span>
          {field.required && <span className="text-destructive shrink-0">*</span>}
        </Label>
      </div>

      <div className="space-y-3 p-4 sm:p-5">
      {validationError && (
        <p className="text-sm text-destructive font-medium" data-testid={`field-required-error-${field.id}`}>
          {validationMessage || "This required field must be filled before completing the inspection."}
        </p>
      )}
      {renderField()}

      {allowsAttachedPhotos && renderAttachedPhotosSection()}

      {/* AI Analyzing Indicator */}
      {analyzingCondition && (field.includeCondition || field.includeCleanliness) && (
        <Alert className="border-primary/50 bg-primary/5">
          <Sparkles className="h-4 w-4 text-primary animate-pulse" />
          <AlertDescription className="text-sm">
            AI is analyzing the photo to suggest condition and cleanliness ratings...
          </AlertDescription>
        </Alert>
      )}

      {/* AI Suggestion Badge */}
      {(aiConditionSuggestion?.condition || aiConditionSuggestion?.cleanliness) && !analyzingCondition && (field.includeCondition || field.includeCleanliness) && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground min-w-0">
          <Sparkles className="h-3 w-3 text-primary shrink-0" />
          <span className="break-words min-w-0">AI suggestion, check before use: {aiConditionSuggestion.condition && `Condition: ${aiConditionSuggestion.condition}`}{aiConditionSuggestion.condition && aiConditionSuggestion.cleanliness && ", "}{aiConditionSuggestion.cleanliness && `Cleanliness: ${aiConditionSuggestion.cleanliness}`}</span>
          {aiConditionSuggestion.confidence && (
            <Badge variant={aiConditionSuggestion.confidence === "high" ? "default" : aiConditionSuggestion.confidence === "medium" ? "secondary" : "outline"} className="text-xs shrink-0">
              {aiConditionSuggestion.confidence} confidence
            </Badge>
          )}
        </div>
      )}

      {/* Condition Rating */}
      {field.includeCondition && (
        <div className="pt-2">
          <Label className="text-sm font-bold flex items-center gap-2">
            Condition
            {analyzingCondition && <Sparkles className="h-3 w-3 text-primary animate-pulse" />}
          </Label>
          <Select value={localCondition || ""} onValueChange={handleConditionChange} disabled={analyzingCondition}>
            <SelectTrigger data-testid={`select-condition-${field.id}`} className="mt-1 min-h-11">
              <SelectValue placeholder={analyzingCondition ? "Analyzing..." : "Select condition"} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="New">New</SelectItem>
              <SelectItem value="Excellent">Excellent</SelectItem>
              <SelectItem value="Good">Good</SelectItem>
              <SelectItem value="Fair">Fair</SelectItem>
              <SelectItem value="Poor">Poor</SelectItem>
              <SelectItem value="Missing">Missing</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Cleanliness Rating */}
      {field.includeCleanliness && (
        <div className="pt-2">
          <Label className="text-sm font-bold flex items-center gap-2">
            Cleanliness
            {analyzingCondition && <Sparkles className="h-3 w-3 text-primary animate-pulse" />}
          </Label>
          <Select value={localCleanliness || ""} onValueChange={handleCleanlinessChange} disabled={analyzingCondition}>
            <SelectTrigger data-testid={`select-cleanliness-${field.id}`} className="mt-1 min-h-11">
              <SelectValue placeholder={analyzingCondition ? "Analyzing..." : "Select cleanliness"} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Excellent">Excellent</SelectItem>
              <SelectItem value="Good">Good</SelectItem>
              <SelectItem value="Fair">Fair</SelectItem>
              <SelectItem value="Poor">Poor</SelectItem>
              <SelectItem value="Very Poor">Very Poor</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      {/* InspectAI Button - only show when photos exist */}
      {inspectionId && localPhotos.length > 0 && (
        <div className="pt-2">
          <Button
            type="button"
            variant="default"
            onClick={handleInspectField}
            disabled={analyzingField}
            data-testid={`button-inspect-ai-${field.id}`}
            className="w-full"
          >
            <Sparkles className="w-4 h-4 mr-2" />
            {analyzingField ? "Analyzing..." : "InspectAI"}
          </Button>
          <p className="text-xs text-muted-foreground mt-1">
            {analyzingField
              ? "Analyzing images with AI..."
              : "Use AI to analyze all photos and generate a detailed inspection report"}
          </p>
        </div>
      )}

      {/* Voice Recording - photo fields and attached-photo evidence */}
      {showsPhotoExtras && (
        <div className="pt-2 space-y-2">
          <Label className="text-sm font-bold text-muted-foreground">
            Voice Recording
          </Label>
          <div className="flex flex-wrap items-center gap-2">
            {!isRecording && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  try {
                    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                    const mediaRecorder = new MediaRecorder(stream, {
                      mimeType: 'audio/webm;codecs=opus'
                    });

                    mediaRecorderRef.current = mediaRecorder;
                    audioChunksRef.current = [];

                    mediaRecorder.ondataavailable = (event) => {
                      if (event.data.size > 0) {
                        audioChunksRef.current.push(event.data);
                      }
                    };

                    mediaRecorder.onstop = async () => {
                      stream.getTracks().forEach(track => track.stop());
                      if (recordingTimerRef.current) {
                        clearInterval(recordingTimerRef.current);
                        recordingTimerRef.current = null;
                      }
                      setIsRecording(false);
                      const chunks = audioChunksRef.current;
                      if (chunks.length > 0) {
                        setIsUploadingAudio(true);
                        try {
                          const audioBlob = new Blob(chunks, { type: 'audio/webm' });
                          const uploadFormData = new FormData();
                          uploadFormData.append('file', audioBlob, 'voice-note.webm');
                          const uploadResponse = await fetch('/api/objects/upload-file', {
                            method: 'POST',
                            body: uploadFormData,
                            credentials: 'include',
                          });
                          if (!uploadResponse.ok) throw new Error('Failed to upload audio file');
                          const uploadResult = await uploadResponse.json();
                          const uploadedAudioUrl = uploadResult.url || uploadResult.objectId;
                          if (!uploadedAudioUrl) throw new Error('No audio URL returned from upload');
                          const newUrls = [...audioUrlsRef.current, uploadedAudioUrl];
                          audioUrlsRef.current = newUrls;
                          setAudioUrls(newUrls);
                          updateEntryWithAudioUrls(newUrls);
                          toast({
                            title: "Voice Note Saved",
                            description: "Your voice note has been saved. You can transcribe it later or listen to it anytime.",
                          });
                        } catch (error: any) {
                          console.error("Error uploading audio:", error);
                          toast({
                            title: "Upload Failed",
                            description: "Voice note recorded but not saved. Please try again.",
                            variant: "destructive",
                          });
                        } finally {
                          setIsUploadingAudio(false);
                        }
                      }
                    };

                    mediaRecorder.start();
                    setIsRecording(true);
                    setRecordingTime(0);

                    recordingTimerRef.current = setInterval(() => {
                      setRecordingTime(prev => prev + 1);
                    }, 1000);
                  } catch (error: any) {
                    toast({
                      title: "Recording Failed",
                      description: error.message || "Could not access microphone. Please check permissions.",
                      variant: "destructive",
                    });
                  }
                }}
                data-testid={`button-start-recording-${field.id}`}
              >
                <Mic className="w-4 h-4 mr-2" />
                {audioUrls.length > 0 ? "Add Recording" : "Start Recording"}
              </Button>
            )}

            {isRecording && (
              <>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
                      mediaRecorderRef.current.stop();
                    }
                  }}
                  data-testid={`button-stop-recording-${field.id}`}
                  disabled={isUploadingAudio}
                >
                  <Square className="w-4 h-4 mr-2" />
                  {isUploadingAudio ? "Saving..." : `Stop (${Math.floor(recordingTime / 60)}:${(recordingTime % 60).toString().padStart(2, '0')})`}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
                      mediaRecorderRef.current.stop();
                    }
                    if (recordingTimerRef.current) {
                      clearInterval(recordingTimerRef.current);
                      recordingTimerRef.current = null;
                    }
                    setIsRecording(false);
                    audioChunksRef.current = [];
                    setRecordingTime(0);
                  }}
                  data-testid={`button-cancel-recording-${field.id}`}
                >
                  <X className="w-4 h-4 mr-2" />
                  Cancel
                </Button>
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
                  <span className="text-sm text-muted-foreground">Recording...</span>
                </div>
              </>
            )}

            {audioUrls.length > 0 && !isRecording && (
              <div className="flex flex-col gap-2 w-full mt-2">
                {[...audioUrls].reverse().map((url, idx) => (
                  <div key={url} className="flex items-center gap-2 flex-wrap border rounded-md p-2 bg-muted/30">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const el = audioPlayerRef.current;
                        if (playingUrl === url && el) {
                          el.pause();
                          setPlayingUrl(null);
                          return;
                        }
                        if (el) {
                          el.src = url;
                          el.onended = () => setPlayingUrl(null);
                          el.onerror = () => {
                            toast({
                              title: "Playback Failed",
                              description: "Could not play audio. The file may be unavailable.",
                              variant: "destructive",
                            });
                            setPlayingUrl(null);
                          };
                          el.play().catch(() => setPlayingUrl(null));
                          setPlayingUrl(url);
                        }
                      }}
                    >
                      {playingUrl === url ? (
                        <Square className="w-4 h-4 mr-2" />
                      ) : (
                        <Play className="w-4 h-4 mr-2" />
                      )}
                      {playingUrl === url ? "Pause" : "Play"}
                    </Button>
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      disabled={transcribingUrl !== null}
                      onClick={async () => {
                        setTranscribingUrl(url);
                        try {
                          // Must send cookies — object URLs may require auth; bare fetch can return HTML.
                          const response = await fetch(url, { credentials: "include" });
                          if (!response.ok) {
                            throw new Error("Could not load the recording. Try again while signed in.");
                          }
                          const arrayBuf = await response.arrayBuffer();
                          if (arrayBuf.byteLength < 1000) {
                            throw new Error("Recording file looks empty or corrupted. Try recording again.");
                          }
                          const bytes = new Uint8Array(arrayBuf);
                          // iOS uploads are M4A (ftyp…); use base64 path (same as mobile) — more reliable than multipart.
                          const isFtyp =
                            bytes.length >= 12 &&
                            bytes[4] === 0x66 &&
                            bytes[5] === 0x74 &&
                            bytes[6] === 0x79 &&
                            bytes[7] === 0x70;
                          const isWebm =
                            bytes.length >= 4 &&
                            bytes[0] === 0x1a &&
                            bytes[1] === 0x45 &&
                            bytes[2] === 0xdf &&
                            bytes[3] === 0xa3;
                          const urlExt = (url.split("?")[0].split(".").pop() || "").toLowerCase();
                          const preferBase64 =
                            isFtyp ||
                            urlExt === "m4a" ||
                            urlExt === "mp4" ||
                            urlExt === "caf" ||
                            (!isWebm && (url.includes("/objects/") || urlExt === "bin" || !urlExt));

                          let result: { text?: string };
                          if (preferBase64) {
                            let binary = "";
                            const chunk = 0x8000;
                            for (let i = 0; i < bytes.length; i += chunk) {
                              binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
                            }
                            const audioBase64 = btoa(binary);
                            const res = await fetch("/api/audio/transcribe-base64", {
                              method: "POST",
                              credentials: "include",
                              headers: { "Content-Type": "application/json", Accept: "application/json" },
                              body: JSON.stringify({
                                audioBase64,
                                fileName: "recording.m4a",
                              }),
                            });
                            if (!res.ok) {
                              const err = await res.json().catch(() => ({}));
                              throw new Error(err.error || err.message || "Transcription failed");
                            }
                            result = await res.json();
                          } else {
                            const mime = isWebm
                              ? "audio/webm"
                              : (response.headers.get("content-type") || "audio/webm");
                            const ext = isWebm ? "webm" : urlExt || "webm";
                            const form = new FormData();
                            form.append("audio", new Blob([arrayBuf], { type: mime }), `recording.${ext}`);
                            const res = await fetch("/api/audio/transcribe", {
                              method: "POST",
                              body: form,
                              credentials: "include",
                            });
                            if (!res.ok) {
                              const err = await res.json().catch(() => ({}));
                              throw new Error(err.error || err.message || "Transcription failed");
                            }
                            result = await res.json();
                          }
                          if (result.text) {
                            const newNote = appendVoiceTranscription(localNote || "", result.text);
                            commitNoteImmediately(newNote);
                            toast({
                              title: "Transcription Complete",
                              description: "Voice recording has been converted to text and added to notes.",
                            });
                          } else throw new Error("No transcription text received");
                        } catch (error: any) {
                          toast({
                            title: "Transcription Failed",
                            description: error.message || "Failed to transcribe audio. Please try again.",
                            variant: "destructive",
                          });
                        } finally {
                          setTranscribingUrl(null);
                        }
                      }}
                      data-testid={`button-transcribe-${field.id}-${idx}`}
                    >
                      {transcribingUrl === url ? (
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      ) : (
                        <Sparkles className="w-4 h-4 mr-2" />
                      )}
                      {transcribingUrl === url ? "Transcribing..." : "Convert to Text"}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive hover:bg-destructive/10"
                      onClick={() => {
                        if (audioPlayerRef.current && playingUrl === url) {
                          audioPlayerRef.current.pause();
                          setPlayingUrl(null);
                        }
                        const newUrls = audioUrls.filter(u => u !== url);
                        updateEntryWithAudioUrls(newUrls);
                      }}
                      data-testid={`button-remove-recording-${field.id}-${idx}`}
                    >
                      <Trash2 className="w-4 h-4 text-destructive" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
          {audioUrls.length > 0 && (
            <audio
              ref={audioPlayerRef}
              style={{ display: 'none' }}
              onEnded={() => setPlayingUrl(null)}
              onError={() => setPlayingUrl(null)}
            />
          )}
        </div>
      )}

      {/* Optional notes - photo fields and attached-photo evidence */}
      {showsPhotoExtras && (
        <div className="pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <Label htmlFor={`note-${field.id}`} className="text-sm font-bold text-muted-foreground">
              Notes (optional)
            </Label>
            {showAiTag && (
              <>
                <Badge variant="secondary" className="gap-1" data-testid={`badge-ai-note-${field.id}`}>
                  <Sparkles className="h-3 w-3" aria-hidden />
                  AI-generated
                </Badge>
                {onConfirmAiNote && !disabled && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs"
                    data-testid={`button-confirm-ai-note-${field.id}`}
                    onClick={() => {
                      setAiTagHere(false);
                      onConfirmAiNote();
                    }}
                  >
                    Confirm
                  </Button>
                )}
              </>
            )}
          </div>
          {isLabeledInspectionNote(localNote) ? (
            <>
              <Label
                htmlFor={`note-description-${field.id}`}
                className="mt-2 block text-sm font-bold"
              >
                Description
              </Label>
              <Textarea
                id={`note-description-${field.id}`}
                value={parseInspectionNote(localNote).description}
                onChange={(e) => {
                  const current = parseInspectionNote(localNote);
                  handleNoteChange(
                    formatInspectionNote({
                      ...current,
                      description: e.target.value,
                    }),
                  );
                }}
                placeholder="Add any observations or notes..."
                rows={3}
                className="mt-1"
                data-testid={`textarea-note-${field.id}`}
              />
              <InspectionNoteSectionsView
                note={localNote}
                className="mt-3"
                hideDescription
                showRecommendedActions={showRecommendedActions}
                showMaintenanceIssues={showMaintenanceIssues}
              />
            </>
          ) : (
            <>
              <Textarea
                id={`note-${field.id}`}
                value={localNote}
                onChange={(e) => handleNoteChange(e.target.value)}
                placeholder="Add any observations or notes..."
                rows={2}
                className="mt-1"
                data-testid={`textarea-note-${field.id}`}
              />
              <InspectionNoteSectionsView
                note={localNote}
                className="mt-3"
                hideDescription
                showRecommendedActions={showRecommendedActions}
                showMaintenanceIssues={showMaintenanceIssues}
              />
            </>
          )}
        </div>
      )}

      {inspectionId && onLogMaintenance && showsPhotoExtras && (
        <div className="pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              const fieldPhotos = (localPhotos?.length ? localPhotos : photos || []).filter(Boolean);
              onLogMaintenance(field.label, fieldPhotos, localNote || note || undefined);
            }}
            data-testid={`button-log-maintenance-${field.id}`}
            className="w-full min-h-11 justify-center border-primary/20 bg-[#e5f9f8] text-foreground hover:bg-[#d5f3f1]"
          >
            <Wrench className="w-4 h-4 mr-2 shrink-0" />
            Log Maintenance
          </Button>
        </div>
      )}

      {/* Mark for Review - Only for Check Out inspections WITH photos */}
      {isCheckOut && localPhotos.length > 0 && (
        <div className="pt-3 flex items-center space-x-2 min-h-11">
          <Checkbox
            id={`mark-review-${field.id}`}
            checked={localMarkedForReview}
            onCheckedChange={(checked) => {
              const isChecked = checked === true;
              setLocalMarkedForReview(isChecked);
              onMarkedForReviewChange?.(isChecked);
            }}
            data-testid={`checkbox-mark-review-${field.id}`}
            className="h-5 w-5"
          />
          <Label
            htmlFor={`mark-review-${field.id}`}
            className="text-sm font-medium cursor-pointer break-words min-w-0"
          >
            Mark for Comparison Report
          </Label>
        </div>
      )}
      </div>
    </div>
  );
}
