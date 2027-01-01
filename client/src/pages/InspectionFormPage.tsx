import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation, useRoute, useSearch } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ClipboardList, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
import { LocaleDateInput } from "@/components/LocaleDateInput";
import { useToast } from "@/hooks/use-toast";
import { useLocale } from "@/contexts/LocaleContext";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useBackHref } from "@/navigation/useBackHref";
import { COMPLETION_CHECKLIST_INSPECTION_UI_VISIBLE } from "@shared/completionChecklist";
import { formatInspectionType } from "@shared/inspectionLabels";

const inspectionTypeValues = [
  "check_in",
  "check_out",
  "hmo",
  "routine",
  "maintenance",
  "esg_sustainability_inspection",
  "fire_hazard_assessment",
  "maintenance_inspection",
  "damage",
  "emergency",
  "safety_compliance",
  "compliance_regulatory",
  "pre_purchase",
  "specialized",
] as const;

const inspectionTypeSchema = z.enum(inspectionTypeValues);

const INSPECTION_TYPE_OPTIONS: Array<{ value: (typeof inspectionTypeValues)[number]; label: string }> = [
  { value: "check_in", label: "Check In" },
  { value: "check_out", label: "Check Out" },
  { value: "hmo", label: "HMO" },
  { value: "routine", label: "Routine" },
  { value: "maintenance", label: "Maintenance" },
  { value: "esg_sustainability_inspection", label: "ESG Sustainability Inspection" },
  { value: "fire_hazard_assessment", label: "Fire Hazard Assessment" },
  { value: "maintenance_inspection", label: "Maintenance Inspection" },
  { value: "damage", label: "Damage" },
  { value: "emergency", label: "Emergency" },
  { value: "safety_compliance", label: "Safety & Compliance" },
  { value: "compliance_regulatory", label: "Compliance / Regulatory" },
  { value: "pre_purchase", label: "Pre-Purchase" },
  { value: "specialized", label: "Specialized" },
];

const createInspectionSchema = z.object({
  targetType: z.enum(["property", "block"]),
  propertyId: z.string().optional(),
  blockId: z.string().optional(),
  tenantId: z.string().optional(),
  type: inspectionTypeSchema,
  scheduledDate: z.string().min(1, "Scheduled date is required"),
  templateId: z.string().optional(),
  completionChecklistId: z.string().optional(),
  clerkId: z.string().optional(),
  notes: z.string().optional(),
}).superRefine((data, ctx) => {
  if (data.targetType === "property" && !data.propertyId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Please select a property",
      path: ["propertyId"],
    });
  }
  if (data.targetType === "block" && !data.blockId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Please select a block",
      path: ["blockId"],
    });
  }
});

const editInspectionSchema = z.object({
  type: inspectionTypeSchema,
  scheduledDate: z.string().min(1, "Scheduled date is required"),
  inspectorId: z.string().optional(),
  notes: z.string().optional(),
});

type CreateInspectionData = z.infer<typeof createInspectionSchema>;
type EditInspectionData = z.infer<typeof editInspectionSchema>;

function InspectionTypeSelectField({
  value,
  onChange,
  testId = "select-type",
}: {
  value: string;
  onChange: (value: string) => void;
  testId?: string;
}) {
  return (
    <Select onValueChange={onChange} value={value}>
      <FormControl>
        <SelectTrigger data-testid={testId}>
          <SelectValue placeholder="Select type" />
        </SelectTrigger>
      </FormControl>
      <SelectContent>
        {INSPECTION_TYPE_OPTIONS.map((opt) => (
          <SelectItem key={opt.value} value={opt.value}>
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function EditInspectionForm({ inspectionId }: { inspectionId: string }) {
  const { toast } = useToast();
  const locale = useLocale();
  const { tenanciesEnabled } = useCompanyModules();
  const [, navigate] = useLocation();
  const backHref = useBackHref(`/inspections/${inspectionId}/capture`);
  const [assigneeKind, setAssigneeKind] = useState<"" | "team" | "tenant">("");

  const { data: inspection, isLoading } = useQuery<any>({
    queryKey: ["/api/inspections", inspectionId],
    enabled: !!inspectionId,
  });

  const { data: teamMembers = [] } = useQuery<any[]>({ queryKey: ["/api/team"] });
  const { data: clerks = [] } = useQuery<any[]>({ queryKey: ["/api/users/clerks"] });
  const { data: tenants = [] } = useQuery<any[]>({
    queryKey: ["/api/properties", inspection?.propertyId, "tenants"],
    enabled: !!inspection?.propertyId && tenanciesEnabled,
  });

  const teamAssignees = useMemo(() => {
    const fromTeam = teamMembers.filter((member: any) =>
      ["clerk", "contractor"].includes(member.role),
    );
    if (fromTeam.length > 0) return fromTeam;
    return clerks.map((c: any) => ({
      ...c,
      role: c.role === "contractor" ? "contractor" : "clerk",
    }));
  }, [teamMembers, clerks]);

  const propertyTenantAssignees = useMemo(
    () => (tenants || []).filter((t: any) => t.assignment?.isActive !== false && t.id),
    [tenants],
  );

  const form = useForm<EditInspectionData>({
    resolver: zodResolver(editInspectionSchema),
    defaultValues: {
      type: "routine",
      scheduledDate: "",
      inspectorId: "",
      notes: "",
    },
  });

  useEffect(() => {
    if (!inspection) return;
    const currentId = inspection.inspectorId || "";
    const isTenantAssignee =
      !!currentId && propertyTenantAssignees.some((t: any) => t.id === currentId);
    const isTeamAssignee = !!currentId && teamAssignees.some((c: any) => c.id === currentId);
    form.reset({
      type: inspection.type || "routine",
      scheduledDate: inspection.scheduledDate
        ? new Date(inspection.scheduledDate).toISOString().split("T")[0]
        : "",
      inspectorId: currentId,
      notes: inspection.notes || "",
    });
    setAssigneeKind(
      isTenantAssignee ? "tenant" : isTeamAssignee || !inspection.propertyId ? "team" : "",
    );
  }, [inspection, form, propertyTenantAssignees, teamAssignees]);

  const updateInspection = useMutation({
    mutationFn: async (data: EditInspectionData) => {
      return await apiRequest("PATCH", `/api/inspections/${inspectionId}`, {
        type: data.type,
        scheduledDate: data.scheduledDate ? new Date(data.scheduledDate).toISOString() : undefined,
        inspectorId: data.inspectorId || undefined,
        notes: data.notes,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/inspections", inspectionId] });
      queryClient.invalidateQueries({ queryKey: ["/api/inspections/my"] });
      queryClient.invalidateQueries({ queryKey: ["/api/inspections"] });
      toast({ title: "Success", description: "Inspection updated successfully" });
      navigate(`/inspections/${inspectionId}/capture`);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to update inspection",
        variant: "destructive",
      });
    },
  });

  if (isLoading) {
    return (
      <FormPageLayout
        icon={ClipboardList}
        title="Edit Inspection"
        description="Loading inspection…"
        backHref={backHref}
      >
        <p className="text-sm text-muted-foreground">Loading…</p>
      </FormPageLayout>
    );
  }

  if (!inspection) {
    return (
      <FormPageLayout
        icon={ClipboardList}
        title="Edit Inspection"
        description="Inspection not found"
        backHref="/inspections"
      >
        <p className="text-sm text-muted-foreground">This inspection could not be found.</p>
      </FormPageLayout>
    );
  }

  const targetLabel = inspection.property?.name || inspection.block?.name || "Inspection";

  return (
    <FormPageLayout
      icon={ClipboardList}
      title="Edit Inspection"
      description={`Update details for ${targetLabel}`}
      backHref={backHref}
      actions={
        <>
          <Button type="button" variant="outline" onClick={() => navigate(backHref)}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="inspection-edit-form"
            disabled={updateInspection.isPending}
            data-testid="button-save-edit"
          >
            {updateInspection.isPending ? "Saving..." : "Save Changes"}
          </Button>
        </>
      }
    >
      <Form {...form}>
        <form
          id="inspection-edit-form"
          onSubmit={form.handleSubmit((data) => updateInspection.mutate(data))}
          className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2"
        >
          <div className="rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-sm md:col-span-2">
            <span className="text-muted-foreground">Property / block: </span>
            <span className="font-medium">{targetLabel}</span>
            {inspection.type ? (
              <span className="text-muted-foreground">
                {" "}
                · Current type: {formatInspectionType(inspection.type)}
              </span>
            ) : null}
          </div>

          <FormField
            control={form.control}
            name="type"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Inspection Type</FormLabel>
                <InspectionTypeSelectField
                  value={field.value}
                  onChange={field.onChange}
                  testId="select-edit-type"
                />
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="scheduledDate"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Scheduled Date ({locale.dateFormat.toUpperCase()})</FormLabel>
                <FormControl>
                  <LocaleDateInput
                    value={field.value}
                    onChange={(ymd) => field.onChange(ymd ?? "")}
                    onBlur={field.onBlur}
                    name={field.name}
                    ref={field.ref}
                    data-testid="input-edit-date"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="space-y-3 rounded-lg border border-border/70 p-3 md:col-span-2">
            <div className="space-y-1.5">
              <FormLabel>Assign to</FormLabel>
              <Select
                value={assigneeKind || undefined}
                onValueChange={(value: "team" | "tenant") => {
                  setAssigneeKind(value);
                  form.setValue("inspectorId", "");
                }}
              >
                <SelectTrigger data-testid="select-edit-assignee-kind">
                  <SelectValue placeholder="Choose role" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="team">Inspector / maintenance</SelectItem>
                  {inspection.propertyId && (
                    <SelectItem
                      value="tenant"
                      disabled={propertyTenantAssignees.length === 0}
                    >
                      Tenant
                      {propertyTenantAssignees.length === 0
                        ? " (none on this property)"
                        : ""}
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>

            {assigneeKind ? (
              <FormField
                control={form.control}
                name="inspectorId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {assigneeKind === "tenant"
                        ? "Select tenant"
                        : "Select inspector / maintenance"}
                    </FormLabel>
                    <Select onValueChange={field.onChange} value={field.value || ""}>
                      <FormControl>
                        <SelectTrigger data-testid="select-edit-clerk">
                          <SelectValue
                            placeholder={
                              assigneeKind === "tenant"
                                ? "Select tenant"
                                : "Select team member"
                            }
                          />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {(assigneeKind === "tenant"
                          ? propertyTenantAssignees
                          : teamAssignees
                        ).map((assignee: any) => (
                          <SelectItem key={assignee.id} value={assignee.id}>
                            {assignee.firstName && assignee.lastName
                              ? `${assignee.firstName} ${assignee.lastName}`
                              : assignee.email || assignee.username}
                            {assigneeKind === "team" && assignee.role
                              ? ` (${assignee.role === "contractor" ? "contractor" : "inspector"})`
                              : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : null}
          </div>

          <FormField
            control={form.control}
            name="notes"
            render={({ field }) => (
              <FormItem className="md:col-span-2">
                <FormLabel>Notes</FormLabel>
                <FormControl>
                  <Textarea
                    {...field}
                    placeholder="Add any notes about this inspection..."
                    className="resize-none"
                    rows={3}
                    data-testid="input-edit-notes"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </form>
      </Form>
    </FormPageLayout>
  );
}

export default function InspectionFormPage() {
  const [isEdit, editParams] = useRoute("/inspections/:id/edit");
  const inspectionId = isEdit ? editParams?.id : undefined;

  if (isEdit && inspectionId) {
    return <EditInspectionForm inspectionId={inspectionId} />;
  }

  return <CreateInspectionForm />;
}

function CreateInspectionForm() {
  const { toast } = useToast();
  const { user } = useAuth();
  const locale = useLocale();
  const { tenanciesEnabled } = useCompanyModules();
  const [, navigate] = useLocation();
  const search = useSearch();
  const urlParams = new URLSearchParams(search);
  const urlPropertyId = urlParams.get("propertyId");
  const urlBlockId = urlParams.get("blockId");
  const urlTemplateId = urlParams.get("templateId");
  const urlTypeRaw = urlParams.get("type");
  const urlType = inspectionTypeValues.includes(urlTypeRaw as (typeof inspectionTypeValues)[number])
    ? (urlTypeRaw as (typeof inspectionTypeValues)[number])
    : "routine";
  const backHref = useBackHref("/inspections");
  const [selectedPropertyId, setSelectedPropertyId] = useState(urlPropertyId || "");
  const [assigneeKind, setAssigneeKind] = useState<"" | "team" | "tenant">(urlBlockId ? "team" : "");

  const { data: creditBalance } = useQuery<{ totalAvailable: number }>({
    queryKey: ["/api/billing/inspection-balance"],
  });
  const hasCredits = (creditBalance?.totalAvailable ?? 0) >= 1;

  const getInspectionAssigneeRoleLabel = (role?: string) => {
    if (role === "contractor") return "contractor";
    if (role === "tenant") return "tenant";
    return "inspector";
  };

  const form = useForm<CreateInspectionData>({
    resolver: zodResolver(createInspectionSchema),
    defaultValues: {
      targetType: urlBlockId ? "block" : "property",
      propertyId: urlPropertyId || "",
      blockId: urlBlockId || "",
      tenantId: "",
      type: urlType,
      scheduledDate: new Date().toISOString().split("T")[0],
      templateId: urlTemplateId || "__none__",
      completionChecklistId: "__none__",
      clerkId: "",
      notes: "",
    },
  });

  const targetType = form.watch("targetType");

  const { data: properties = [] } = useQuery<any[]>({ queryKey: ["/api/properties"] });
  const { data: blocks = [] } = useQuery<any[]>({
    queryKey: ["/api/blocks", "summary"],
    queryFn: async () => {
      const res = await fetch("/api/blocks?summary=1", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load blocks");
      return res.json();
    },
  });
  const { data: teamMembers = [] } = useQuery<any[]>({ queryKey: ["/api/team"] });
  const { data: templates = [] } = useQuery<any[]>({
    queryKey: ["/api/inspection-templates", { scope: targetType, active: true }],
    queryFn: async () => {
      const scope = targetType === "block" ? "block" : "property";
      const response = await fetch(`/api/inspection-templates?scope=${scope}&active=true`, {
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to fetch templates");
      return response.json();
    },
    enabled: !!targetType,
  });
  const { data: completionChecklists = [] } = useQuery<any[]>({
    queryKey: ["/api/completion-checklists"],
  });
  const activeCompletionChecklists = useMemo(
    () => completionChecklists.filter((c: any) => c.isActive !== false),
    [completionChecklists],
  );
  const { data: tenants = [] } = useQuery<any[]>({
    queryKey: ["/api/properties", selectedPropertyId, "tenants"],
    enabled: !!selectedPropertyId && tenanciesEnabled,
  });
  const teamAssignees = useMemo(
    () => teamMembers.filter((member: any) => ["clerk", "contractor"].includes(member.role)),
    [teamMembers],
  );
  const propertyTenantAssignees = useMemo(
    () => (tenants || []).filter((t: any) => t.assignment?.isActive !== false && t.id),
    [tenants],
  );

  useEffect(() => {
    if (!hasCredits) {
      toast({
        title: "No credits available",
        description: "No credits available. Top up or subscribe from Pricing to continue.",
        variant: "destructive",
      });
    }
  }, [hasCredits, toast]);

  const watchedTemplateId = form.watch("templateId");
  useEffect(() => {
    if (!watchedTemplateId || watchedTemplateId === "__none__") {
      form.setValue("completionChecklistId", "__none__");
      return;
    }
    const selectedTemplate = templates.find((t: any) => t.id === watchedTemplateId);
    form.setValue(
      "completionChecklistId",
      selectedTemplate?.completionChecklistId || "__none__",
    );
    if (selectedTemplate?.isHmoTemplate) {
      form.setValue("type", "hmo");
    }
  }, [watchedTemplateId, templates, form]);

  const createInspection = useMutation({
    mutationFn: async (data: CreateInspectionData) => {
      return await apiRequest("POST", "/api/inspections", data);
    },
    onSuccess: async (res) => {
      queryClient.invalidateQueries({ queryKey: ["/api/inspections/my"] });
      if (user?.organizationId) {
        queryClient.invalidateQueries({ queryKey: [`/api/organizations/${user.organizationId}`] });
      }
      toast({ title: "Success", description: "Inspection created successfully" });
      try {
        const created = await res.json();
        navigate(created?.id ? `/inspections/${created.id}/capture` : backHref);
      } catch {
        navigate(backHref);
      }
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message || "Failed to create inspection", variant: "destructive" });
    },
  });

  const onSubmit = (data: CreateInspectionData) => {
    if (!hasCredits) {
      toast({
        title: "No credits available",
        description: "No credits available. Top up or subscribe from Pricing to continue.",
        variant: "destructive",
      });
      return;
    }
    const payload: any = { ...data };
    delete payload.targetType;
    if (data.targetType === "property") {
      delete payload.blockId;
    } else {
      delete payload.propertyId;
      delete payload.tenantId;
    }
    if (payload.templateId === "__none__" || !payload.templateId) {
      delete payload.templateId;
    }
    if (
      !COMPLETION_CHECKLIST_INSPECTION_UI_VISIBLE ||
      payload.completionChecklistId === "__none__" ||
      payload.completionChecklistId === "none" ||
      !payload.completionChecklistId
    ) {
      payload.completionChecklistId = null;
    }
    if (payload.clerkId === "__none__" || !payload.clerkId) {
      delete payload.clerkId;
    }
    if (!tenanciesEnabled || payload.tenantId === "__none__" || !payload.tenantId) {
      delete payload.tenantId;
    }
    createInspection.mutate(payload);
  };

  return (
    <FormPageLayout
      icon={ClipboardList}
      title="Create New Inspection"
      description="Schedule a new inspection for a block or property unit"
      backHref={backHref}
      actions={
        <>
          <Button type="button" variant="outline" onClick={() => navigate(backHref)}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="inspection-create-form"
            disabled={createInspection.isPending || !hasCredits}
            data-testid="button-submit"
          >
            {createInspection.isPending ? "Creating..." : "Create Inspection"}
          </Button>
        </>
      }
    >
      <Form {...form}>
        <form id="inspection-create-form" onSubmit={form.handleSubmit(onSubmit)} className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2">
          <FormField
            control={form.control}
            name="targetType"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Inspection Target</FormLabel>
                <Select
                  onValueChange={(value) => {
                    field.onChange(value);
                    form.setValue("propertyId", "");
                    form.setValue("blockId", "");
                    form.setValue("tenantId", "");
                    form.setValue("clerkId", "");
                    setSelectedPropertyId("");
                    setAssigneeKind(value === "block" ? "team" : "");
                  }}
                  value={field.value}
                >
                  <FormControl>
                    <SelectTrigger data-testid="select-target-type">
                      <SelectValue placeholder="Select target type" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="property">Property (Unit)</SelectItem>
                    <SelectItem value="block">Block (Building)</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />

          {form.watch("targetType") === "block" && (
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
                      onValueChange={field.onChange}
                      data-testid="select-block"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}

          {form.watch("targetType") === "property" && (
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
                      onValueChange={(value) => {
                        field.onChange(value);
                        setSelectedPropertyId(value);
                        form.setValue("tenantId", "");
                        form.setValue("clerkId", "");
                        setAssigneeKind("");
                      }}
                      data-testid="select-property"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}

          {tenanciesEnabled && form.watch("targetType") === "property" && selectedPropertyId && (
            <div className="space-y-2 md:col-span-2">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Users className="h-4 w-4 text-muted-foreground" />
                Active Tenants
              </div>
              {tenants.filter((t: any) => t.assignment?.isActive).length === 0 ? (
                <div className="rounded-md border border-dashed p-3 text-center">
                  <p className="text-sm text-muted-foreground">No active tenants at this property</p>
                </div>
              ) : (
                <div className="space-y-2 rounded-md border bg-muted/30 p-3">
                  {tenants
                    .filter((t: any) => t.assignment?.isActive)
                    .map((tenant: any) => {
                      const firstName = tenant.tenant?.firstName || tenant.firstName || "";
                      const lastName = tenant.tenant?.lastName || tenant.lastName || "";
                      const fullName = `${firstName} ${lastName}`.trim() || "Unnamed Tenant";
                      const initials = fullName
                        .split(" ")
                        .map((n: string) => n[0])
                        .join("")
                        .toUpperCase()
                        .slice(0, 2);
                      const email = tenant.tenant?.email || tenant.email || "";
                      return (
                        <div
                          key={tenant.id}
                          className="flex items-center gap-3 rounded-md bg-background p-2"
                          data-testid={`tenant-item-${tenant.id}`}
                        >
                          <Avatar className="h-8 w-8">
                            <AvatarImage src={tenant.tenant?.profileImageUrl} alt={fullName} />
                            <AvatarFallback className="text-xs">{initials}</AvatarFallback>
                          </Avatar>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">{fullName}</p>
                            {email ? <p className="truncate text-xs text-muted-foreground">{email}</p> : null}
                          </div>
                          <Badge variant="secondary" className="shrink-0 text-xs">
                            Active
                          </Badge>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}

          {tenanciesEnabled && form.watch("targetType") === "property" && selectedPropertyId && tenants.length > 0 && (
            <FormField
              control={form.control}
              name="tenantId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Tenant name on report (Optional)</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value || "__none__"}>
                    <FormControl>
                      <SelectTrigger data-testid="select-tenant">
                        <SelectValue placeholder="Select tenant for report names" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="__none__">No Tenant Selected</SelectItem>
                      {tenants.map((tenant: any) => (
                        <SelectItem key={tenant.id} value={tenant.id}>
                          {tenant.firstName} {tenant.lastName}
                          {tenant.assignment?.isActive && " (Active)"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}

          <FormField
            control={form.control}
            name="type"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Inspection Type</FormLabel>
                <InspectionTypeSelectField value={field.value} onChange={field.onChange} />
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="templateId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Template (Optional)</FormLabel>
                <Select onValueChange={field.onChange} value={field.value || "__none__"}>
                  <FormControl>
                    <SelectTrigger data-testid="select-template">
                      <SelectValue placeholder="No template" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="__none__">No Template</SelectItem>
                    {templates.map((template: any) => (
                      <SelectItem key={template.id} value={template.id}>
                        {template.name}
                        {template.version > 1 && ` (v${template.version})`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />

          <div style={{ display: COMPLETION_CHECKLIST_INSPECTION_UI_VISIBLE ? undefined : "none" }}>
            <FormField
              control={form.control}
              name="completionChecklistId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Completion checklist (Optional)</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value || "__none__"}>
                    <FormControl>
                      <SelectTrigger data-testid="select-completion-checklist">
                        <SelectValue placeholder="No checklist" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="__none__">None</SelectItem>
                      {activeCompletionChecklists.map((checklist: any) => (
                        <SelectItem key={checklist.id} value={checklist.id}>
                          {checklist.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <FormField
            control={form.control}
            name="scheduledDate"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Scheduled Date ({locale.dateFormat.toUpperCase()})</FormLabel>
                <FormControl>
                  <LocaleDateInput
                    value={field.value}
                    onChange={(ymd) => field.onChange(ymd ?? "")}
                    onBlur={field.onBlur}
                    name={field.name}
                    ref={field.ref}
                    data-testid="input-scheduled-date"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="space-y-3 rounded-lg border border-border/70 p-3 md:col-span-2">
            <div className="space-y-1.5">
              <FormLabel htmlFor="assignee-kind">Assign to</FormLabel>
              <Select
                value={assigneeKind || undefined}
                onValueChange={(value: "team" | "tenant") => {
                  setAssigneeKind(value);
                  form.setValue("clerkId", "");
                }}
                disabled={form.watch("targetType") === "property" && !selectedPropertyId}
              >
                <SelectTrigger id="assignee-kind" data-testid="select-assignee-kind">
                  <SelectValue
                    placeholder={
                      form.watch("targetType") === "property" && !selectedPropertyId
                        ? "Select a property first"
                        : "Choose role"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="team">Inspector / maintenance</SelectItem>
                  {form.watch("targetType") === "property" && (
                    <SelectItem value="tenant" disabled={propertyTenantAssignees.length === 0}>
                      Tenant
                      {propertyTenantAssignees.length === 0 ? " (none on this property)" : ""}
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
            {assigneeKind ? (
              <FormField
                control={form.control}
                name="clerkId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {assigneeKind === "tenant" ? "Select tenant" : "Select inspector / maintenance"}
                    </FormLabel>
                    <Select
                      onValueChange={field.onChange}
                      value={field.value}
                      disabled={
                        assigneeKind === "team"
                          ? teamAssignees.length === 0
                          : propertyTenantAssignees.length === 0
                      }
                    >
                      <FormControl>
                        <SelectTrigger data-testid="select-clerk">
                          <SelectValue
                            placeholder={
                              assigneeKind === "tenant" ? "Select tenant" : "Select team member"
                            }
                          />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {assigneeKind === "team"
                          ? teamAssignees.map((assignee: any) => (
                              <SelectItem key={assignee.id} value={assignee.id}>
                                {assignee.firstName} {assignee.lastName} (
                                {getInspectionAssigneeRoleLabel(assignee.role)})
                              </SelectItem>
                            ))
                          : propertyTenantAssignees.map((assignee: any) => (
                              <SelectItem key={assignee.id} value={assignee.id}>
                                {assignee.firstName} {assignee.lastName}
                              </SelectItem>
                            ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : null}
          </div>

          <FormField
            control={form.control}
            name="notes"
            render={({ field }) => (
              <FormItem className="md:col-span-2">
                <FormLabel>Notes (Optional)</FormLabel>
                <FormControl>
                  <Textarea placeholder="Any additional notes..." {...field} data-testid="input-notes" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </form>
      </Form>
    </FormPageLayout>
  );
}
