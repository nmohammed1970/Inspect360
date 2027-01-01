import { PreviewableImage } from "@/components/ImagePreview";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useLocation, useRoute, useSearch } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { AssetStockUse } from "@/pages/block-management/inventory/StockEmbeds";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { extractFileUrlFromUploadResponse, cn } from "@/lib/utils";
import { useLocale } from "@/contexts/LocaleContext";
import {
  Package,
  FileText,
  ExternalLink,
  Download,
  Loader2,
  Sparkles,
  Trash2,
  Plus,
  QrCode,
  Printer,
  RefreshCw,
} from "lucide-react";
import type { AssetInventory, Property, Block } from "@shared/schema";
import { BlockSelect, PropertySelect, SearchableSelect } from "@/components/SearchableSelect";
import { ModernFilePickerInline } from "@/components/ModernFilePickerInline";
import { LocaleDateInput } from "@/components/LocaleDateInput";
import { formGrid2 } from "@/lib/responsive";
import { FormPageLayout } from "@/components/FormPageLayout";
import { FormSection } from "@/components/FormSection";
import { UnsavedChangesDialog, useUnsavedChangesWarning } from "@/components/UnsavedChangesDialog";
import {
  ASSET_CATEGORIES,
  ASSET_CONDITION_LABELS,
  ASSET_CLEANLINESS_LABELS,
  ASSET_STATUS_LABELS,
  ASSET_RISK_LABELS,
  ASSET_SERVICE_REGIME_LABELS,
  ASSET_REPLACEMENT_CONFIDENCE_LABELS,
  ASSET_FUNDING_PROPOSAL_LABELS,
  ASSET_STATUSES,
  ASSET_RISK_LEVELS,
  ASSET_SERVICE_REGIMES,
  ASSET_REPLACEMENT_CONFIDENCE,
  ASSET_FUNDING_PROPOSAL_STATUSES,
  suggestAssetRef,
} from "@shared/assetInventory";
import { BLOCK_LOCATION_TYPES } from "@shared/blockManagementSchema";

const conditionLabels = ASSET_CONDITION_LABELS;
const cleanlinessLabels = ASSET_CLEANLINESS_LABELS;
const assetCategories = [...ASSET_CATEGORIES];

const BARE_OBJECT_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[^/]*$/i;

const normalizePhotoUrl = (url: string | null | undefined): string | null => {
  if (!url) return null;
  const trimmedUrl = url.trim();
  if (!trimmedUrl) return null;
  if (trimmedUrl.startsWith("http://") || trimmedUrl.startsWith("https://")) {
    try {
      const parsedUrl = new URL(trimmedUrl);
      if (parsedUrl.pathname.startsWith("/objects/")) {
        return `${parsedUrl.pathname}${parsedUrl.search}`;
      }
      return trimmedUrl;
    } catch {
      return trimmedUrl;
    }
  }
  if (trimmedUrl.startsWith("/objects/")) return trimmedUrl;
  if (trimmedUrl.startsWith("/")) return trimmedUrl;
  if (trimmedUrl.startsWith("objects/")) return `/${trimmedUrl}`;
  if (trimmedUrl.includes("/objects/")) {
    return trimmedUrl.slice(trimmedUrl.indexOf("/objects/"));
  }
  if (BARE_OBJECT_ID.test(trimmedUrl.replace(/^\.\/+/, ""))) {
    return `/objects/${trimmedUrl.replace(/^\.\/+/, "")}`;
  }
  return `/${trimmedUrl.replace(/^\/+/, "")}`;
};

const roundToTwoDecimals = (value: number): number => Math.round(value * 100) / 100;

const getYearsUsed = (datePurchased: Date | string | null | undefined): number => {
  if (!datePurchased) return 0;
  const purchasedAt = new Date(datePurchased);
  if (Number.isNaN(purchasedAt.getTime())) return 0;
  const years = Math.floor((Date.now() - purchasedAt.getTime()) / (1000 * 60 * 60 * 24 * 365));
  return Math.max(0, years);
};

const IMAGE_OBJECT_SEGMENT_EXT_RE = /\.(jpe?g|png|gif|webp|svg|bmp|ico|tiff?|heic|avif)$/i;

const isAssetDocumentPreviewUrl = (url: string | null | undefined): boolean => {
  if (!url) return false;
  const candidates = [url, normalizePhotoUrl(url) || url];
  for (const u of candidates) {
    const path = u.split("?")[0].toLowerCase();
    if (path.endsWith(".pdf")) return true;
  }
  for (const u of candidates) {
    const path = u.split("?")[0];
    const m = path.match(/\/objects\/([^/]+)$/i);
    if (!m) continue;
    if (IMAGE_OBJECT_SEGMENT_EXT_RE.test(m[1])) continue;
    return true;
  }
  return false;
};

const getAssetDocumentDownloadName = (url: string): string => {
  const resolved = normalizePhotoUrl(url) || url;
  const path = resolved.split("?")[0];
  const segment = path.split("/").filter(Boolean).pop() || "document";
  const safe = segment.replace(/[<>:"/\\|?*]/g, "_");
  if (safe.toLowerCase().endsWith(".pdf")) return safe;
  if (/\.[a-z0-9]{2,5}$/i.test(safe)) return safe;
  return `${safe}.pdf`;
};

function listHref(search: string) {
  const params = new URLSearchParams(search);
  const next = new URLSearchParams();
  const propertyId = params.get("propertyId");
  const blockId = params.get("blockId");
  if (propertyId) next.set("propertyId", propertyId);
  if (blockId) next.set("blockId", blockId);
  const q = next.toString();
  return q ? `/asset-inventory?${q}` : "/asset-inventory";
}

type RelatedPayload = {
  serviceHistory: Array<{ kind: string; at?: string | Date | null; title?: string; detail?: string | null; id?: string }>;
  inspectionEvidence: Array<{
    entryId: string;
    inspectionId: string;
    sectionRef?: string | null;
    note?: string | null;
    photos?: string[] | null;
    createdAt?: string | Date | null;
    inspectionType?: string | null;
  }>;
  workOrders: Array<{ id: string; status?: string; maintenanceRequestId?: string; createdAt?: string | Date | null }>;
  maintenanceRequests: Array<{ id: string; title: string; status?: string; createdAt?: string | Date | null }>;
};

export default function AssetInventoryFormPage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const { blockManagementEnabled, organization } = useCompanyModules();
  const locale = useLocale();
  const [, navigate] = useLocation();
  const search = useSearch();
  const [isNew] = useRoute("/asset-inventory/new");
  const [isEdit, editParams] = useRoute("/asset-inventory/:id/edit");
  const [isBmAlias, bmParams] = useRoute("/block-management/assets/:id");
  const assetId = isEdit ? editParams?.id : isBmAlias ? bmParams?.id : undefined;
  const urlParams = new URLSearchParams(search);
  const propertyIdFromUrl = urlParams.get("propertyId");
  const blockIdFromUrl = urlParams.get("blockId");
  const tabFromUrl = urlParams.get("tab") || "profile";
  const backHref = listHref(search);

  const [formData, setFormData] = useState<Partial<AssetInventory>>({});
  const [uploadedPhotos, setUploadedPhotos] = useState<string[]>([]);
  const [baseline, setBaseline] = useState("");
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false);
  const [photoUploadProgress, setPhotoUploadProgress] = useState(0);
  const [isSuggestingFromPhoto, setIsSuggestingFromPhoto] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState(tabFromUrl);
  const [locationDialogOpen, setLocationDialogOpen] = useState(false);
  const [newLocationName, setNewLocationName] = useState("");
  const [newLocationType, setNewLocationType] = useState<(typeof BLOCK_LOCATION_TYPES)[number]>("plant");

  const { data: existing, isLoading: loadingExisting } = useQuery<AssetInventory>({
    queryKey: ["/api/asset-inventory", assetId],
    enabled: Boolean(assetId),
  });

  const { data: related } = useQuery<RelatedPayload>({
    queryKey: ["/api/block-management/assets", assetId, "related"],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/assets/${assetId}/related`)).json(),
    enabled: Boolean(assetId) && blockManagementEnabled,
    retry: false,
  });

  const { data: properties = [] } = useQuery<Property[]>({ queryKey: ["/api/properties"] });
  const { data: blocks = [] } = useQuery<Block[]>({
    queryKey: ["/api/blocks", "summary"],
    queryFn: async () => {
      const res = await fetch("/api/blocks?summary=1", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load blocks");
      return res.json();
    },
  });
  const selectedBlockId = formData.blockId || "";
  const { data: blockLocations = [], refetch: refetchLocations } = useQuery<
    Array<{ id: string; name: string; locationType?: string | null }>
  >({
    queryKey: ["/api/block-management/blocks", selectedBlockId, "locations"],
    queryFn: async () => {
      const res = await fetch(`/api/block-management/blocks/${selectedBlockId}/locations`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to load block locations");
      return res.json();
    },
    enabled: Boolean(selectedBlockId) && blockManagementEnabled,
  });
  const locationOptions = useMemo(
    () =>
      blockLocations.map((loc) => ({
        value: loc.id,
        label: loc.name,
        description: loc.locationType || undefined,
        keywords: [loc.name, loc.locationType, loc.id].filter(Boolean).join(" "),
      })),
    [blockLocations],
  );

  useEffect(() => {
    if (existing && assetId) {
      setFormData(existing);
      setUploadedPhotos(existing.photos || []);
      setBaseline(JSON.stringify({ ...existing, photos: existing.photos || [] }));
      return;
    }
    if (isNew) {
      const initial: Partial<AssetInventory> = {
        assetStatus: "active",
        fundingProposalStatus: "none",
        replacementCurrency: "GBP",
      };
      if (propertyIdFromUrl) initial.propertyId = propertyIdFromUrl;
      else if (blockIdFromUrl) initial.blockId = blockIdFromUrl;
      setFormData(initial);
      setUploadedPhotos([]);
      setBaseline(JSON.stringify({ ...initial, photos: [] }));
    }
  }, [existing, assetId, isNew, propertyIdFromUrl, blockIdFromUrl]);

  useEffect(() => {
    const purchasePrice = Number(formData.purchasePrice);
    const expectedLifespanYears = Number(formData.expectedLifespanYears);
    const yearsUsed = getYearsUsed(formData.datePurchased as any);
    if (purchasePrice > 0 && expectedLifespanYears > 0) {
      const depreciationPerYear = roundToTwoDecimals(purchasePrice / expectedLifespanYears);
      const currentValue = roundToTwoDecimals(Math.max(0, purchasePrice - depreciationPerYear * yearsUsed));
      setFormData((prev) => {
        if (
          Number(prev.depreciationPerYear) === depreciationPerYear &&
          Number(prev.currentValue) === currentValue
        ) {
          return prev;
        }
        return {
          ...prev,
          depreciationPerYear: depreciationPerYear.toFixed(2) as any,
          currentValue: currentValue.toFixed(2) as any,
        };
      });
      return;
    }
    setFormData((prev) => {
      if (
        (prev.depreciationPerYear == null || prev.depreciationPerYear === "") &&
        (prev.currentValue == null || prev.currentValue === "")
      ) {
        return prev;
      }
      return { ...prev, depreciationPerYear: null, currentValue: null };
    });
  }, [formData.purchasePrice, formData.expectedLifespanYears, formData.datePurchased]);

  const currentSnapshot = useMemo(
    () => JSON.stringify({ ...formData, photos: uploadedPhotos }),
    [formData, uploadedPhotos],
  );
  const isDirty = Boolean(baseline) && currentSnapshot !== baseline;
  useUnsavedChangesWarning(isDirty);

  const saveMutation = useMutation({
    mutationFn: async (data: Partial<AssetInventory>) => {
      if (assetId) {
        const res = await apiRequest("PATCH", `/api/asset-inventory/${assetId}`, data);
        return res.json();
      }
      const res = await apiRequest("POST", "/api/asset-inventory", data);
      return res.json();
    },
    onSuccess: (result, variables) => {
      queryClient.invalidateQueries({ queryKey: ["/api/asset-inventory"] });
      if (variables.propertyId) {
        queryClient.invalidateQueries({ queryKey: ["/api/properties", variables.propertyId, "inventory"] });
      }
      if (variables.blockId) {
        queryClient.invalidateQueries({ queryKey: ["/api/blocks", variables.blockId, "inventory"] });
      }
      if (result?.serialWarning) {
        toast({
          title: "Saved — duplicate serial flagged",
          description: result.serialWarning.message,
        });
      } else {
      toast({
        title: "Success",
          description: assetId ? "Asset updated successfully" : "Asset created successfully",
      });
      }
      setBaseline(currentSnapshot);
      navigate(backHref);
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to save asset",
      });
    },
  });

  const createLocationMutation = useMutation({
    mutationFn: async () => {
      if (!selectedBlockId) throw new Error("Select a block first");
      const name = newLocationName.trim();
      if (!name) throw new Error("Location name is required");
      const res = await apiRequest("POST", `/api/block-management/blocks/${selectedBlockId}/locations`, {
        name,
        locationType: newLocationType,
        blockId: selectedBlockId,
      });
      return res.json();
    },
    onSuccess: (loc) => {
      refetchLocations();
      queryClient.invalidateQueries({
        queryKey: ["/api/block-management/blocks", selectedBlockId, "locations"],
      });
      setFormData((prev) => ({ ...prev, locationId: loc.id } as any));
      setLocationDialogOpen(false);
      setNewLocationName("");
      toast({ title: "Location created", description: loc.name });
    },
    onError: (e: Error) =>
      toast({ title: "Could not create location", description: e.message, variant: "destructive" }),
  });

  const convertCapexMutation = useMutation({
    mutationFn: async () => {
      if (!assetId) throw new Error("Save the asset first");
      const res = await apiRequest(
        "POST",
        `/api/block-management/assets/${assetId}/lifecycle/convert-to-capex`,
        {},
      );
      return res.json();
    },
    onSuccess: (payload) => {
      queryClient.invalidateQueries({ queryKey: ["/api/asset-inventory", assetId] });
      if (payload?.asset) setFormData(payload.asset);
      toast({
        title: "CAPEX project created",
        description: payload?.project?.title || "Funding proposal converted",
      });
    },
    onError: (e: Error) =>
      toast({ title: "CAPEX conversion failed", description: e.message, variant: "destructive" }),
  });

  const suggestAssetFieldsFromPhoto = async (photoUrl: string) => {
    setIsSuggestingFromPhoto(true);
    try {
      const res = await apiRequest("POST", "/api/ai/suggest-asset-from-photo", {
        photoUrl,
        assetName: formData.name || undefined,
      });
      const suggestion = await res.json();
      setFormData((prev) => ({
        ...prev,
        category: suggestion.category || prev.category,
        condition: suggestion.condition || prev.condition,
        cleanliness: suggestion.cleanliness || prev.cleanliness,
      }));
      toast({
        title: "AI filled asset details",
        description:
          suggestion.confidence === "low"
            ? "Low confidence — please review category, condition, and cleanliness."
            : `Suggested ${suggestion.category}`,
      });
    } catch (e: any) {
      toast({
        variant: "destructive",
        title: "AI suggestion failed",
        description: e?.message || "Could not analyze the photo. Fill fields manually.",
      });
    } finally {
      setIsSuggestingFromPhoto(false);
    }
  };

  const handlePhotoFilesSelected = async (files: File[], opts?: { runAi?: boolean }) => {
    if (files.length === 0) return;
    const runAi = opts?.runAi !== false;
    setIsUploadingPhotos(true);
    setPhotoUploadProgress(0);
    let firstImageUrl: string | null = null;
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const response = await fetch("/api/objects/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
        });
        if (!response.ok) throw new Error(`Failed to get upload URL: ${response.statusText}`);
        const data = await response.json();
        if (!data.uploadURL) throw new Error("Invalid upload URL response");
        let uploadURL = data.uploadURL;
        if (uploadURL.startsWith("/")) uploadURL = `${window.location.origin}${uploadURL}`;
        const uploadResponse = await fetch(uploadURL, {
          method: "PUT",
          body: file,
          headers: { "Content-Type": file.type },
        });
        if (!uploadResponse.ok) throw new Error(`Upload failed: ${uploadResponse.statusText}`);
        let photoUrl: string | null = null;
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
          photoUrl = extractFileUrlFromUploadResponse(
            {
            response: {
              body: responseBody,
                url: uploadResponse.headers.get("Location") || undefined,
              },
              meta: { originalUploadURL: uploadURL },
            },
            responseBody,
          );
        } catch {
          try {
            photoUrl = new URL(uploadURL).pathname;
          } catch {
            photoUrl = uploadURL;
          }
        }
        if (photoUrl) {
          const normalizedPhotoUrl = normalizePhotoUrl(photoUrl) || photoUrl;
          try {
            const absolute = normalizedPhotoUrl.startsWith("http")
                ? normalizedPhotoUrl
                : `${window.location.origin}${normalizedPhotoUrl.startsWith("/") ? "" : "/"}${normalizedPhotoUrl}`;
            await fetch("/api/objects/set-acl", {
              method: "PUT",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ photoUrl: absolute }),
            });
          } catch {
            /* non-fatal */
          }
          setUploadedPhotos((prev) => (prev.includes(normalizedPhotoUrl) ? prev : [...prev, normalizedPhotoUrl]));
          if (!firstImageUrl && (file.type.startsWith("image/") || /\.(jpe?g|png|webp|gif)$/i.test(file.name))) {
            firstImageUrl = normalizedPhotoUrl;
          }
        }
        setPhotoUploadProgress(Math.round(((i + 1) / files.length) * 100));
      }
      if (runAi && firstImageUrl) await suggestAssetFieldsFromPhoto(firstImageUrl);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Upload Error",
        description: error.message || "Failed to upload photos",
      });
    } finally {
      setIsUploadingPhotos(false);
    }
  };

  const requestLeave = (href: string) => {
    if (!isDirty) {
      navigate(href);
      return;
    }
    setPendingHref(href);
    setLeaveOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const convertDate = (value: any) => {
      if (!value || value === "") return null;
      if (value instanceof Date) return value;
      const parsed = new Date(value);
      return Number.isNaN(parsed.getTime()) ? null : parsed;
    };
    const toNullableNumericString = (value: any) => {
      if (value === null || value === undefined || value === "") return null;
      const numericValue = typeof value === "string" ? Number(value) : value;
      if (Number.isNaN(numericValue)) return null;
      return Number(numericValue).toFixed(2);
    };
    const assetStatus = (formData.assetStatus as string) || "active";
    if (assetStatus === "retired" && !String(formData.retirementReason || "").trim()) {
      toast({
        variant: "destructive",
        title: "Retirement reason required",
        description: "Provide a reason before retiring this asset.",
      });
      setActiveTab("profile");
      return;
    }
    saveMutation.mutate({
      organizationId: user?.organizationId || formData.organizationId,
      name: formData.name,
      assetRef: (formData.assetRef as string)?.trim() || null,
      assetStatus,
      retirementReason: formData.retirementReason || null,
      riskLevel: formData.riskLevel || null,
      serviceRegime: formData.serviceRegime || null,
      assetOwner: formData.assetOwner || null,
      manufacturer: formData.manufacturer || null,
      installationDate: convertDate(formData.installationDate),
      category: formData.category || null,
      description: formData.description || null,
      condition: formData.condition,
      cleanliness: formData.cleanliness || null,
      propertyId: formData.propertyId || null,
      blockId: formData.blockId || null,
      locationId: formData.locationId || null,
      location: formData.location || null,
      datePurchased: convertDate(formData.datePurchased),
      purchasePrice: toNullableNumericString(formData.purchasePrice),
      expectedLifespanYears: formData.expectedLifespanYears || null,
      depreciationPerYear: toNullableNumericString(formData.depreciationPerYear),
      currentValue: toNullableNumericString(formData.currentValue),
      supplier: formData.supplier || null,
      supplierContact: formData.supplierContact || null,
      serialNumber: formData.serialNumber || null,
      modelNumber: formData.modelNumber || null,
      warrantyExpiryDate: convertDate(formData.warrantyExpiryDate),
      lastMaintenanceDate: convertDate(formData.lastMaintenanceDate),
      nextMaintenanceDate: convertDate(formData.nextMaintenanceDate),
      maintenanceNotes: formData.maintenanceNotes || null,
      photos: uploadedPhotos.length > 0 ? uploadedPhotos : formData.photos || [],
      documents: formData.documents || [],
      replacementYear: formData.replacementYear || null,
      replacementEstimate: toNullableNumericString(formData.replacementEstimate),
      replacementCurrency: formData.replacementCurrency || "GBP",
      replacementEstimateDate: convertDate(formData.replacementEstimateDate),
      replacementEstimateSource: formData.replacementEstimateSource || null,
      replacementConfidence: formData.replacementConfidence || null,
      replacementConditionBasis: formData.replacementConditionBasis || null,
      fundingProposalStatus: formData.fundingProposalStatus || "none",
      fundingProposalNotes: formData.fundingProposalNotes || null,
    } as any);
  };

  const issueOrRotateQr = async (mode: "issue" | "rotate") => {
    if (!assetId) return;
    try {
      const path =
        mode === "rotate"
          ? `/api/block-management/assets/${assetId}/qr/rotate`
          : `/api/block-management/assets/${assetId}/qr`;
      const res = await apiRequest("POST", path, {});
      const asset = await res.json();
      setFormData((prev) => ({ ...prev, ...asset }));
      toast({
        title: mode === "rotate" ? "QR rotated (previous revoked)" : "QR token ready",
        description: asset.qrToken,
      });
    } catch (e: any) {
      toast({
        title: mode === "rotate" ? "QR rotate failed" : "QR issue failed",
        description: e?.message || "Enable Block Management module",
        variant: "destructive",
      });
    }
  };

  const renderDocumentCard = (url: string) => {
    const resolvedUrl = normalizePhotoUrl(url) || url;
    const downloadName = getAssetDocumentDownloadName(url);
    return (
      <div className="flex h-24 w-full flex-col items-center justify-center rounded border bg-muted/40 px-2 text-center">
        <FileText className="mb-1 h-8 w-8 text-primary" />
        <span className="text-xs font-medium">Document</span>
        <div className="mt-1 flex items-center gap-2 text-xs">
          <a href={resolvedUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
            <ExternalLink className="h-3.5 w-3.5" />
            View
          </a>
          <a href={resolvedUrl} download={downloadName} className="inline-flex items-center gap-1 text-primary hover:underline">
            <Download className="h-3.5 w-3.5" />
            Download
          </a>
        </div>
      </div>
    );
  };

  if (assetId && loadingExisting) {
    return <div className="p-6 text-muted-foreground">Loading asset…</div>;
  }

  const documents = (formData.documents || []).filter(Boolean) as string[];
  const evidenceDocs = [
    ...documents,
    ...(uploadedPhotos || []).filter((u) => isAssetDocumentPreviewUrl(u)),
  ];

  return (
    <>
      <form onSubmit={handleSubmit}>
        <FormPageLayout
        icon={Package}
          title={assetId ? "Asset detail" : "Add New Asset"}
        description={
            assetId
              ? "Profile, service history, evidence, work orders, documents and lifecycle"
              : "Register plant / equipment with location, risk and service regime"
          }
          backHref={backHref}
          backLabel="Back to Internal Inventory"
        actions={
            <>
              <Button type="button" variant="outline" onClick={() => requestLeave(backHref)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveMutation.isPending} data-testid="button-submit-asset">
                {saveMutation.isPending ? "Saving…" : assetId ? "Update Asset" : "Create Asset"}
              </Button>
            </>
          }
        >
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="mb-4 flex h-auto w-full flex-wrap justify-start gap-1">
              <TabsTrigger value="profile">Profile</TabsTrigger>
              {blockManagementEnabled ? (
                <>
                  <TabsTrigger value="service" disabled={!assetId}>
                    Service History
                  </TabsTrigger>
                  {organization?.bmInventoryEnabled ? <TabsTrigger value="parts" disabled={!assetId}>Parts used</TabsTrigger> : null}
                  <TabsTrigger value="evidence" disabled={!assetId}>
                    Inspection Evidence
                  </TabsTrigger>
                  <TabsTrigger value="work-orders" disabled={!assetId}>
                    Work Orders
                  </TabsTrigger>
                </>
              ) : null}
              <TabsTrigger value="documents">Documents</TabsTrigger>
              <TabsTrigger value="lifecycle">Lifecycle</TabsTrigger>
            </TabsList>

            <TabsContent value="profile" className="space-y-6">
              <FormSection title="Basic Information">
                <div className={formGrid2}>
                  <div className="col-span-full">
                    <Label htmlFor="name" required>
                      Asset Name / Label
                    </Label>
                    <Input
                      id="name"
                      value={formData.name || ""}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      placeholder="Enter asset name"
                      required
                      data-testid="input-asset-name"
                    />
                  </div>
                  <div>
                    <Label htmlFor="assetRef" required>
                      Unique reference
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        id="assetRef"
                        value={formData.assetRef || ""}
                        onChange={(e) => setFormData({ ...formData, assetRef: e.target.value })}
                        placeholder="e.g. PMP-001"
                        required={!assetId}
                        data-testid="input-asset-ref"
                      />
                            <Button
                              type="button"
                        variant="outline"
                        onClick={() =>
                          setFormData({
                            ...formData,
                            assetRef: suggestAssetRef({
                              name: formData.name,
                              category: formData.category,
                              serialNumber: formData.serialNumber,
                            }),
                          })
                        }
                      >
                        Suggest
                            </Button>
                          </div>
                  </div>
                  <div>
                    <Label>Status</Label>
                    <Select
                      value={(formData.assetStatus as string) || "active"}
                      onValueChange={(value) => setFormData({ ...formData, assetStatus: value })}
                    >
                      <SelectTrigger data-testid="select-asset-status">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ASSET_STATUSES.map((s) => (
                          <SelectItem key={s} value={s}>
                            {ASSET_STATUS_LABELS[s]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                      </div>
                  {(formData.assetStatus as string) === "retired" ? (
                    <div className="col-span-full">
                      <Label required>Retirement reason</Label>
                      <Textarea
                        value={formData.retirementReason || ""}
                        onChange={(e) => setFormData({ ...formData, retirementReason: e.target.value })}
                        rows={2}
                        data-testid="textarea-retirement-reason"
                      />
                      </div>
                  ) : null}
                  <div>
                    <Label htmlFor="category">Asset type / Category</Label>
                    <Select
                      value={formData.category || ""}
                      onValueChange={(value) => setFormData({ ...formData, category: value })}
                    >
                      <SelectTrigger data-testid="select-category">
                        <SelectValue placeholder="Select category" />
                      </SelectTrigger>
                      <SelectContent>
                        {assetCategories.map((cat) => (
                          <SelectItem key={cat} value={cat}>
                            {cat}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="condition" required>
                      Condition
                    </Label>
                    <Select
                      value={formData.condition || ""}
                      onValueChange={(value) => setFormData({ ...formData, condition: value as any })}
                    >
                      <SelectTrigger data-testid="select-condition">
                        <SelectValue placeholder="Select condition" />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(conditionLabels).map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Risk</Label>
                    <Select
                      value={(formData.riskLevel as string) || ""}
                      onValueChange={(value) => setFormData({ ...formData, riskLevel: value })}
                    >
                      <SelectTrigger data-testid="select-risk-level">
                        <SelectValue placeholder="Select risk" />
                      </SelectTrigger>
                      <SelectContent>
                        {ASSET_RISK_LEVELS.map((r) => (
                          <SelectItem key={r} value={r}>
                            {ASSET_RISK_LABELS[r]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Service regime</Label>
                    <Select
                      value={(formData.serviceRegime as string) || ""}
                      onValueChange={(value) => setFormData({ ...formData, serviceRegime: value })}
                    >
                      <SelectTrigger data-testid="select-service-regime">
                        <SelectValue placeholder="Select regime" />
                      </SelectTrigger>
                      <SelectContent>
                        {ASSET_SERVICE_REGIMES.map((r) => (
                          <SelectItem key={r} value={r}>
                            {ASSET_SERVICE_REGIME_LABELS[r]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Cleanliness</Label>
                    <Select
                      value={formData.cleanliness || ""}
                      onValueChange={(value) => setFormData({ ...formData, cleanliness: value as any })}
                    >
                      <SelectTrigger data-testid="select-cleanliness">
                        <SelectValue placeholder="Select cleanliness" />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(cleanlinessLabels).map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                <div>
                    <Label>Owner / dutyholder</Label>
                    <Input
                      value={formData.assetOwner || ""}
                      onChange={(e) => setFormData({ ...formData, assetOwner: e.target.value })}
                      data-testid="input-asset-owner"
                    />
                  </div>
                  <div className="col-span-full">
                  <Label htmlFor="description">Description</Label>
                  <Textarea
                    id="description"
                    value={formData.description || ""}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="Detailed description of the asset..."
                    rows={3}
                    data-testid="textarea-description"
                  />
                </div>
              </div>
              </FormSection>

              <FormSection
                title="Asset Photos"
                description="Upload a photo and AI will select category, condition, and cleanliness."
              >
                {uploadedPhotos.length > 0 && (
                  <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4">
                    {uploadedPhotos.map((url, index) => (
                      <div key={index} className="relative">
                        {isAssetDocumentPreviewUrl(url) ? (
                          renderDocumentCard(url)
                        ) : (
                          <PreviewableImage
                            src={normalizePhotoUrl(url) || url}
                            alt={`Asset file ${index + 1}`}
                            title="Asset photo"
                            showHint={false}
                            gallery={uploadedPhotos
                              .filter((item) => !isAssetDocumentPreviewUrl(item))
                              .map((item, photoIndex) => ({
                                src: normalizePhotoUrl(item) || item,
                                alt: `Asset file ${photoIndex + 1}`,
                                title: "Asset photo",
                              }))}
                            index={uploadedPhotos.slice(0, index).filter((item) => !isAssetDocumentPreviewUrl(item)).length}
                            className="h-24 w-full rounded object-cover"
                          />
                        )}
                        <Button
                          type="button"
                          size="icon"
                          variant="destructive"
                          className="absolute right-1 top-1 h-6 w-6"
                          onClick={() => setUploadedPhotos((prev) => prev.filter((_, i) => i !== index))}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
                <ModernFilePickerInline
                  onFilesSelected={(files) =>
                    handlePhotoFilesSelected(files, { runAi: uploadedPhotos.length === 0 })
                  }
                  maxFiles={10}
                  accept="image/*,.pdf,application/pdf"
                  multiple
                  isUploading={isUploadingPhotos || isSuggestingFromPhoto}
                  uploadProgress={photoUploadProgress}
                  height={160}
                />
                {isSuggestingFromPhoto && (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <Sparkles className="h-4 w-4 text-primary" />
                    Analyzing photo with AI…
                  </div>
                )}
              </FormSection>

              <FormSection title="Location & Assignment">
                <div className={formGrid2}>
                  <div>
                    <Label>Property</Label>
                    <PropertySelect
                      properties={properties}
                      value={formData.propertyId || ""}
                      onValueChange={(value) =>
                        setFormData({ ...formData, propertyId: value, blockId: undefined })
                      }
                      data-testid="select-property"
                    />
                  </div>
                  <div>
                    <Label>Block</Label>
                    <BlockSelect
                      blocks={blocks}
                      value={formData.blockId || ""}
                      onValueChange={(value) =>
                        setFormData({
                          ...formData,
                          blockId: value,
                          propertyId: undefined,
                          locationId: undefined,
                        } as any)
                      }
                      data-testid="select-block"
                    />
                  </div>
                  <div className="col-span-full">
                    <Label htmlFor="location">Specific Location</Label>
                    <Input
                      id="location"
                      value={formData.location || ""}
                      onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                      placeholder="e.g., Unit 101 - Kitchen"
                      data-testid="input-location"
                    />
                  </div>
                  {blockManagementEnabled ? (
                    <>
                      <div className="col-span-full">
                        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                          <Label>Block location</Label>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!selectedBlockId}
                            onClick={() => setLocationDialogOpen(true)}
                            data-testid="button-create-block-location"
                          >
                            <Plus className="mr-1 h-3.5 w-3.5" />
                            Create location
                          </Button>
                </div>
                        <SearchableSelect
                          options={locationOptions}
                          value={formData.locationId || ""}
                          onValueChange={(value) =>
                            setFormData({
                              ...formData,
                              locationId: value || undefined,
                            } as any)
                          }
                          allowNone
                          noneLabel="No block location"
                          noneValue=""
                          disabled={!selectedBlockId}
                          placeholder={
                            selectedBlockId
                              ? "Search or select location"
                              : "Select a block first"
                          }
                          searchPlaceholder="Search locations..."
                          emptyText="No locations for this block yet."
                          data-testid="select-block-location"
                        />
              </div>
                      {assetId ? (
                        <div className="col-span-full flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid="button-issue-asset-qr"
                            onClick={() => issueOrRotateQr("issue")}
                          >
                            <QrCode className="mr-1 h-3.5 w-3.5" />
                            Issue / show QR
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid="button-rotate-asset-qr"
                            onClick={() => issueOrRotateQr("rotate")}
                          >
                            <RefreshCw className="mr-1 h-3.5 w-3.5" />
                            Rotate (revoke)
                          </Button>
                          {formData.qrToken ? (
                            <Button type="button" variant="secondary" size="sm" asChild>
                              <Link href={`/asset-inventory/${assetId}/qr-print`}>
                                <Printer className="mr-1 h-3.5 w-3.5" />
                                Print label
                              </Link>
                            </Button>
                          ) : null}
                          {formData.qrToken ? (
                            <span className="text-xs font-mono text-muted-foreground">
                              {formData.qrToken}
                            </span>
                          ) : null}
                          {formData.qrRotatedAt ? (
                            <Badge variant="outline" className="text-xs">
                              Last rotated{" "}
                              {locale.formatDate(new Date(formData.qrRotatedAt as any), "d MMM yyyy")}
                            </Badge>
                          ) : null}
                        </div>
                      ) : (
                        <p className="col-span-full text-xs text-muted-foreground">
                          Save the asset first to issue a QR label.
                        </p>
                      )}
                    </>
                  ) : null}
                </div>
              </FormSection>

              <FormSection title="Purchase & Financial Information">
                <div className={formGrid2}>
                  <div>
                    <Label>Date Purchased</Label>
                    <LocaleDateInput
                      id="datePurchased"
                      value={formData.datePurchased}
                      onChange={(ymd) =>
                        setFormData({
                          ...formData,
                          datePurchased: ymd ? (new Date(`${ymd}T12:00:00`) as any) : undefined,
                        })
                      }
                      data-testid="input-date-purchased"
                    />
                  </div>
                  <div>
                    <Label>Installation date</Label>
                    <LocaleDateInput
                      id="installationDate"
                      value={formData.installationDate}
                      onChange={(ymd) =>
                        setFormData({
                          ...formData,
                          installationDate: ymd ? (new Date(`${ymd}T12:00:00`) as any) : undefined,
                        })
                      }
                      data-testid="input-installation-date"
                    />
                  </div>
                  <div>
                    <Label>Purchase Price ({locale.currencySymbol})</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={formData.purchasePrice?.toString() || ""}
                      onChange={(e) => setFormData({ ...formData, purchasePrice: e.target.value as any })}
                      placeholder="0.00"
                      data-testid="input-purchase-price"
                    />
                  </div>
                  <div>
                    <Label>Expected Lifespan (years)</Label>
                    <Input
                      type="number"
                      value={formData.expectedLifespanYears?.toString() || ""}
                      onChange={(e) =>
                        setFormData({ ...formData, expectedLifespanYears: parseInt(e.target.value) as any })
                      }
                      placeholder="10"
                      data-testid="input-lifespan"
                    />
                  </div>
                  <div>
                    <Label>Depreciation per Year ({locale.currencySymbol})</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={formData.depreciationPerYear?.toString() || ""}
                      readOnly
                      data-testid="input-depreciation"
                    />
                  </div>
                  <div>
                    <Label>Current Value ({locale.currencySymbol})</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={formData.currentValue?.toString() || ""}
                      readOnly
                      data-testid="input-current-value"
                    />
                  </div>
                </div>
              </FormSection>

              <FormSection title="Supplier & Product Information">
                <div className={formGrid2}>
                  <div>
                    <Label>Manufacturer</Label>
                    <Input
                      value={formData.manufacturer || ""}
                      onChange={(e) => setFormData({ ...formData, manufacturer: e.target.value })}
                      data-testid="input-manufacturer"
                    />
                  </div>
                  <div>
                    <Label>Supplier</Label>
                    <Input
                      value={formData.supplier || ""}
                      onChange={(e) => setFormData({ ...formData, supplier: e.target.value })}
                      data-testid="input-supplier"
                    />
                  </div>
                  <div>
                    <Label>Supplier Contact</Label>
                    <Input
                      value={formData.supplierContact || ""}
                      onChange={(e) => setFormData({ ...formData, supplierContact: e.target.value })}
                      data-testid="input-supplier-contact"
                    />
                  </div>
                  <div>
                    <Label>Serial Number</Label>
                    <Input
                      value={formData.serialNumber || ""}
                      onChange={(e) => setFormData({ ...formData, serialNumber: e.target.value })}
                      data-testid="input-serial-number"
                    />
                  </div>
                  <div>
                    <Label>Model Number</Label>
                    <Input
                      value={formData.modelNumber || ""}
                      onChange={(e) => setFormData({ ...formData, modelNumber: e.target.value })}
                      data-testid="input-model-number"
                    />
                  </div>
                  <div>
                    <Label>Warranty Expiry Date</Label>
                    <LocaleDateInput
                      id="warrantyExpiryDate"
                      value={formData.warrantyExpiryDate}
                      onChange={(ymd) =>
                        setFormData({
                          ...formData,
                          warrantyExpiryDate: ymd ? (new Date(`${ymd}T12:00:00`) as any) : undefined,
                        })
                      }
                      disablePast
                      data-testid="input-warranty-expiry"
                    />
                  </div>
                </div>
              </FormSection>

              <FormSection title="Maintenance Information">
                <div className={formGrid2}>
                  <div>
                    <Label>Last Maintenance Date</Label>
                    <LocaleDateInput
                      id="lastMaintenanceDate"
                      value={formData.lastMaintenanceDate}
                      onChange={(ymd) =>
                        setFormData({
                          ...formData,
                          lastMaintenanceDate: ymd ? (new Date(`${ymd}T12:00:00`) as any) : undefined,
                        })
                      }
                      data-testid="input-last-maintenance"
                    />
                  </div>
                  <div>
                    <Label>Next Maintenance Date</Label>
                    <LocaleDateInput
                      id="nextMaintenanceDate"
                      value={formData.nextMaintenanceDate}
                      onChange={(ymd) =>
                        setFormData({
                          ...formData,
                          nextMaintenanceDate: ymd ? (new Date(`${ymd}T12:00:00`) as any) : undefined,
                        })
                      }
                      data-testid="input-next-maintenance"
                    />
                  </div>
                  <div className="col-span-full">
                    <Label>Maintenance Notes</Label>
                    <Textarea
                      value={formData.maintenanceNotes || ""}
                      onChange={(e) => setFormData({ ...formData, maintenanceNotes: e.target.value })}
                      rows={3}
                      data-testid="textarea-maintenance-notes"
                    />
                  </div>
                </div>
              </FormSection>
            </TabsContent>

            <TabsContent value="service" className="space-y-4">
              <FormSection title="Service history" description="Linked maintenance and inspection activity.">
                {(related?.serviceHistory || []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">No service history linked yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {related!.serviceHistory.map((row, i) => (
                      <li key={`${row.kind}-${row.id || i}`} className="rounded border p-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline">{row.kind.replace(/_/g, " ")}</Badge>
                          {row.at ? (
                            <span className="text-muted-foreground">
                              {locale.formatDate(new Date(row.at), "d MMM yyyy")}
                            </span>
                          ) : null}
        </div>
                        <p className="mt-1 font-medium">{row.title}</p>
                        {row.detail ? <p className="text-muted-foreground">{row.detail}</p> : null}
                      </li>
                    ))}
                  </ul>
                )}
              </FormSection>
            </TabsContent>

            <TabsContent value="parts" className="space-y-4">
              {assetId ? <AssetStockUse assetId={assetId} assetName={formData.name || "Asset"} /> : null}
            </TabsContent>

            <TabsContent value="evidence" className="space-y-4">
              <FormSection title="Inspection evidence" description="Entries linked to this asset.">
                {(related?.inspectionEvidence || []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">No inspection evidence linked.</p>
                ) : (
                  <ul className="space-y-2">
                    {related!.inspectionEvidence.map((row) => (
                      <li key={row.entryId} className="rounded border p-3 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium">{row.sectionRef || "Entry"}</span>
                          {row.inspectionId ? (
                            <Link
                              href={`/inspections/${row.inspectionId}/capture`}
                              className="text-xs text-primary hover:underline"
                            >
                              Open inspection
                            </Link>
                          ) : null}
                        </div>
                        {row.note ? <p className="mt-1 text-muted-foreground">{row.note}</p> : null}
                        {row.photos && row.photos.length > 0 ? (
                          <p className="mt-1 text-xs text-muted-foreground">{row.photos.length} photo(s)</p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </FormSection>
            </TabsContent>

            <TabsContent value="work-orders" className="space-y-4">
              <FormSection title="Work orders" description="Jobs linked via inspection entries for this asset.">
                {(related?.workOrders || []).length === 0 &&
                (related?.maintenanceRequests || []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">No linked work orders yet.</p>
                ) : (
                  <div className="space-y-3">
                    {(related?.maintenanceRequests || []).map((mr) => (
                      <div key={mr.id} className="rounded border p-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary">{mr.status || "open"}</Badge>
                          <Link href={`/maintenance/${mr.id}`} className="font-medium text-primary hover:underline">
                            {mr.title}
                          </Link>
                        </div>
                      </div>
                    ))}
                    {(related?.workOrders || []).map((wo) => (
                      <div key={wo.id} className="rounded border p-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline">WO {wo.status}</Badge>
                          <span className="font-mono text-xs">{wo.id.slice(0, 8)}</span>
                          {wo.maintenanceRequestId ? (
                            <Link
                              href={`/maintenance/${wo.maintenanceRequestId}`}
                              className="text-xs text-primary hover:underline"
                            >
                              Parent job
                            </Link>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </FormSection>
            </TabsContent>

            <TabsContent value="documents" className="space-y-4">
              <FormSection title="Documents" description="Manuals, warranties and uploaded PDFs.">
                {evidenceDocs.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No documents yet. Upload PDFs in the Profile photos picker or attach URLs to documents.
                  </p>
                ) : (
                  <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4">
                    {evidenceDocs.map((url, index) => (
                      <div key={`${url}-${index}`}>{renderDocumentCard(url)}</div>
                    ))}
                  </div>
                )}
              </FormSection>
            </TabsContent>

            <TabsContent value="lifecycle" className="space-y-4">
              <FormSection
                title="Replacement forecast"
                description="Expected year, estimate and funding proposal — not a valuation."
              >
                <div className={formGrid2}>
                  <div>
                    <Label>Expected replacement year</Label>
                    <Input
                      type="number"
                      value={formData.replacementYear?.toString() || ""}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          replacementYear: e.target.value ? parseInt(e.target.value, 10) : null,
                        })
                      }
                      data-testid="input-replacement-year"
                    />
      </div>
                  <div>
                    <Label>Estimate ({formData.replacementCurrency || "GBP"})</Label>
          <Input
                      type="number"
                      step="0.01"
                      value={formData.replacementEstimate?.toString() || ""}
                      onChange={(e) =>
                        setFormData({ ...formData, replacementEstimate: e.target.value as any })
                      }
                      data-testid="input-replacement-estimate"
          />
        </div>
                  <div>
                    <Label>Currency</Label>
                    <Input
                      value={formData.replacementCurrency || "GBP"}
                      onChange={(e) => setFormData({ ...formData, replacementCurrency: e.target.value })}
                      data-testid="input-replacement-currency"
                    />
              </div>
                  <div>
                    <Label>Estimate date</Label>
                    <LocaleDateInput
                      id="replacementEstimateDate"
                      value={formData.replacementEstimateDate}
                      onChange={(ymd) =>
                        setFormData({
                          ...formData,
                          replacementEstimateDate: ymd
                            ? (new Date(`${ymd}T12:00:00`) as any)
                            : undefined,
                        })
                      }
                    />
              </div>
                  <div className="col-span-full">
                    <Label>Estimate source</Label>
                    <Input
                      value={formData.replacementEstimateSource || ""}
                      onChange={(e) =>
                        setFormData({ ...formData, replacementEstimateSource: e.target.value })
                      }
                      placeholder="Surveyor quote, OEM, board estimate…"
                    />
                  </div>
                  <div>
                    <Label>Confidence</Label>
                    <Select
                      value={(formData.replacementConfidence as string) || ""}
                      onValueChange={(value) =>
                        setFormData({ ...formData, replacementConfidence: value })
                      }
                    >
                      <SelectTrigger data-testid="select-replacement-confidence">
                        <SelectValue placeholder="Select confidence" />
                  </SelectTrigger>
                  <SelectContent>
                        {ASSET_REPLACEMENT_CONFIDENCE.map((c) => (
                          <SelectItem key={c} value={c}>
                            {ASSET_REPLACEMENT_CONFIDENCE_LABELS[c]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
                  <div>
                    <Label>Funding proposal</Label>
                    <Select
                      value={(formData.fundingProposalStatus as string) || "none"}
                      onValueChange={(value) =>
                        setFormData({ ...formData, fundingProposalStatus: value })
                      }
                    >
                      <SelectTrigger data-testid="select-funding-proposal">
                        <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                        {ASSET_FUNDING_PROPOSAL_STATUSES.map((s) => (
                          <SelectItem key={s} value={s}>
                            {ASSET_FUNDING_PROPOSAL_LABELS[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
                  <div className="col-span-full">
                    <Label>Condition basis</Label>
                    <Textarea
                      value={formData.replacementConditionBasis || ""}
                      onChange={(e) =>
                        setFormData({ ...formData, replacementConditionBasis: e.target.value })
                      }
                      rows={2}
                    />
            </div>
                  <div className="col-span-full">
                    <Label>Funding proposal notes</Label>
                    <Textarea
                      value={formData.fundingProposalNotes || ""}
                      onChange={(e) =>
                        setFormData({ ...formData, fundingProposalNotes: e.target.value })
                      }
                      rows={3}
                    />
      </div>
                  {blockManagementEnabled && assetId ? (
                    <div className="col-span-full flex flex-wrap items-center gap-2">
                    <Button
                        type="button"
                        disabled={
                          convertCapexMutation.isPending ||
                          (formData.fundingProposalStatus as string) !== "approved" ||
                          Boolean(formData.capexProjectId)
                        }
                        onClick={() => convertCapexMutation.mutate()}
                        data-testid="button-convert-capex"
                      >
                        {convertCapexMutation.isPending
                          ? "Converting…"
                          : "Convert approved proposal to CAPEX"}
                    </Button>
                      {formData.capexProjectId ? (
                        <Link
                          href="/block-management/projects"
                          className={cn("text-sm text-primary hover:underline")}
                        >
                          View CAPEX projects
                        </Link>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          Requires funding status Approved and BM S20 enabled.
                      </span>
                  )}
                    </div>
                  ) : null}
                    </div>
              </FormSection>
            </TabsContent>
          </Tabs>
        </FormPageLayout>
      </form>

      <Dialog open={locationDialogOpen} onOpenChange={setLocationDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create block location</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label required>Name</Label>
              <Input
                value={newLocationName}
                onChange={(e) => setNewLocationName(e.target.value)}
                placeholder="e.g. B1 plant room"
                data-testid="input-new-location-name"
              />
                    </div>
            <div>
              <Label>Type</Label>
              <Select
                value={newLocationType}
                onValueChange={(v) => setNewLocationType(v as (typeof BLOCK_LOCATION_TYPES)[number])}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BLOCK_LOCATION_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t.replace(/_/g, " ")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
                    </div>
                    </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setLocationDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={createLocationMutation.isPending}
              onClick={() => createLocationMutation.mutate()}
              data-testid="button-confirm-create-location"
            >
              {createLocationMutation.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <UnsavedChangesDialog
        open={leaveOpen}
        onOpenChange={setLeaveOpen}
        onDiscard={() => {
          if (pendingHref) navigate(pendingHref);
          setPendingHref(null);
        }}
      />
    </>
  );
}
