import { PreviewableImage } from "@/components/ImagePreview";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useLocation, useRoute, useSearch } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { extractFileUrlFromUploadResponse, cn } from "@/lib/utils";
import { useLocale } from "@/contexts/LocaleContext";
import { Package, FileText, ExternalLink, Download, Loader2, Sparkles, Trash2 } from "lucide-react";
import type { AssetInventory, Property, Block } from "@shared/schema";
import { BlockSelect, PropertySelect } from "@/components/SearchableSelect";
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
} from "@shared/assetInventory";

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

export default function AssetInventoryFormPage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const locale = useLocale();
  const [, navigate] = useLocation();
  const search = useSearch();
  const [isNew] = useRoute("/asset-inventory/new");
  const [isEdit, editParams] = useRoute("/asset-inventory/:id/edit");
  const assetId = isEdit ? editParams?.id : undefined;
  const urlParams = new URLSearchParams(search);
  const propertyIdFromUrl = urlParams.get("propertyId");
  const blockIdFromUrl = urlParams.get("blockId");
  const backHref = listHref(search);

  const [formData, setFormData] = useState<Partial<AssetInventory>>({});
  const [uploadedPhotos, setUploadedPhotos] = useState<string[]>([]);
  const [baseline, setBaseline] = useState("");
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false);
  const [photoUploadProgress, setPhotoUploadProgress] = useState(0);
  const [isSuggestingFromPhoto, setIsSuggestingFromPhoto] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  const { data: existing, isLoading: loadingExisting } = useQuery<AssetInventory>({
    queryKey: ["/api/asset-inventory", assetId],
    enabled: Boolean(assetId),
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

  useEffect(() => {
    if (existing && assetId) {
      setFormData(existing);
      setUploadedPhotos(existing.photos || []);
      setBaseline(JSON.stringify({ ...existing, photos: existing.photos || [] }));
      return;
    }
    if (isNew) {
      const initial: Partial<AssetInventory> = {};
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
    onSuccess: (_result, variables) => {
      queryClient.invalidateQueries({ queryKey: ["/api/asset-inventory"] });
      if (variables.propertyId) {
        queryClient.invalidateQueries({ queryKey: ["/api/properties", variables.propertyId, "inventory"] });
      }
      if (variables.blockId) {
        queryClient.invalidateQueries({ queryKey: ["/api/blocks", variables.blockId, "inventory"] });
      }
      toast({
        title: "Success",
        description: assetId ? "Asset updated successfully" : "Asset created successfully",
      });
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
    saveMutation.mutate({
      organizationId: user?.organizationId || formData.organizationId,
      name: formData.name,
      category: formData.category || null,
      description: formData.description || null,
      condition: formData.condition,
      cleanliness: formData.cleanliness || null,
      propertyId: formData.propertyId || null,
      blockId: formData.blockId || null,
      locationId: (formData as any).locationId || null,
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
    } as any);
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

  return (
    <>
      <form onSubmit={handleSubmit}>
        <FormPageLayout
        icon={Package}
          title={assetId ? "Edit Asset" : "Add New Asset"}
        description={
            assetId
              ? "Update asset information and photos"
              : "Add an asset and its details to your inventory"
          }
          backHref={backHref}
          backLabel="Back to Asset Inventory"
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
          <FormSection title="Basic Information">
                <div className={formGrid2}>
                  <div className="col-span-2">
                <Label htmlFor="name" required>
                  Asset Name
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
                    <Label htmlFor="category">Category</Label>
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
                    <Label htmlFor="cleanliness">Cleanliness</Label>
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
              <div className="col-span-2">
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
                    setFormData({ ...formData, blockId: value, propertyId: undefined })
                  }
                  data-testid="select-block"
                />
                  </div>
                  <div className="col-span-2">
                    <Label htmlFor="location">Specific Location</Label>
                    <Input
                      id="location"
                      value={formData.location || ""}
                      onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                  placeholder="e.g., Unit 101 - Kitchen"
                      data-testid="input-location"
                    />
                  </div>
                  <div className="col-span-2">
                    <Label htmlFor="locationId">Block location ID (optional)</Label>
                    <Input
                      id="locationId"
                      value={(formData as any).locationId || ""}
                      onChange={(e) =>
                        setFormData({ ...formData, locationId: e.target.value || undefined } as any)
                      }
                      placeholder="block_locations UUID"
                      data-testid="input-location-id"
                    />
                  </div>
                  {assetId ? (
                    <div className="col-span-2 flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="button-issue-asset-qr"
                        onClick={async () => {
                          try {
                            const res = await apiRequest(
                              "POST",
                              `/api/block-management/assets/${assetId}/qr`,
                              {},
                            );
                            const asset = await res.json();
                            setFormData({ ...formData, qrToken: asset.qrToken } as any);
                            toast({ title: "QR token ready", description: asset.qrToken });
                          } catch (e: any) {
                            toast({
                              title: "QR issue failed",
                              description: e?.message || "Enable Block Management module",
                              variant: "destructive",
                            });
                          }
                        }}
                      >
                        Issue / show QR token
                      </Button>
                      {(formData as any).qrToken ? (
                        <span className="text-xs font-mono text-muted-foreground">
                          {(formData as any).qrToken}
                        </span>
                      ) : null}
                    </div>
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
                  <div className="col-span-2">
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
        </FormPageLayout>
            </form>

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
