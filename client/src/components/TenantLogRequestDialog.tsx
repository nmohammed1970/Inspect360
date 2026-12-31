import { useEntitlement } from "@/hooks/useEntitlement";
import { PreviewableImage } from "@/components/ImagePreview";
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { AlertTriangle, ClipboardList, Home, ImagePlus, Loader2, MapPin, Sparkles, X } from "lucide-react";
import { ObjectUploader } from "@/components/ObjectUploader";
import {
  MaintenanceAiAnalysisView,
  applyMaintenanceAiNote,
} from "@/components/MaintenanceAiAnalysisView";
import { formatInspectionNote, parseInspectionNote } from "@shared/inspectionNoteSections";
import { dialogContentBase } from "@/lib/responsive";
import { cn } from "@/lib/utils";

interface TenantLogRequestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccessNavigate?: () => void;
}

export function TenantLogRequestDialog({
  open,
  onOpenChange,
  onSuccessNavigate,
}: TenantLogRequestDialogProps) {
  const { toast } = useToast();
  const { data: entitlement } = useEntitlement();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("medium");
  const [category, setCategory] = useState("");
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const [aiSuggestions, setAiSuggestions] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const { data: tenancyData } = useQuery<any>({
    queryKey: ["/api/tenant/tenancy"],
    enabled: open,
  });
  const { data: categories = [] } = useQuery<Array<{ name: string }>>({
    queryKey: ["/api/tenant/maintenance-categories"],
    enabled: open,
  });

  const property = tenancyData?.property;
  const hasTenancy = !!tenancyData?.tenancy?.propertyId;

  const resetForm = () => {
    setTitle("");
    setDescription("");
    setPriority("medium");
    setCategory("");
    setPhotoUrls([]);
    setAiSuggestions("");
    setIsAnalyzing(false);
  };

  useEffect(() => {
    if (!open) resetForm();
  }, [open]);

  const analyzeMutation = useMutation({
    mutationFn: async ({ imageUrl, issueDescription }: { imageUrl: string; issueDescription: string }) => {
      const res = await apiRequest("POST", "/api/maintenance/analyze-image", {
        imageUrl,
        issueDescription,
      });
      return await res.json();
    },
    onSuccess: (data: any) => {
      const applied = applyMaintenanceAiNote(data.suggestedFixes || "", {
        preferExistingDescription: description,
      });
      setAiSuggestions(applied.aiSuggestedFixes);
      if (applied.description) setDescription(applied.description);
      toast({
        title: "AI Analysis Complete",
        description: "Review the suggested fixes below",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Analysis Failed",
        description: error.message || "Failed to analyze image",
        variant: "destructive",
      });
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/tenant/maintenance-requests", {
        title: title.trim(),
        description: description.trim() || undefined,
        priority,
        category: category || undefined,
        photoUrls: photoUrls.length > 0 ? photoUrls : undefined,
        aiSuggestedFixes: aiSuggestions || undefined,
      });
      return await res.json();
    },
    onSuccess: () => {
      toast({
        title: "Request submitted",
        description: property?.name
          ? `Logged against ${property.name}. Your property manager has been notified.`
          : "Your maintenance request has been sent to the property manager.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/tenant/maintenance-requests"] });
      queryClient.invalidateQueries({ queryKey: ["/api/communications/tenant/cases"] });
      onOpenChange(false);
      onSuccessNavigate?.();
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to submit maintenance request",
        variant: "destructive",
      });
    },
  });

  const handleGetAiSuggestions = async () => {
    if (photoUrls.length === 0) return;
    setIsAnalyzing(true);
    try {
      // Send title/description as optional notes only — photo is the primary input on the server.
      const notes = [
        title.trim() ? `Title: ${title.trim()}` : "",
        description.trim() ? `Description: ${description.trim()}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      await analyzeMutation.mutateAsync({
        imageUrl: photoUrls[0],
        issueDescription: notes,
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasTenancy) {
      toast({
        title: "No property linked",
        description: "Your account isn't linked to a property yet. Contact your property manager.",
        variant: "destructive",
      });
      return;
    }
    if (!title.trim()) {
      toast({
        title: "Title required",
        description: "Please enter a short title for the issue.",
        variant: "destructive",
      });
      return;
    }
    createMutation.mutate();
  };

  const removePhoto = (index: number) => {
    setPhotoUrls((prev) => {
      const next = prev.filter((_, i) => i !== index);
      if (next.length === 0) setAiSuggestions("");
      return next;
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn(dialogContentBase, "sm:max-w-2xl rounded-2xl")} data-testid="dialog-log-request">
        <DialogHeader>
          <DialogTitle className="text-[color:var(--brand-navy)]">New Request</DialogTitle>
          <DialogDescription>
            Tell us what you need help with. This goes straight to your property manager.
          </DialogDescription>
        </DialogHeader>

        <div className="tp-warn" role="note">
          <div className="tp-warn-icon">
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold" style={{ color: "#5C3600" }}>In an emergency, don't wait for a reply</p>
            <p className="mt-1 text-sm">
              If there is an immediate danger (gas leak, fire, flood), leave the property if needed and
              contact emergency services before waiting for a reply.
            </p>
          </div>
        </div>

        {hasTenancy && property && (
          <div className="tp-card">
            <div className="flex items-start gap-3 min-w-0">
            <div className="tp-row-icon h-9 w-9 rounded-lg bg-muted shrink-0">
              <Home className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-xs text-muted-foreground">Filing against</p>
              <p className="font-medium break-words" data-testid="text-property-name">
                {property.name}
              </p>
              {property.address && (
                <p className="text-sm text-muted-foreground flex items-start gap-1.5 min-w-0">
                  <MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span className="break-words min-w-0">{property.address}</span>
                </p>
              )}
            </div>
            </div>
          </div>
        )}

        {!hasTenancy && tenancyData !== undefined && (
          <p className="text-sm text-destructive break-words">
            No active property is linked to your account. Please contact your property manager.
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 min-w-0">
          <div className="space-y-2 min-w-0">
            <Label htmlFor="log-request-title">Title</Label>
            <Input
              id="log-request-title"
              className="w-full min-w-0"
              placeholder="e.g. Kitchen tap leaking"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              data-testid="input-request-title"
            />
          </div>

          {categories.length > 0 && (
            <div className="space-y-2 min-w-0">
              <Label>What is this about?</Label>
              <div className="tp-tiles">
                {categories.map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    className={`tp-tile ${category === item.name ? "is-on" : ""}`}
                    onClick={() => setCategory(item.name)}
                  >
                    <span className="tp-tile-icon">
                      <ClipboardList className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block tp-tile-label">{item.name}</span>
                    </span>
                  </button>
                ))}
              </div>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger id="log-request-category" className="sr-only">
                  <SelectValue placeholder="Select category" />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((item) => (
                    <SelectItem key={item.name} value={item.name}>
                      {item.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-2 min-w-0">
            <Label htmlFor="log-request-priority">Priority</Label>
            <Select value={priority} onValueChange={setPriority}>
              <SelectTrigger id="log-request-priority" className="w-full min-w-0" data-testid="select-request-priority">
                <SelectValue placeholder="Select priority" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="high">High</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="log-request-description">Description</Label>
            <Textarea
              id="log-request-description"
              placeholder="Describe the issue, where it is, and anything else that helps..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              data-testid="input-request-description"
            />
          </div>

          <div className="space-y-2">
            <Label>Photos (optional)</Label>
            <ObjectUploader
              buttonVariant="default"
              buttonClassName="w-full h-10"
              onGetUploadParameters={async () => {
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
                return { method: "PUT", url: data.uploadURL };
              }}
              onComplete={(result) => {
                try {
                  if (result.successful && result.successful.length > 0) {
                    let uploadURL = result.successful[0].uploadURL || result.successful[0].source;
                    if (!uploadURL) {
                      toast({
                        title: "Upload Error",
                        description: "Upload succeeded but could not get image URL.",
                        variant: "destructive",
                      });
                      return;
                    }
                    if (uploadURL.startsWith("http://") || uploadURL.startsWith("https://")) {
                      try {
                        uploadURL = new URL(uploadURL).pathname;
                      } catch {
                        toast({
                          title: "Upload Error",
                          description: "Invalid file URL format.",
                          variant: "destructive",
                        });
                        return;
                      }
                    }
                    if (!uploadURL.startsWith("/objects/")) {
                      toast({
                        title: "Upload Error",
                        description: "Invalid file URL format.",
                        variant: "destructive",
                      });
                      return;
                    }
                    setAiSuggestions("");
                    setPhotoUrls((prev) => [...prev, `${window.location.origin}${uploadURL}`]);
                    toast({
                      title: "Image uploaded",
                      description: "Photo added to your request.",
                    });
                  } else if (result.failed?.length) {
                    toast({
                      title: "Upload Failed",
                      description: result.failed[0].error?.message || "Failed to upload image.",
                      variant: "destructive",
                    });
                  }
                } catch (error: any) {
                  toast({
                    title: "Upload Error",
                    description: error.message || "An error occurred while processing the upload.",
                    variant: "destructive",
                  });
                }
              }}
              data-testid="button-upload-photo"
            >
              <ImagePlus className="h-4 w-4 mr-2" />
              Upload Photos
            </ObjectUploader>
            {photoUrls.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {photoUrls.map((url, index) => (
                  <div key={`${url}-${index}`} className="relative inline-block">
                    <PreviewableImage
                      src={url}
                      alt={`Upload ${index + 1}`}
                      title="Maintenance photo"
                      showHint={false}
                      gallery={photoUrls.map((src, photoIndex) => ({
                        src,
                        alt: `Upload ${photoIndex + 1}`,
                        title: "Maintenance photo",
                      }))}
                      index={index}
                      className="h-20 w-20 object-cover rounded-lg"
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="destructive"
                      className="absolute -top-2 -right-2 h-6 w-6"
                      onClick={() => removePhoto(index)}
                      data-testid={`button-remove-photo-${index}`}
                    >
                      <X className="h-3 w-3" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {photoUrls.length > 0 && !aiSuggestions && !entitlement?.locked && (
            <Button
              type="button"
              variant="outline"
              onClick={handleGetAiSuggestions}
              disabled={isAnalyzing}
              className="w-full"
              data-testid="button-analyze-images"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Analyzing...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 mr-2" /> Get AI Suggestions
                </>
              )}
            </Button>
          )}

          {aiSuggestions && (
            <MaintenanceAiAnalysisView
              note={aiSuggestions}
              description={description}
              onDescriptionChange={(value) => {
                setDescription(value);
                const sections = parseInspectionNote(aiSuggestions);
                setAiSuggestions(
                  formatInspectionNote({
                    ...sections,
                    description: value,
                  }),
                );
              }}
            />
          )}

          <Button
            type="submit"
            className="w-full"
            disabled={createMutation.isPending || !title.trim() || !hasTenancy}
            data-testid="button-submit-request"
          >
            {createMutation.isPending ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <ClipboardList className="h-4 w-4 mr-2" />
            )}
            Create Request
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
