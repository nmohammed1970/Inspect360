import { PreviewableImage } from "@/components/ImagePreview";
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation, useRoute, useSearch } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Wrench, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BlockSelect, PropertySelect } from "@/components/SearchableSelect";
import { FormPageLayout } from "@/components/FormPageLayout";
import { FormSection } from "@/components/FormSection";
import { ModernFilePickerInline } from "@/components/ModernFilePickerInline";
import { LocaleDateInput } from "@/components/LocaleDateInput";
import { UnsavedChangesDialog, useUnsavedChangesWarning } from "@/components/UnsavedChangesDialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { useLocale } from "@/contexts/LocaleContext";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { extractFileUrlFromUploadResponse } from "@/lib/utils";
import { useBackHref } from "@/navigation/useBackHref";
import { insertMaintenanceRequestSchema } from "@shared/schema";
import type { InspectionCategory, MaintenanceRequest, Property, Block } from "@shared/schema";
import { IvyCueStrip } from "@/components/ivy/IvyCueStrip";
import { IvyEntityLiveFlow } from "@/components/ivy/IvyEntityLiveFlow";

const createMaintenanceSchema = insertMaintenanceRequestSchema
  .omit({ organizationId: true })
  .extend({
    title: z.string().min(1, "Title is required"),
    propertyId: z.string().optional(),
    blockId: z.string().optional(),
    priority: z.enum(["low", "medium", "high", "urgent"]),
    dueDate: z.string().optional().or(z.date().optional()),
  })
  .refine((data) => data.propertyId || data.blockId, {
    message: "Either a property or a block must be selected",
    path: ["propertyId"],
  });

type FormValues = z.infer<typeof createMaintenanceSchema>;

export default function MaintenanceFormPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const locale = useLocale();
  const [, navigate] = useLocation();
  const search = useSearch();
  const [isNew] = useRoute("/maintenance/new");
  const [isEdit, editParams] = useRoute("/maintenance/:id/edit");
  const requestId = isEdit ? editParams?.id : undefined;
  const propertyIdFromUrl = new URLSearchParams(search).get("propertyId");
  const blockIdFromUrl = new URLSearchParams(search).get("blockId");
  const backHref = useBackHref("/maintenance");

  const [uploadedImages, setUploadedImages] = useState<string[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [baseline, setBaseline] = useState("");
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  const form = useForm<FormValues>({
    resolver: zodResolver(createMaintenanceSchema),
    defaultValues: {
      title: "",
      description: "",
      propertyId: propertyIdFromUrl || "",
      blockId: blockIdFromUrl || "",
      priority: "medium",
      reportedBy: user?.id || "",
    },
  });

  const { data: existing, isLoading } = useQuery<MaintenanceRequest>({
    queryKey: ["/api/maintenance", requestId],
    enabled: Boolean(requestId),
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

  const { data: repairTypes } = useQuery<InspectionCategory[]>({ queryKey: ["/api/repair-types"], retry: false });
  // A type that was deleted later still shows on the repair that has it.
  const repairTypeNames = Array.from(
    new Set([...(Array.isArray(repairTypes) ? repairTypes.map((type) => type.name) : []), ...(existing?.category ? [existing.category] : [])]),
  );

  useEffect(() => {
    if (existing && requestId) {
      form.reset({
        title: existing.title,
        description: existing.description || "",
        propertyId: existing.propertyId || undefined,
        blockId: existing.blockId || undefined,
        priority: (existing.priority as "low" | "medium" | "high" | "urgent") || "medium",
        category: existing.category || null,
        reportedBy: existing.reportedBy || user?.id || "",
        dueDate: existing.dueDate
          ? new Date(existing.dueDate as any).toISOString().split("T")[0]
          : undefined,
      });
      setUploadedImages(existing.photoUrls || []);
      setBaseline(JSON.stringify({ ...existing, photos: existing.photoUrls || [] }));
      return;
    }
    if (isNew) {
      const initial = {
        title: "",
        description: "",
        propertyId: propertyIdFromUrl || "",
        blockId: blockIdFromUrl || "",
        priority: "medium" as const,
        reportedBy: user?.id || "",
      };
      form.reset(initial);
      setUploadedImages([]);
      setBaseline(JSON.stringify({ ...initial, photos: [] }));
    }
  }, [existing, requestId, isNew, propertyIdFromUrl, blockIdFromUrl, user?.id, form]);

  const dirty =
    baseline !== "" &&
    (JSON.stringify({ ...form.getValues(), photos: uploadedImages }) !== baseline ||
      form.formState.isDirty);
  useUnsavedChangesWarning(dirty);

  const saveMutation = useMutation({
    mutationFn: async (data: FormValues) => {
      const payload = {
        ...data,
        reportedBy: user?.id || "",
        photoUrls: uploadedImages.length > 0 ? uploadedImages : undefined,
        propertyId: data.propertyId || undefined,
        blockId: data.blockId || undefined,
      };
      if (requestId) {
        const res = await apiRequest("PATCH", `/api/maintenance/${requestId}`, payload);
        return res.json();
      }
      const res = await apiRequest("POST", "/api/maintenance", payload);
      return res.json();
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["/api/maintenance"] });
      toast({
        title: "Success",
        description: requestId
          ? "Maintenance request updated successfully"
          : "Maintenance request created successfully",
      });
      navigate(created?.id ? `/maintenance` : backHref);
    },
    onError: () => {
      toast({
        title: "Error",
        description: requestId
          ? "Failed to update maintenance request"
          : "Failed to create maintenance request",
        variant: "destructive",
      });
    },
  });

  const handleFiles = async (files: File[]) => {
    if (!files.length) return;
    setIsUploading(true);
    try {
      for (const file of files) {
        const response = await fetch("/api/objects/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
        });
        if (!response.ok) throw new Error("Failed to get upload URL");
        const data = await response.json();
        let uploadURL = data.uploadURL;
        if (uploadURL.startsWith("/")) uploadURL = `${window.location.origin}${uploadURL}`;
        const uploadResponse = await fetch(uploadURL, {
          method: "PUT",
          body: file,
          headers: { "Content-Type": file.type },
        });
        if (!uploadResponse.ok) throw new Error("Upload failed");
        let photoUrl: string | null = null;
        try {
          const text = await uploadResponse.text();
          const body = text ? JSON.parse(text) : null;
          photoUrl = extractFileUrlFromUploadResponse(
            {
              response: { body, url: uploadResponse.headers.get("Location") || undefined },
              meta: { originalUploadURL: uploadURL },
            },
            body,
          );
        } catch {
          photoUrl = new URL(uploadURL).pathname;
        }
        if (photoUrl) {
          setUploadedImages((prev) => (prev.includes(photoUrl!) ? prev : [...prev, photoUrl!]));
        }
      }
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Upload Failed",
        description: error.message || "Failed to upload images",
      });
    } finally {
      setIsUploading(false);
    }
  };

  const requestLeave = (href: string) => {
    if (!dirty) {
      navigate(href);
      return;
    }
    setPendingHref(href);
    setLeaveOpen(true);
  };

  if (requestId && isLoading) {
    return <div className="container mx-auto p-6">Loading...</div>;
  }

  return (
    <>
      <FormPageLayout
        icon={Wrench}
        title={requestId ? "Edit Maintenance Request" : "Create Maintenance Request"}
        description="Submit a maintenance request for a property or block"
        backHref={backHref}
        actions={
          <>
            <Button type="button" variant="outline" onClick={() => requestLeave(backHref)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="maintenance-form"
              disabled={saveMutation.isPending || isUploading}
              data-testid="button-submit-request"
            >
              {saveMutation.isPending
                ? requestId
                  ? "Updating..."
                  : "Creating..."
                : requestId
                  ? "Update Request"
                  : "Create Request"}
            </Button>
          </>
        }
      >
        {requestId ? (
          <div className="mb-4 space-y-3 surface-glass-panel p-3">
            <IvyCueStrip contextType="maintenance" contextId={requestId} />
            <IvyEntityLiveFlow maintenanceId={requestId} />
          </div>
        ) : null}

        <Form {...form}>
          <form
            id="maintenance-form"
            onSubmit={form.handleSubmit((data) => saveMutation.mutate(data))}
            className="space-y-6"
          >
            <FormSection title="Request details">
              <FormField
                control={form.control}
                name="title"
                render={({ field }) => (
                  <FormItem className="md:col-span-2">
                    <FormLabel required>Title</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder="e.g., Leaking tap in kitchen" data-testid="input-title" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem className="md:col-span-2">
                    <FormLabel>Description</FormLabel>
                    <FormControl>
                      <Textarea
                        {...field}
                        value={field.value || ""}
                        rows={4}
                        placeholder="Describe the issue..."
                        data-testid="input-description"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="propertyId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Property</FormLabel>
                    <FormControl>
                      <PropertySelect
                        properties={properties}
                        value={field.value || ""}
                        allowNone
                        noneLabel="None"
                        onValueChange={(v) => {
                          field.onChange(v);
                          if (v) form.setValue("blockId", "");
                        }}
                        data-testid="select-property"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="blockId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Block</FormLabel>
                    <FormControl>
                      <BlockSelect
                        blocks={blocks}
                        value={field.value || ""}
                        allowNone
                        noneLabel="None"
                        onValueChange={(v) => {
                          field.onChange(v);
                          if (v) form.setValue("propertyId", "");
                        }}
                        data-testid="select-block"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="priority"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Priority</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger data-testid="select-priority">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="low">Low</SelectItem>
                        <SelectItem value="medium">Medium</SelectItem>
                        <SelectItem value="high">High</SelectItem>
                        <SelectItem value="urgent">Urgent</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {repairTypeNames.length > 0 ? (
                <FormField
                  control={form.control}
                  name="category"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Repair type</FormLabel>
                      <Select
                        value={field.value || "none"}
                        onValueChange={(value) => field.onChange(value === "none" ? null : value)}
                        disabled={user?.role === "contractor"}
                      >
                        <FormControl>
                          <SelectTrigger data-testid="select-repair-type">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="none">Not set</SelectItem>
                          {repairTypeNames.map((name) => (
                            <SelectItem key={name} value={name}>
                              {name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ) : null}
              <FormField
                control={form.control}
                name="dueDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Due date ({locale.dateFormat.toUpperCase()})</FormLabel>
                    <FormControl>
                      <LocaleDateInput
                        value={typeof field.value === "string" ? field.value : undefined}
                        onChange={(ymd) => field.onChange(ymd ?? "")}
                        data-testid="input-due-date"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </FormSection>
            <FormSection title="Photos">
              <div className="space-y-3 md:col-span-2">
                <ModernFilePickerInline
                  accept="image/*"
                  multiple
                  onFilesSelected={handleFiles}
                  isUploading={isUploading}
                />
                {uploadedImages.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {uploadedImages.map((url) => (
                      <div key={url} className="relative aspect-video overflow-hidden rounded border">
                        <PreviewableImage src={url} alt="Maintenance" className="h-full w-full object-cover" />
                        <Button
                          type="button"
                          size="icon"
                          variant="destructive"
                          className="absolute right-1 top-1 h-7 w-7"
                          onClick={() => setUploadedImages((prev) => prev.filter((u) => u !== url))}
                        >
                          <X className="h-3 w-3" />
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </FormSection>
          </form>
        </Form>
      </FormPageLayout>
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
