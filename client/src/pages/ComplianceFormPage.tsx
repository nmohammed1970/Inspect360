import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation, useRoute } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { extractFileUrlFromUploadResponse } from "@/lib/utils";
import { useBackHref } from "@/navigation/useBackHref";
import type { ComplianceDocument, Property, Block } from "@shared/schema";

const uploadSchema = z.object({
  title: z.string().min(1, "Title is required"),
  documentType: z.string().min(1, "Type is required"),
  propertyId: z.string().optional(),
  blockId: z.string().optional(),
  expiryDate: z.string().optional(),
});

type FormValues = z.infer<typeof uploadSchema>;

export default function ComplianceFormPage() {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const [isEdit, editParams] = useRoute("/compliance/:id/edit");
  const docId = isEdit ? editParams?.id : undefined;
  const backHref = useBackHref("/compliance");
  const [documentUrls, setDocumentUrls] = useState<string[]>([]);

  const form = useForm<FormValues>({
    resolver: zodResolver(uploadSchema),
    defaultValues: {
      title: "",
      documentType: "other",
      propertyId: "",
      blockId: "",
      expiryDate: "",
    },
  });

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

  useEffect(() => {
    if (!existing) return;
    form.reset({
      title: existing.title || "",
      documentType: existing.documentType || "other",
      propertyId: existing.propertyId || "",
      blockId: existing.blockId || "",
      expiryDate: existing.expiryDate
        ? new Date(existing.expiryDate as any).toISOString().split("T")[0]
        : "",
    });
    if (existing.documentUrl) setDocumentUrls([existing.documentUrl]);
  }, [existing, form]);

  const saveMutation = useMutation({
    mutationFn: async (data: FormValues) => {
      const payload = {
        ...data,
        propertyId: data.propertyId || null,
        blockId: data.blockId || null,
        documentUrl: documentUrls[0] || existing?.documentUrl,
        documentUrls: documentUrls.length ? documentUrls : undefined,
      };
      if (docId) {
        const res = await apiRequest("PATCH", `/api/compliance/${docId}`, payload);
        return res.json();
      }
      const res = await apiRequest("POST", "/api/compliance", payload);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/compliance"] });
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
            disabled={saveMutation.isPending || (!docId && documentUrls.length === 0)}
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
          <div>
            <Label required>Title</Label>
            <Input {...form.register("title")} data-testid="input-compliance-title" />
          </div>
          <div>
            <Label required>Type</Label>
            <Select
              value={form.watch("documentType")}
              onValueChange={(v) => form.setValue("documentType", v)}
            >
              <SelectTrigger data-testid="select-document-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="gas_safety">Gas Safety</SelectItem>
                <SelectItem value="electrical">Electrical</SelectItem>
                <SelectItem value="fire_risk">Fire Risk</SelectItem>
                <SelectItem value="epc">EPC</SelectItem>
                <SelectItem value="insurance">Insurance</SelectItem>
                <SelectItem value="licence">Licence</SelectItem>
                <SelectItem value="other">Other</SelectItem>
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
              placeholder="Optional property"
              onValueChange={(v) => form.setValue("propertyId", v)}
              data-testid="select-property"
            />
          </div>
          <div>
            <Label>Block</Label>
            <BlockSelect
              blocks={blocks}
              value={form.watch("blockId") || ""}
              allowNone
              noneLabel="None"
              placeholder="Optional block"
              onValueChange={(v) => form.setValue("blockId", v)}
              data-testid="select-block"
            />
          </div>
          <div>
            <Label>Expiry date</Label>
            <LocaleDateInput
              value={form.watch("expiryDate")}
              onChange={(ymd) => form.setValue("expiryDate", ymd ?? "")}
            />
          </div>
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
                  if (uploadURL.startsWith("/")) uploadURL = `${window.location.origin}${uploadURL}`;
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
                        response: { body, url: uploadResponse.headers.get("Location") || undefined },
                        meta: { originalUploadURL: uploadURL },
                      },
                      body,
                    );
                  } catch {
                    photoUrl = new URL(uploadURL).pathname;
                  }
                  if (photoUrl) setDocumentUrls((prev) => [...prev, photoUrl!]);
                }
              }}
            />
            {documentUrls.length > 0 ? (
              <p className="text-xs text-muted-foreground">{documentUrls.length} file(s) attached</p>
            ) : null}
          </div>
        </FormSection>
      </form>
    </FormPageLayout>
  );
}
