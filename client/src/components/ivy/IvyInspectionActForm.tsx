import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { SearchableSelect } from "@/components/SearchableSelect";
import { LocaleDateInput } from "@/components/LocaleDateInput";
import { apiRequest } from "@/lib/queryClient";
import { formatInspectionType } from "@shared/inspectionLabels";

type CreateOptions = {
  properties: Array<{ id: string; name: string; address?: string | null }>;
  blocks: Array<{ id: string; name: string; address?: string | null }>;
  templates: Array<{
    id: string;
    name: string;
    scope: string;
    version?: number;
    isHmoTemplate?: boolean;
  }>;
  types: string[];
  inspections: Array<{
    id: string;
    type: string;
    status: string;
    scheduledDate?: string | null;
    propertyName?: string | null;
    blockName?: string | null;
  }>;
};

type CreateValues = {
  propertyId: string;
  blockId: string;
  type: string;
  templateId: string;
  scheduledDate: string;
};

type Props = {
  actionType: string;
  draftParams: Record<string, unknown>;
  disabled?: boolean;
  onCancel: () => void;
  onContinue: (hintParams: Record<string, unknown>, userVisibleText: string) => void;
};

function requiredCreateComplete(values: CreateValues): boolean {
  const hasTarget = Boolean(values.propertyId || values.blockId);
  return Boolean(hasTarget && values.type && values.templateId && values.scheduledDate);
}

export function IvyInspectionActForm({
  actionType,
  draftParams,
  disabled,
  onCancel,
  onContinue,
}: Props) {
  const isCreate = actionType === "create_inspection";
  const isAssign = actionType === "assign_inspection";
  const isSchedule = actionType === "schedule_inspection";
  const { data, isLoading } = useQuery<CreateOptions>({
    queryKey: ["/api/ivy/inspection-create-options"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/inspection-create-options")).json(),
    enabled: isCreate || isAssign || isSchedule,
  });

  const [values, setValues] = useState<CreateValues>({
    propertyId: String(draftParams.propertyId || ""),
    blockId: String(draftParams.blockId || ""),
    type: String(draftParams.type || ""),
    templateId: String(draftParams.templateId || ""),
    scheduledDate: String(draftParams.scheduledDate || ""),
  });
  const [inspectionId, setInspectionId] = useState(String(draftParams.inspectionId || ""));

  const targetScope = values.blockId ? "block" : values.propertyId ? "property" : "";
  const locationOptions = useMemo(() => {
    const properties = (data?.properties || []).map((property) => ({
      value: `property:${property.id}`,
      label: property.name,
      description: property.address || undefined,
      keywords: [property.name, property.address].filter(Boolean).join(" "),
    }));
    const blocks = (data?.blocks || []).map((block) => ({
      value: `block:${block.id}`,
      label: `${block.name} (block)`,
      description: block.address || undefined,
      keywords: [block.name, block.address].filter(Boolean).join(" "),
    }));
    return [...properties, ...blocks];
  }, [data]);

  const templateOptions = useMemo(() => {
    return (data?.templates || [])
      .filter((template) => {
        if (!targetScope) return true;
        return template.scope === "both" || template.scope === targetScope;
      })
      .map((template) => ({
        value: template.id,
        label: template.version && template.version > 1 ? `${template.name} (v${template.version})` : template.name,
        keywords: template.name,
      }));
  }, [data, targetScope]);

  const typeOptions = useMemo(
    () =>
      (data?.types || []).map((type) => ({
        value: type,
        label: formatInspectionType(type),
        keywords: type,
      })),
    [data],
  );

  const inspectionOptions = useMemo(
    () =>
      (data?.inspections || []).map((inspection) => ({
        value: inspection.id,
        label: `${formatInspectionType(inspection.type)} · ${inspection.propertyName || inspection.blockName || "Inspection"}`,
        description: [inspection.scheduledDate, inspection.status].filter(Boolean).join(" · "),
        keywords: [inspection.type, inspection.propertyName, inspection.blockName, inspection.id]
          .filter(Boolean)
          .join(" "),
      })),
    [data],
  );

  if (!isCreate && !isAssign && !isSchedule) return null;

  const locationValue = values.propertyId
    ? `property:${values.propertyId}`
    : values.blockId
      ? `block:${values.blockId}`
      : "";
  const createReady = requiredCreateComplete(values);
  const assignReady = Boolean(inspectionId);
  const scheduleReady = Boolean(inspectionId && values.scheduledDate);

  return (
    <div
      className="space-y-2 rounded-2xl border border-border/70 bg-background p-3 shadow-sm"
      data-testid="ivy-inspection-act-form"
    >
      <p className="text-xs font-medium text-foreground">
        {isCreate
          ? "Select the inspection details"
          : isSchedule
            ? "Select the inspection and new date"
            : "Select the inspection to assign"}
      </p>

      {isCreate ? (
        <>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-muted-foreground">Property</span>
            <SearchableSelect
              options={locationOptions}
              value={locationValue}
              onValueChange={(value) => {
                const [kind, id] = value.split(":");
                setValues((prev) => ({
                  ...prev,
                  propertyId: kind === "property" ? id : "",
                  blockId: kind === "block" ? id : "",
                  templateId: "",
                }));
              }}
              placeholder={isLoading ? "Loading properties…" : "Search and select a property"}
              searchPlaceholder="Search properties…"
              emptyText="No matching property."
              disabled={disabled || isLoading}
              data-testid="select-ivy-inspection-property"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-muted-foreground">Inspection type</span>
            <SearchableSelect
              options={typeOptions}
              value={values.type}
              onValueChange={(type) => setValues((prev) => ({ ...prev, type }))}
              placeholder="Select inspection type"
              searchPlaceholder="Search types…"
              emptyText="No matching type."
              disabled={disabled || isLoading}
              data-testid="select-ivy-inspection-type"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-muted-foreground">Inspection template</span>
            <SearchableSelect
              options={templateOptions}
              value={values.templateId}
              onValueChange={(templateId) => setValues((prev) => ({ ...prev, templateId }))}
              placeholder="Select inspection template"
              searchPlaceholder="Search templates…"
              emptyText="No matching template."
              disabled={disabled || isLoading}
              data-testid="select-ivy-inspection-template"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-muted-foreground">Scheduled date</span>
            <LocaleDateInput
              value={values.scheduledDate}
              onChange={(ymd) => setValues((prev) => ({ ...prev, scheduledDate: ymd || "" }))}
              disabled={disabled}
              data-testid="input-ivy-inspection-date"
            />
          </label>
        </>
      ) : (
        <>
          <SearchableSelect
            options={inspectionOptions}
            value={inspectionId}
            onValueChange={setInspectionId}
            placeholder={isLoading ? "Loading inspections…" : "Search and select an inspection"}
            searchPlaceholder="Search inspections…"
            emptyText="No matching inspection."
            disabled={disabled || isLoading}
            data-testid="select-ivy-assign-inspection"
          />
          {isSchedule ? (
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-muted-foreground">Scheduled date</span>
              <LocaleDateInput
                value={values.scheduledDate}
                onChange={(ymd) => setValues((prev) => ({ ...prev, scheduledDate: ymd || "" }))}
                disabled={disabled}
                data-testid="input-ivy-inspection-reschedule-date"
              />
            </label>
          ) : null}
        </>
      )}

      <div className="flex gap-2 pt-1">
        <Button
          type="button"
          size="sm"
          className="rounded-lg"
          disabled={disabled || (isCreate ? !createReady : isSchedule ? !scheduleReady : !assignReady)}
          onClick={() => {
            if (isCreate) {
              onContinue(
                {
                  propertyId: values.propertyId || undefined,
                  blockId: values.blockId || undefined,
                  type: values.type,
                  templateId: values.templateId,
                  scheduledDate: values.scheduledDate,
                },
                "Selected inspection details",
              );
              return;
            }
            if (isSchedule) {
              onContinue(
                { inspectionId, scheduledDate: values.scheduledDate },
                "Selected inspection and new date",
              );
              return;
            }
            onContinue({ inspectionId }, "Selected inspection to assign");
          }}
          data-testid="button-ivy-inspection-continue"
        >
          Continue
        </Button>
        <Button type="button" size="sm" variant="outline" className="rounded-lg" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
