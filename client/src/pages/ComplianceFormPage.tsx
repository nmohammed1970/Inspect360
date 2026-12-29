import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation, useRoute, useSearch } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2, ShieldAlert, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BlockSelect, PropertySelect } from "@/components/SearchableSelect";
import { useCompliancePeople } from "@/components/CertificateReview";
import { FormPageLayout } from "@/components/FormPageLayout";
import { FormSection } from "@/components/FormSection";
import { ModernFilePickerInline } from "@/components/ModernFilePickerInline";
import { LocaleDateInput } from "@/components/LocaleDateInput";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { extractFileUrlFromUploadResponse, sortByName } from "@/lib/utils";
import { useBackHref } from "@/navigation/useBackHref";
import { DEFAULT_COMPLIANCE_DOC_TYPES } from "@shared/complianceDocTypes";
import type { ComplianceDocument, Property, Block } from "@shared/schema";

const uploadSchema = z
  .object({
    title: z.string().min(1, "Title is required"),
    documentType: z.string().min(1, "Type is required"),
    propertyId: z.string().optional(),
    blockId: z.string().optional(),
    validFrom: z.string().min(1, "Valid from date is required"),
    expiryDate: z.string().min(1, "Expiry date is required"),
    responsibleUserId: z.string().optional(),
    providerName: z.string().trim().max(160).optional(),
    providerEmail: z.union([z.literal(""), z.string().trim().email("Enter a valid email address")]).optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.propertyId && !data.blockId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["propertyId"],
        message: "Select a property, a block, or both",
      });
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["blockId"],
        message: "Select a property, a block, or both",
      });
    }
    if (data.validFrom && data.expiryDate && data.expiryDate < data.validFrom) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["expiryDate"],
        message: "Expiry date must be on or after Valid from",
      });
    }
  });

type FormValues = z.infer<typeof uploadSchema>;

export default function ComplianceFormPage() {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const search = useSearch();
  const searchParams = new URLSearchParams(search);
  const prefillPropertyId = searchParams.get("propertyId") || "";
  const prefillBlockId = searchParams.get("blockId") || "";
  const prefillDocumentType = searchParams.get("documentType") || "";
  const [isEdit, editParams] = useRoute("/compliance/:id/edit");
  const docId = isEdit ? editParams?.id : undefined;
  const backHref = useBackHref("/compliance");
  const [documentUrls, setDocumentUrls] = useState<string[]>([]);
  const [selectedPropertyIds, setSelectedPropertyIds] = useState<string[]>([]);

  const form = useForm<FormValues>({
    resolver: zodResolver(uploadSchema),
    defaultValues: {
      title: "",
      documentType: prefillDocumentType,
      propertyId: prefillPropertyId,
      blockId: prefillBlockId,
      validFrom: new Date().toISOString().split("T")[0],
      expiryDate: "",
      responsibleUserId: "",
      providerName: "",
      providerEmail: "",
    },
  });
  type Reading = { state: "idle" | "reading" } | { state: "done"; filled: string[] } | { state: "nothing"; note: string };
  const [reading, setReading] = useState<Reading>({ state: "idle" });
  const readStarted = useRef(false);
  const today = useRef(new Date().toISOString().split("T")[0]);

  /** Fills only what the person hasn't already entered. */
  const fillFromFile = async (documentUrl: string) => {
    setReading({ state: "reading" });
    try {
      const found = await (await apiRequest("POST", "/api/compliance/read-document", { documentUrl })).json();
      const now = form.getValues();
      const filled: string[] = [];
      const set = (field: keyof FormValues, value: string | null | undefined, label: string, empty = !now[field]) => {
        if (!value || !empty) return;
        form.setValue(field, value, { shouldValidate: true });
        filled.push(label);
      };
      set("documentType", found.documentType, "the type");
      set("validFrom", found.validFrom, "the valid from date", !now.validFrom || now.validFrom === today.current);
      set("expiryDate", found.expiryDate, "the expiry date");
      set("providerName", found.providerName, "the provider's name");
      set("providerEmail", found.providerEmail, "the provider's email");
      set("propertyId", found.propertyId, "the property", !now.propertyId && !now.blockId);
      setReading(filled.length ? { state: "done", filled } : { state: "nothing", note: found.note || "Nothing new was found in this file. Please fill in the details." });
    } catch {
      setReading({ state: "nothing", note: "The document couldn't be read automatically. Please fill in the details." });
    }
  };
  const { people } = useCompliancePeople();

  const watchedBlockId = form.watch("blockId");
  const watchedType = form.watch("documentType");

  const { data: existing, isLoading } = useQuery<ComplianceDocument>({
    queryKey: ["/api/compliance", docId],
    enabled: Boolean(docId),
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
  const { data: customDocTypes = [] } = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ["/api/compliance/document-types"],
  });

  const allDocumentTypes = useMemo(() => {
    const custom = customDocTypes.map((t) => t.name).filter(Boolean);
    return Array.from(new Set([...DEFAULT_COMPLIANCE_DOC_TYPES, ...custom])).sort((a, b) =>
      a.localeCompare(b),
    );
  }, [customDocTypes]);

  const blockProperties = useMemo(() => {
    if (!watchedBlockId) return [];
    return sortByName(properties.filter((p) => p.blockId === watchedBlockId));
  }, [properties, watchedBlockId]);

  useEffect(() => {
    if (docId || existing) return;
    if (!prefillPropertyId && !prefillBlockId) return;
    form.setValue("propertyId", prefillPropertyId);
    form.setValue("blockId", prefillBlockId);
  }, [docId, existing, prefillPropertyId, prefillBlockId, form]);

  useEffect(() => {
    if (!existing) return;
    form.reset({
      title: (existing as any).title || existing.documentType || "",
      documentType: existing.documentType || "",
      propertyId: existing.propertyId || "",
      blockId: existing.blockId || "",
      validFrom: existing.validFrom
        ? new Date(existing.validFrom as any).toISOString().split("T")[0]
        : existing.createdAt
          ? new Date(existing.createdAt as any).toISOString().split("T")[0]
          : new Date().toISOString().split("T")[0],
      expiryDate: existing.expiryDate
        ? new Date(existing.expiryDate as any).toISOString().split("T")[0]
        : "",
      responsibleUserId: existing.responsibleUserId || "",
      providerName: existing.providerName || "",
      providerEmail: existing.providerEmail || "",
    });
    if (existing.documentUrl) setDocumentUrls([existing.documentUrl]);
  }, [existing, form]);

  // Keep title in sync with type on create when title is empty or still matches previous type
  useEffect(() => {
    if (docId) return;
    if (!watchedType) return;
    const currentTitle = form.getValues("title");
    if (!currentTitle || allDocumentTypes.includes(currentTitle)) {
      form.setValue("title", watchedType, { shouldValidate: true });
    }
  }, [watchedType, docId, form, allDocumentTypes]);

  const saveMutation = useMutation({
    mutationFn: async (data: FormValues) => {
      const payload = {
        ...data,
        propertyId: data.propertyId || null,
        blockId: data.blockId || null,
        validFrom: data.validFrom || null,
        expiryDate: data.expiryDate || null,
        responsibleUserId: data.responsibleUserId || null,
        // When editing, the last file added replaces the one on record.
        documentUrl: (docId ? documentUrls[documentUrls.length - 1] : documentUrls[0]) || existing?.documentUrl,
        documentUrls: documentUrls.length ? documentUrls : undefined,
        propertyIds:
          !docId && selectedPropertyIds.length > 0 ? selectedPropertyIds : undefined,
      };
      if (docId) {
        const res = await apiRequest("PATCH", `/api/compliance/${docId}`, payload);
        return res.json();
      }
      const res = await apiRequest("POST", "/api/compliance", payload);
      return res.json();
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["/api/compliance"] });
      if (vars.propertyId) {
        queryClient.invalidateQueries({
          queryKey: ["/api/properties", vars.propertyId, "compliance"],
        });
      }
      if (vars.blockId) {
        queryClient.invalidateQueries({
          queryKey: ["/api/blocks", vars.blockId, "compliance"],
        });
      }
      for (const propId of selectedPropertyIds) {
        queryClient.invalidateQueries({
          queryKey: ["/api/properties", propId, "compliance"],
        });
      }
      toast({
        title: "Success",
        description: docId ? "Document updated" : "Document uploaded",
      });
      navigate(backHref);
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to save document",
      });
    },
  });

  const togglePropertySelection = (propertyId: string) => {
    setSelectedPropertyIds((prev) =>
      prev.includes(propertyId)
        ? prev.filter((id) => id !== propertyId)
        : [...prev, propertyId],
    );
  };

  const toggleAllBlockProperties = () => {
    if (selectedPropertyIds.length === blockProperties.length) {
      setSelectedPropertyIds([]);
    } else {
      setSelectedPropertyIds(blockProperties.map((p) => p.id));
    }
  };

  if (docId && isLoading) {
    return <div className="container mx-auto p-6">Loading...</div>;
  }

  return (
    <FormPageLayout
      icon={ShieldAlert}
      title={docId ? "Edit Compliance Document" : "Upload Compliance Document"}
      description="Certificates, licences, and compliance evidence"
      backHref={backHref}
      actions={
        <>
          <Button type="button" variant="outline" onClick={() => navigate(backHref)}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="compliance-form"
            disabled={saveMutation.isPending || reading.state === "reading" || (!docId && documentUrls.length === 0)}
            data-testid="button-submit-compliance"
          >
            {saveMutation.isPending ? "Saving..." : docId ? "Update" : "Upload"}
          </Button>
        </>
      }
    >
      <form
        id="compliance-form"
        className="space-y-6"
        onSubmit={form.handleSubmit((data) => saveMutation.mutate(data))}
      >
        <FormSection title="Document">
          <div className="md:col-span-2 space-y-2">
            <Label required={!docId}>File{docId ? " (optional replacement)" : ""}</Label>
            <ModernFilePickerInline
              accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,application/pdf,image/*"
              multiple
              onFilesSelected={async (files) => {
                for (const file of files) {
                  const response = await fetch("/api/objects/upload", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    credentials: "include",
                  });
                  if (!response.ok) continue;
                  const data = await response.json();
                  let uploadURL = data.uploadURL as string;
                  if (uploadURL.startsWith("/")) {
                    uploadURL = `${window.location.origin}${uploadURL}`;
                  }
                  const uploadResponse = await fetch(uploadURL, {
                    method: "PUT",
                    body: file,
                    headers: { "Content-Type": file.type },
                  });
                  if (!uploadResponse.ok) continue;
                  let photoUrl: string | null = null;
                  try {
                    const text = await uploadResponse.text();
                    const body = text ? JSON.parse(text) : null;
                    photoUrl = extractFileUrlFromUploadResponse(
                      {
                        response: {
                          body,
                          url: uploadResponse.headers.get("Location") || undefined,
                        },
                        meta: { originalUploadURL: uploadURL },
                      },
                      body,
                    );
                  } catch {
                    photoUrl = new URL(uploadURL).pathname;
                  }
                  if (photoUrl) {
                    setDocumentUrls((prev) => [...prev, photoUrl!]);
                    // The first file of a new upload fills in the form.
                    if (!docId && !readStarted.current) {
                      readStarted.current = true;
                      void fillFromFile(photoUrl);
                    }
                  }
                }
              }}
            />
            {documentUrls.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                {documentUrls.length} file(s) attached
              </p>
            ) : !docId ? (
              <p className="text-xs text-muted-foreground">
                Add the certificate first and we'll fill in what we can find in it.
              </p>
            ) : null}
            {reading.state === "reading" ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status" data-testid="text-reading-document">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Reading the document…
              </p>
            ) : reading.state === "done" ? (
              <p className="flex items-start gap-2 rounded-md border border-teal-200 bg-teal-50 px-3 py-2 text-sm text-teal-900" role="status" data-testid="text-document-filled">
                <Sparkles className="mt-0.5 h-4 w-4 flex-none" aria-hidden />
                <span>AI filled in {reading.filled.join(", ")} from the document. Please check before saving.</span>
              </p>
            ) : reading.state === "nothing" ? (
              <p className="text-sm text-muted-foreground" role="status" data-testid="text-document-not-read">{reading.note}</p>
            ) : null}
          </div>

          <div>
            <Label required>Title</Label>
            <Input {...form.register("title")} data-testid="input-compliance-title" />
          </div>
          <div>
            <Label required>Type</Label>
            <Select
              value={form.watch("documentType") || undefined}
              onValueChange={(v) => form.setValue("documentType", v, { shouldValidate: true })}
            >
              <SelectTrigger data-testid="select-document-type">
                <SelectValue placeholder="Select document type" />
              </SelectTrigger>
              <SelectContent>
                {allDocumentTypes.map((type) => (
                  <SelectItem key={type} value={type}>
                    {type}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Property</Label>
            <PropertySelect
              properties={properties}
              value={form.watch("propertyId") || ""}
              allowNone
              noneLabel="None"
              placeholder="Select property"
              onValueChange={(v) =>
                form.setValue("propertyId", v, { shouldValidate: true })
              }
              data-testid="select-property"
            />
            {form.formState.errors.propertyId ? (
              <p className="mt-1 text-sm text-destructive">
                {form.formState.errors.propertyId.message}
              </p>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">
                Select a property, a block, or both
              </p>
            )}
          </div>
          <div>
            <Label>Block</Label>
            <BlockSelect
              blocks={blocks}
              value={form.watch("blockId") || ""}
              allowNone
              noneLabel="None"
              placeholder="Select block"
              onValueChange={(v) => {
                form.setValue("blockId", v, { shouldValidate: true });
                setSelectedPropertyIds([]);
              }}
              data-testid="select-block"
            />
            {form.formState.errors.blockId ? (
              <p className="mt-1 text-sm text-destructive">
                {form.formState.errors.blockId.message}
              </p>
            ) : null}
          </div>
          <div>
            <Label required>Valid from</Label>
            <LocaleDateInput
              value={form.watch("validFrom")}
              onChange={(ymd) => form.setValue("validFrom", ymd ?? "", { shouldValidate: true })}
              data-testid="input-valid-from"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Document counts as compliance evidence from this date (not the upload or last-edit
              date).
            </p>
          </div>
          <div>
            <Label required>Expiry date</Label>
            <LocaleDateInput
              value={form.watch("expiryDate")}
              onChange={(ymd) => form.setValue("expiryDate", ymd ?? "", { shouldValidate: true })}
              data-testid="input-expiry-date"
            />
            {form.formState.errors.expiryDate ? (
              <p className="mt-1 text-sm text-destructive">
                {form.formState.errors.expiryDate.message}
              </p>
            ) : null}
          </div>
          <div>
            <Label>Provider name</Label>
            <Input {...form.register("providerName")} placeholder="Company or engineer that issued it" data-testid="input-provider-name" />
            <p className="mt-1 text-xs text-muted-foreground">Optional.</p>
          </div>
          <div>
            <Label>Provider email</Label>
            <Input type="email" {...form.register("providerEmail")} placeholder="name@provider.co.uk" data-testid="input-provider-email" />
            {form.formState.errors.providerEmail ? (
              <p className="mt-1 text-sm text-destructive">{form.formState.errors.providerEmail.message}</p>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">
                Optional. We email the provider 30 and 7 days before expiry, and once expired, asking them to renew it.
              </p>
            )}
          </div>
          <div>
            <Label>Responsible person</Label>
            <Select
              value={people.some((person) => person.id === form.watch("responsibleUserId")) ? form.watch("responsibleUserId") : "everyone"}
              onValueChange={(v) => form.setValue("responsibleUserId", v === "everyone" ? "" : v)}
            >
              <SelectTrigger data-testid="select-responsible-person">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="everyone">All owners and compliance staff</SelectItem>
                {people.map((person) => (
                  <SelectItem key={person.id} value={person.id}>
                    {person.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="mt-1 text-xs text-muted-foreground">
              Gets a reminder 60, 30 and 7 days before the certificate expires, and once it has expired.
            </p>
          </div>
          {!docId && watchedBlockId && blockProperties.length > 0 ? (
            <div className="md:col-span-2 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-sm font-medium">Also apply to properties (optional)</Label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={toggleAllBlockProperties}
                  data-testid="button-toggle-all-properties"
                >
                  {selectedPropertyIds.length === blockProperties.length
                    ? "Deselect All"
                    : "Select All"}
                </Button>
              </div>
              <div className="border rounded-md p-3 max-h-48 overflow-y-auto space-y-2">
                {blockProperties.map((property) => (
                  <div key={property.id} className="flex items-center gap-2">
                    <Checkbox
                      id={`property-${property.id}`}
                      checked={selectedPropertyIds.includes(property.id)}
                      onCheckedChange={() => togglePropertySelection(property.id)}
                      data-testid={`checkbox-property-${property.id}`}
                    />
                    <Label
                      htmlFor={`property-${property.id}`}
                      className="text-sm cursor-pointer flex-1"
                    >
                      {property.name}
                    </Label>
                  </div>
                ))}
              </div>
              {selectedPropertyIds.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  Document will also be applied to {selectedPropertyIds.length} propert
                  {selectedPropertyIds.length === 1 ? "y" : "ies"}
                </p>
              ) : null}
            </div>
          ) : null}
        </FormSection>
      </form>
    </FormPageLayout>
  );
}
