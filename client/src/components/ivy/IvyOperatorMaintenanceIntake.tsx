import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ImagePlus, SkipForward } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ObjectUploader } from "@/components/ObjectUploader";
import { SearchableSelect } from "@/components/SearchableSelect";
import { apiRequest } from "@/lib/queryClient";
import { objectPathFromUploaderResult } from "@/lib/chatUploadUrl";
import type { OperatorMaintenanceIntakeUi } from "@/lib/operatorIvyMaintenance";

type PropertyOption = {
  id: string;
  name: string;
  address?: string | null;
  blockName?: string | null;
};

type Props = {
  intake: OperatorMaintenanceIntakeUi | null;
  disabled?: boolean;
  uploadedImage?: string | null;
  onUploadedImage: (url: string | null) => void;
  onSend: (message: string, imageUrl?: string | null) => void;
};

export function IvyOperatorMaintenanceIntake({
  intake,
  disabled,
  uploadedImage,
  onUploadedImage,
  onSend,
}: Props) {
  const active = intake?.status === "intake" || intake?.status === "awaiting_confirm";
  const { data: properties = [] } = useQuery<PropertyOption[]>({
    queryKey: ["/api/ivy/maintenance-properties"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/maintenance-properties")).json(),
    enabled: Boolean(active && intake?.needsProperty),
  });

  if (!active || !intake) return null;

  return (
    <div className="space-y-2" data-testid="ivy-operator-maintenance-intake">
      {intake.needsProperty ? (
        <SearchableSelect
          options={properties.map((property) => ({
            value: property.id,
            label: property.name,
            description: [property.blockName, property.address].filter(Boolean).join(" · "),
            keywords: [property.name, property.address, property.blockName].filter(Boolean).join(" "),
          }))}
          placeholder="Search and select a property"
          searchPlaceholder="Search properties…"
          emptyText="No matching property."
          disabled={disabled}
          onValueChange={(propertyId) => onSend(`property:${propertyId}`)}
          data-testid="select-ivy-maintenance-property"
        />
      ) : null}

      {intake.canConfirm ? (
        <Button
          type="button"
          className="w-full"
          disabled={disabled}
          onClick={() => onSend("confirm", uploadedImage)}
          data-testid="button-ivy-operator-confirm-maintenance"
        >
          <CheckCircle2 className="h-4 w-4" />
          Confirm and submit request
        </Button>
      ) : null}

      {intake.status === "intake" && intake.propertyId ? (
        <div className={intake.canSkip ? "grid grid-cols-2 gap-2" : "grid grid-cols-1"}>
          <ObjectUploader
            buttonVariant="outline"
            buttonClassName="w-full"
            onGetUploadParameters={async () => {
              const response = await fetch("/api/objects/upload", {
                method: "POST",
                credentials: "include",
              });
              if (!response.ok) throw new Error(`Failed to get upload URL: ${response.statusText}`);
              const data = await response.json();
              if (!data.uploadURL) throw new Error("Invalid upload URL response");
              return { method: "PUT", url: data.uploadURL };
            }}
            onComplete={(result) => {
              const fileUrl = objectPathFromUploaderResult(result);
              if (fileUrl) onUploadedImage(fileUrl);
            }}
          >
            <ImagePlus className="h-4 w-4" />
            {uploadedImage ? "Photo attached" : "Attach a photo"}
          </ObjectUploader>
          {intake.canSkip ? (
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              onClick={() => onSend("skip", uploadedImage)}
              data-testid="button-ivy-operator-skip-maintenance"
            >
              <SkipForward className="h-4 w-4" />
              Skip
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
