import { PreviewableImage } from "@/components/ImagePreview";
import { useState, useEffect, useMemo, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link, useSearch, useLocation } from "wouter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { format as formatDate } from "date-fns";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Settings as SettingsIcon, Tags, Users, Plus, Edit2, Trash2, Plug, UsersIcon, Building2, Upload, X, FileText, ClipboardList, ChevronUp, ChevronDown, Award, Image as ImageIcon, ExternalLink, Calendar, Pencil, DoorOpen, Bell, SlidersHorizontal, Loader2, Palette, RotateCcw, BookOpen, UserCog, Handshake, Sparkles } from "lucide-react";
import { insertInspectionCategorySchema, insertComplianceDocumentTypeSchema, insertComplianceDocumentSchema, type InspectionCategory, type ComplianceDocumentType, type ComplianceDocument, type Organization, type User, type OrganizationTrademark } from "@shared/schema";
import InspectionTemplatesContent from "./InspectionTemplates";
import CompletionChecklistsContent from "./CompletionChecklists";
import { z } from "zod";
import Team from "./Team";
import FixfloIntegrationSettings from "@/components/FixfloIntegrationSettings";
import ReapitIntegrationSettings from "@/components/ReapitIntegrationSettings";
import WhatsAppIntegrationSettings from "@/components/WhatsAppIntegrationSettings";
import SettingsTeamsPanel from "@/components/SettingsTeamsPanel";
import SettingsMaintenancePriceBookPanel from "@/components/SettingsMaintenancePriceBookPanel";
import SettingsMaintenanceAdminPanel from "@/components/SettingsMaintenanceAdminPanel";
import { ObjectUploader } from "@/components/ObjectUploader";
import { LocaleDateInput } from "@/components/LocaleDateInput";
import { AddressInput } from "@/components/AddressInput";
import { PhoneInput } from "@/components/PhoneInput";
import { useModules } from "@/hooks/use-modules";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { CompanyModulesSettings } from "@/components/CompanyModulesSettings";
import { isCompanyModuleEnabled } from "@shared/companyModules";
import IvySettings from "@/pages/ivy/IvySettings";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { DeleteConfirmDialog } from "@/components/DeleteConfirmDialog";
import { cn } from "@/lib/utils";
import { pagePad, dialogContentBase, formGrid2 } from "@/lib/responsive";
import { PageHeader } from "@/components/PageHeader";
import {
  DEFAULT_REPORT_PALETTE,
  normalizeHexColor,
  type ReportBrandPalette,
  type ReportBrandPaletteMeta,
} from "@shared/reportBrandTheme";

const PALETTE_ROLE_LABELS: Array<{ key: keyof ReportBrandPalette; label: string }> = [
  { key: "primary", label: "Primary" },
  { key: "secondary", label: "Secondary" },
  { key: "accent", label: "Accent" },
  { key: "background", label: "Background" },
  { key: "surface", label: "Surface" },
  { key: "text", label: "Text" },
  { key: "mutedText", label: "Muted text" },
  { key: "border", label: "Border" },
];

const categoryFormSchema = insertInspectionCategorySchema.extend({
  name: z.string().min(1, "Category name is required"),
  sortOrder: z.coerce.number().min(0, "Sort order must be 0 or greater"),
});

type CategoryFormValues = z.infer<typeof categoryFormSchema>;

type SettingsSection = 'branding' | 'internal-modules' | 'ivy' | 'partner-programme' | 'templates' | 'completion-checklists' | 'categories' | 'document-types' | 'teams' | 'price-book' | 'maintenance-admin' | 'team' | 'integrations' | 'tenant-portal' | 'late-rent' | 'tenant-sms';

const SETTINGS_SECTIONS: SettingsSection[] = [
  "branding",
  "internal-modules",
  "ivy",
  "partner-programme",
  "templates",
  "completion-checklists",
  "categories",
  "document-types",
  "teams",
  "price-book",
  "maintenance-admin",
  "team",
  "integrations",
  "tenant-portal",
  "late-rent",
  "tenant-sms",
];

function isSettingsSection(value: string | null): value is SettingsSection {
  return !!value && (SETTINGS_SECTIONS as string[]).includes(value);
}

const settingsMenuItems: { id: SettingsSection; label: string; icon: React.ComponentType<{ className?: string }>; href?: string }[] = [
  { id: 'branding', label: 'Company Branding', icon: Building2 },
  { id: 'internal-modules', label: 'Internal Modules', icon: SlidersHorizontal },
  { id: 'ivy', label: 'IVY Settings', icon: Sparkles },
  {
    id: 'partner-programme',
    label: 'Partner Programme',
    icon: Handshake,
    href: '/settings/partner-programme',
  },
  { id: 'templates', label: 'Inspection Templates', icon: ClipboardList },
  { id: 'completion-checklists', label: 'Completion Checklists', icon: ClipboardList },
  { id: 'document-types', label: 'Compliance Documents', icon: FileText },
  { id: 'team', label: 'Team Members', icon: Users },
  { id: 'teams', label: 'Maintenance Team', icon: UsersIcon },
  { id: 'price-book', label: 'Price Book', icon: BookOpen },
  { id: 'maintenance-admin', label: 'Maintenance Admin', icon: UserCog },
  { id: 'integrations', label: 'Integrations', icon: Plug },
  { id: 'tenant-portal', label: 'Tenant Portal Configuration', icon: DoorOpen },
  { id: 'late-rent', label: 'Late Rent Notification', icon: Bell },
  { id: 'tenant-sms', label: 'Tenant SMS Notifications', icon: Bell },
];

export default function Settings() {
  const { toast } = useToast();
  const searchString = useSearch();
  const [, setLocation] = useLocation();
  const tabFromUrl = useMemo(() => {
    const tab = new URLSearchParams(searchString).get("tab");
    return isSettingsSection(tab) ? tab : null;
  }, [searchString]);
  const [activeSection, setActiveSection] = useState<SettingsSection>(
    () => tabFromUrl ?? "branding",
  );

  useEffect(() => {
    if (tabFromUrl && tabFromUrl !== activeSection) {
      setActiveSection(tabFromUrl);
    }
  }, [tabFromUrl]);

  const selectSection = (section: SettingsSection) => {
    setActiveSection(section);
    const params = new URLSearchParams(searchString);
    if (section === "branding") {
      params.delete("tab");
    } else {
      params.set("tab", section);
    }
    const qs = params.toString();
    setLocation(qs ? `/settings?${qs}` : "/settings");
  };
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<InspectionCategory | null>(null);
  const [trademarkToDelete, setTrademarkToDelete] = useState<OrganizationTrademark | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<InspectionCategory | null>(null);

  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [trademarkUrl, setTrademarkUrl] = useState<string | null>(null);
  const [brandingName, setBrandingName] = useState("");
  const [brandingEmail, setBrandingEmail] = useState("");
  const [brandingPhone, setBrandingPhone] = useState("");
  const [brandingAddress, setBrandingAddress] = useState("");
  const [brandingWebsite, setBrandingWebsite] = useState("");
  const [reportPalette, setReportPalette] = useState<ReportBrandPalette>({ ...DEFAULT_REPORT_PALETTE });
  const lastValidReportPaletteRef = useRef<ReportBrandPalette>({ ...DEFAULT_REPORT_PALETTE });
  const [paletteMeta, setPaletteMeta] = useState<ReportBrandPaletteMeta | null>(null);
  const [extractMessage, setExtractMessage] = useState<string | null>(null);
  const [financeEmail, setFinanceEmail] = useState("");
  const [comparisonAlertThreshold, setComparisonAlertThreshold] = useState(20);
  const [tenantPortalCommunityEnabled, setTenantPortalCommunityEnabled] = useState(true);
  const [tenantPortalComparisonEnabled, setTenantPortalComparisonEnabled] = useState(true);
  const [tenantPortalChatbotEnabled, setTenantPortalChatbotEnabled] = useState(true);
  const [tenantPortalMaintenanceEnabled, setTenantPortalMaintenanceEnabled] = useState(true);
  const [checkInApprovalPeriodDays, setCheckInApprovalPeriodDays] = useState(5);

  const { isModuleEnabled } = useModules();
  const isWhiteLabelEnabled = isModuleEnabled("white_label");
  const { rentalsEnabled: rentalsModuleOn, complianceEnabled: complianceModuleOn, maintenanceEnabled: maintenanceModuleOn } = useCompanyModules();

  const { data: user } = useQuery<User>({
    queryKey: ["/api/auth/user"],
  });

  const { data: organization, isLoading: orgLoading } = useQuery<Organization>({
    queryKey: ["/api/organizations", user?.organizationId],
    enabled: !!user?.organizationId,
  });

  useEffect(() => {
    if (organization) {
      setLogoUrl(organization.logoUrl || null);
      setTrademarkUrl(organization.trademarkUrl || null);
      setBrandingName(organization.brandingName || "");
      setBrandingEmail(organization.brandingEmail || "");
      setBrandingPhone(organization.brandingPhone || "");
      setBrandingAddress(organization.brandingAddress || "");
      setBrandingWebsite(organization.brandingWebsite || "");
      const savedPalette = (organization as any).brandingReportPalette as ReportBrandPalette | null;
      if (savedPalette?.primary) {
        const next = { ...DEFAULT_REPORT_PALETTE, ...savedPalette };
        setReportPalette(next);
        lastValidReportPaletteRef.current = next;
      } else if (organization.brandingPrimaryColor) {
        const p = normalizeHexColor(organization.brandingPrimaryColor) || DEFAULT_REPORT_PALETTE.primary;
        const next = {
          ...DEFAULT_REPORT_PALETTE,
          primary: p,
          secondary: DEFAULT_REPORT_PALETTE.secondary,
          accent: p,
        };
        setReportPalette(next);
        lastValidReportPaletteRef.current = next;
      } else {
        const next = { ...DEFAULT_REPORT_PALETTE };
        setReportPalette(next);
        lastValidReportPaletteRef.current = next;
      }
      setPaletteMeta(((organization as any).brandingPaletteMeta as ReportBrandPaletteMeta) || null);
      setFinanceEmail(organization.financeEmail || "");
      setComparisonAlertThreshold(organization.comparisonAlertThreshold ?? 20);
      setTenantPortalCommunityEnabled(organization.tenantPortalCommunityEnabled ?? true);
      setTenantPortalComparisonEnabled(organization.tenantPortalComparisonEnabled ?? true);
      setTenantPortalChatbotEnabled(organization.tenantPortalChatbotEnabled ?? true);
      setTenantPortalMaintenanceEnabled(organization.tenantPortalMaintenanceEnabled ?? true);
      setCheckInApprovalPeriodDays(organization.checkInApprovalPeriodDays ?? 5);
    }
  }, [organization]);

  const updateBrandingMutation = useMutation({
    mutationFn: async () => {
      if (!user?.organizationId) return null;
      const response = await apiRequest("PATCH", `/api/organizations/${user.organizationId}/branding`, {
        logoUrl,
        trademarkUrl,
        brandingName: brandingName || null,
        brandingEmail: brandingEmail || null,
        brandingPhone: brandingPhone || null,
        brandingAddress: brandingAddress || null,
        brandingWebsite: brandingWebsite || null,
        financeEmail: financeEmail || null,
        comparisonAlertThreshold,
        ...(isWhiteLabelEnabled
          ? (() => {
              const normalizedPalette = { ...DEFAULT_REPORT_PALETTE } as ReportBrandPalette;
              (Object.keys(DEFAULT_REPORT_PALETTE) as Array<keyof ReportBrandPalette>).forEach((k) => {
                normalizedPalette[k] =
                  normalizeHexColor(reportPalette[k]) ||
                  lastValidReportPaletteRef.current[k] ||
                  DEFAULT_REPORT_PALETTE[k];
              });
              lastValidReportPaletteRef.current = normalizedPalette;
              return {
                brandingReportPalette: normalizedPalette,
                brandingPaletteMeta: {
                  ...(paletteMeta || {}),
                  extractionStatus: paletteMeta?.extractionStatus || "manual",
                },
                brandingPrimaryColor: normalizedPalette.primary,
              };
            })()
          : {}),
      });
      return response.json();
    },
    onSuccess: () => {
      // Invalidate all organization queries to ensure sidebar and other components refresh
      queryClient.invalidateQueries({ queryKey: ["/api/organizations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/organizations", user?.organizationId] });
      toast({
        title: "Success",
        description: "Company branding updated successfully",
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to update branding",
      });
    },
  });

  const extractBrandColorsMutation = useMutation({
    mutationFn: async () => {
      if (!user?.organizationId) throw new Error("Organization not found");
      const response = await apiRequest(
        "POST",
        `/api/organizations/${user.organizationId}/branding/extract-colors`,
        { url: brandingWebsite || undefined },
      );
      return response.json();
    },
    onSuccess: (data: {
      palette: ReportBrandPalette;
      meta: ReportBrandPaletteMeta;
      message?: string;
    }) => {
      const next = { ...DEFAULT_REPORT_PALETTE, ...data.palette };
      setReportPalette(next);
      lastValidReportPaletteRef.current = next;
      setPaletteMeta(data.meta || null);
      setExtractMessage(data.message || "Colours detected. Review and edit any swatch, then save to apply to reports.");
      if (data.meta?.sourceUrl) {
        try {
          const host = new URL(data.meta.sourceUrl).hostname;
          if (host && !brandingWebsite) setBrandingWebsite(host);
        } catch {
          /* ignore */
        }
      }
      toast({
        title: data.meta?.extractionStatus === "partial" ? "Partial palette" : "Colours extracted",
        description: data.message || "Review the palette below, then save branding settings.",
      });
    },
    onError: (error: Error) => {
      setExtractMessage(error.message || "Extraction failed");
      toast({
        variant: "destructive",
        title: "Could not extract colours",
        description: error.message || "Check the website URL and try again, or set colours manually.",
      });
    },
  });

  const resetReportThemeMutation = useMutation({
    mutationFn: async () => {
      if (!user?.organizationId) throw new Error("Organization not found");
      const response = await apiRequest("PATCH", `/api/organizations/${user.organizationId}/branding`, {
        logoUrl,
        trademarkUrl,
        brandingName: brandingName || null,
        brandingEmail: brandingEmail || null,
        brandingPhone: brandingPhone || null,
        brandingAddress: brandingAddress || null,
        brandingWebsite: brandingWebsite || null,
        financeEmail: financeEmail || null,
        comparisonAlertThreshold,
        resetReportTheme: true,
      });
      return response.json();
    },
    onSuccess: () => {
      const next = { ...DEFAULT_REPORT_PALETTE };
      setReportPalette(next);
      lastValidReportPaletteRef.current = next;
      setPaletteMeta({ extractionStatus: "default", appliedAt: new Date().toISOString() });
      setExtractMessage(null);
      queryClient.invalidateQueries({ queryKey: ["/api/organizations"] });
      toast({
        title: "Default theme restored",
        description: "Inspection reports will use the Inspect360 default colours.",
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to reset theme",
      });
    },
  });

  // Fetch organization trademarks
  const { data: trademarks = [], isLoading: trademarksLoading } = useQuery<OrganizationTrademark[]>({
    queryKey: ["/api/organizations", user?.organizationId, "trademarks"],
    enabled: !!user?.organizationId,
  });

  // Create trademark mutation
  const createTrademarkMutation = useMutation({
    mutationFn: async (data: { imageUrl: string; altText?: string }) => {
      if (!user?.organizationId) throw new Error("Organization not found");
      const response = await apiRequest("POST", `/api/organizations/${user.organizationId}/trademarks`, data);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/organizations", user?.organizationId, "trademarks"] });
      toast({
        title: "Success",
        description: "Trademark badge added successfully",
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to add trademark badge",
      });
    },
  });

  // Delete trademark mutation
  const deleteTrademarkMutation = useMutation({
    mutationFn: async (trademarkId: string) => {
      if (!user?.organizationId) throw new Error("Organization not found");
      const res = await apiRequest("DELETE", `/api/organizations/${user.organizationId}/trademarks/${trademarkId}`);
      if (res.status === 204 || res.headers.get("content-length") === "0") {
        return null;
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/organizations", user?.organizationId, "trademarks"] });
      toast({
        title: "Success",
        description: "Trademark badge removed successfully",
      });
      setTrademarkToDelete(null);
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to remove trademark badge",
      });
    },
  });

  // Reorder trademarks mutation
  const reorderTrademarksMutation = useMutation({
    mutationFn: async (orderedIds: string[]) => {
      if (!user?.organizationId) throw new Error("Organization not found");
      const response = await apiRequest("POST", `/api/organizations/${user.organizationId}/trademarks/reorder`, { orderedIds });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/organizations", user?.organizationId, "trademarks"] });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to reorder trademarks",
      });
    },
  });

  // Move trademark up/down
  const moveTrademarkUp = (index: number) => {
    if (index === 0) return;
    const sortedTrademarks = [...trademarks].sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
    const newOrder = [...sortedTrademarks];
    [newOrder[index - 1], newOrder[index]] = [newOrder[index], newOrder[index - 1]];
    reorderTrademarksMutation.mutate(newOrder.map(t => t.id));
  };

  const moveTrademarkDown = (index: number) => {
    const sortedTrademarks = [...trademarks].sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
    if (index === sortedTrademarks.length - 1) return;
    const newOrder = [...sortedTrademarks];
    [newOrder[index], newOrder[index + 1]] = [newOrder[index + 1], newOrder[index]];
    reorderTrademarksMutation.mutate(newOrder.map(t => t.id));
  };

  const handleTrademarkUpload = (result: any) => {
    if (result.successful && result.successful.length > 0) {
      const uploadedFile = result.successful[0];
      const fileUrl = uploadedFile.uploadURL || uploadedFile.meta?.extractedFileUrl;
      if (fileUrl) {
        createTrademarkMutation.mutate({ imageUrl: fileUrl });
      }
    }
  };

  // Fetch inspection categories
  const { data: categories, isLoading: categoriesLoading } = useQuery<InspectionCategory[]>({
    queryKey: ["/api/inspection-categories"],
  });

  // Create category mutation
  const createMutation = useMutation({
    mutationFn: async (data: CategoryFormValues) => {
      return await apiRequest("POST", "/api/inspection-categories", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/inspection-categories"] });
      toast({
        title: "Success",
        description: "Inspection category created successfully",
      });
      setIsCreateDialogOpen(false);
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to create category",
      });
    },
  });

  // Update category mutation
  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<CategoryFormValues> }) => {
      return await apiRequest("PATCH", `/api/inspection-categories/${id}`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/inspection-categories"] });
      toast({
        title: "Success",
        description: "Inspection category updated successfully",
      });
      setEditingCategory(null);
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to update category",
      });
    },
  });

  // Delete category mutation
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/inspection-categories/${id}`);
      // DELETE endpoints typically return 204 No Content with empty body
      // Only parse JSON if there's content
      if (res.status === 204 || res.headers.get("content-length") === "0") {
        return null;
      }
      const text = await res.text();
      return text ? JSON.parse(text) : null;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/inspection-categories"] });
      toast({
        title: "Success",
        description: "Inspection category deleted successfully",
      });
      setCategoryToDelete(null);
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to delete category",
      });
    },
  });

  const createForm = useForm<CategoryFormValues>({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: {
      name: "",
      description: "",
      sortOrder: 0,
    },
  });

  const editForm = useForm<CategoryFormValues>({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: {
      name: "",
      description: "",
      sortOrder: 0,
    },
  });

  // Update edit form when editingCategory changes
  if (editingCategory && editForm.getValues().name !== editingCategory.name) {
    editForm.reset({
      name: editingCategory.name,
      description: editingCategory.description ?? "",
      sortOrder: editingCategory.sortOrder ?? 0,
    });
  }

  const onCreateSubmit = (data: CategoryFormValues) => {
    createMutation.mutate(data);
  };

  const onEditSubmit = (data: CategoryFormValues) => {
    if (editingCategory) {
      updateMutation.mutate({ id: editingCategory.id, data });
    }
  };

  const getUploadParameters = async () => {
    const response = await apiRequest("POST", "/api/upload/generate-upload-url", {
      folder: "branding",
      fileName: `logo-${Date.now()}.png`,
      contentType: "image/*",
    });
    const data = await response.json();
    return {
      method: "PUT" as const,
      url: data.uploadUrl,
    };
  };

  const handleUploadComplete = (result: any) => {
    if (result.successful && result.successful.length > 0) {
      const uploadedFile = result.successful[0];
      const fileUrl = uploadedFile.uploadURL || uploadedFile.meta?.extractedFileUrl;
      if (fileUrl) {
        setLogoUrl(fileUrl);
      }
    }
  };

  const removeLogo = () => {
    setLogoUrl(null);
  };

  return (
    <div className={cn("container mx-auto min-w-0 bg-background min-h-screen", pagePad)}>
      <PageHeader
        className="mb-4 md:mb-6"
        icon={SettingsIcon}
        title="Settings"
        description="Manage your organization configuration"
      />

      <div className="flex flex-col lg:flex-row gap-4 md:gap-6">
        {/* Vertical Sidebar Menu */}
        <div className="w-full lg:w-64 shrink-0">
          <Card className="sticky top-8">
            <CardContent className="p-2">
              <nav className="space-y-1">
                {settingsMenuItems
                  .filter((item) => {
                    if (item.id === "document-types") return complianceModuleOn;
                    if (item.id === "late-rent") return rentalsModuleOn;
                    if (item.id === "price-book" || item.id === "maintenance-admin") {
                      return maintenanceModuleOn;
                    }
                    return true;
                  })
                  .map((item) => {
                  const Icon = item.icon;
                  const isActive = activeSection === item.id;

                  if (item.href) {
                    return (
                      <Link
                        key={item.id}
                        href={item.href}
                        className="w-full flex items-center gap-3 px-3 py-2.5 rounded-button text-left text-sm font-medium transition-colors text-muted-foreground hover:bg-muted/60"
                        data-testid={`nav-${item.id}`}
                      >
                        <Icon className="w-4 h-4" />
                        {item.label}
                      </Link>
                    );
                  }

                  return (
                    <button
                      key={item.id}
                      onClick={() => selectSection(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-button text-left text-sm font-medium transition-colors ${isActive
                        ? 'bg-primary/10 text-primary border border-primary/20'
                        : 'text-muted-foreground hover:bg-muted/60 border border-transparent'
                        }`}
                      data-testid={`nav-${item.id}`}
                    >
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </button>
                  );
                })}
              </nav>
            </CardContent>
          </Card>
        </div>

        {/* Main Content Area */}
        <div className="flex-1 min-w-0">
          {activeSection === 'branding' && (
            <div className="space-y-6">
              <Card className="surface-glass-panel shadow-card">
                <CardHeader>
                  <CardTitle className="text-2xl">Company Branding</CardTitle>
                  <CardDescription className="mt-2">
                    Customize your company logo and contact details. These will appear on inspection reports, tenant portals, and contractor portals.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  {orgLoading ? (
                    <div className="text-center py-12 text-muted-foreground">Loading...</div>
                  ) : (
                    <>
                      <div className="space-y-4">
                        <Label className="text-base font-medium">Company Logo</Label>
                        <div className="flex flex-col sm:flex-row items-start gap-4 sm:gap-6 min-w-0">
                          {logoUrl ? (
                            <div className="relative">
                              <div className="w-40 h-40 rounded-md border border-border overflow-hidden bg-muted flex items-center justify-center">
                                <PreviewableImage
                                  src={logoUrl}
                                  alt="Company logo"
                                  title="Company logo"
                                  className="w-full h-full object-contain"
                                />
                              </div>
                              {isWhiteLabelEnabled && (
                                <Button
                                  size="icon"
                                  variant="destructive"
                                  className="absolute -top-2 -right-2"
                                  onClick={removeLogo}
                                  data-testid="button-remove-logo"
                                >
                                  <X className="w-4 h-4" />
                                </Button>
                              )}
                            </div>
                          ) : (
                            !isWhiteLabelEnabled ? (
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <div className="h-40 w-40 border-2 border-dashed border-border rounded-md flex flex-col items-center justify-center gap-2 bg-muted/50 opacity-50 cursor-not-allowed">
                                      <Upload className="w-10 h-10 text-muted-foreground" />
                                      <span className="text-sm text-muted-foreground">Premium Only</span>
                                    </div>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <p>Please contact admin to activate this module.</p>
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            ) : (
                              <ObjectUploader
                                maxNumberOfFiles={1}
                                maxFileSize={5242880}
                                onGetUploadParameters={getUploadParameters}
                                onComplete={handleUploadComplete}
                                buttonVariant="outline"
                                buttonClassName="h-40 w-40 border-2 border-dashed border-border rounded-md flex flex-col items-center justify-center gap-2 bg-muted/50 shadow-none hover:bg-muted text-muted-foreground font-normal"
                              >
                                <Upload className="w-10 h-10 text-muted-foreground" />
                                <span className="text-sm text-muted-foreground">Upload Logo</span>
                              </ObjectUploader>
                            )
                          )}
                          <div className="flex-1 min-w-0 text-sm text-muted-foreground">
                            <p>Your company logo will appear on:</p>
                            <ul className="list-disc list-inside mt-2 space-y-1">
                              <li>All inspection reports and PDF exports</li>
                              <li>Tenant portal header</li>
                              <li>Maintenance contractor portal header</li>
                              <li>Inventory Clerk / Inspector portal header</li>
                              <li>Email communications</li>
                            </ul>
                            <p className="mt-2 text-xs">Recommended size: 400x400 pixels. Max file size: 5MB.</p>
                          </div>
                        </div>
                      </div>

                      <div className="border-t border-border pt-6 space-y-4">
                        <div className="flex items-center justify-between gap-4">
                          <div>
                            <Label className="text-base font-medium">Trademark / Certification Badges</Label>
                            <p className="text-sm text-muted-foreground mt-1">
                              Upload multiple trademarks, certification badges, or accreditation logos (max 10)
                            </p>
                          </div>
                          <Badge variant="outline" className="shrink-0">
                            {trademarks.length}/10
                          </Badge>
                        </div>

                        {trademarksLoading ? (
                          <div className="text-center py-8 text-muted-foreground">Loading trademarks...</div>
                        ) : (
                          <div className="space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
                              {[...trademarks]
                                .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0))
                                .map((trademark, index) => (
                                  <div
                                    key={trademark.id}
                                    className="relative group"
                                    data-testid={`trademark-card-${trademark.id}`}
                                  >
                                    <div className="w-full aspect-square rounded-md border border-border overflow-hidden bg-muted flex items-center justify-center">
                                      <PreviewableImage
                                        src={trademark.imageUrl}
                                        alt={trademark.altText || "Certification badge"}
                                        title={trademark.altText || "Certification badge"}
                                        className="w-full h-full object-contain p-2"
                                      />
                                    </div>
                                    <div className="absolute top-1 right-1 flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                      <Button
                                        size="icon"
                                        variant="secondary"
                                        className="h-6 w-6"
                                        onClick={() => moveTrademarkUp(index)}
                                        disabled={index === 0 || reorderTrademarksMutation.isPending || !isWhiteLabelEnabled}
                                        data-testid={`button-move-up-${trademark.id}`}
                                      >
                                        <ChevronUp className="w-3 h-3" />
                                      </Button>
                                      <Button
                                        size="icon"
                                        variant="secondary"
                                        className="h-6 w-6"
                                        onClick={() => moveTrademarkDown(index)}
                                        disabled={index === trademarks.length - 1 || reorderTrademarksMutation.isPending || !isWhiteLabelEnabled}
                                        data-testid={`button-move-down-${trademark.id}`}
                                      >
                                        <ChevronDown className="w-3 h-3" />
                                      </Button>
                                    </div>
                                    <Button
                                      size="icon"
                                      variant="destructive"
                                      className="absolute -top-2 -right-2 h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity"
                                      onClick={() => setTrademarkToDelete(trademark)}
                                      disabled={deleteTrademarkMutation.isPending || !isWhiteLabelEnabled}
                                      data-testid={`button-remove-trademark-${trademark.id}`}
                                    >
                                      <X className="w-3 h-3" />
                                    </Button>
                                  </div>
                                ))}

                              {trademarks.length < 10 && (
                                !isWhiteLabelEnabled ? (
                                  <TooltipProvider>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <div className="w-full aspect-square border-2 border-dashed border-border rounded-md flex flex-col items-center justify-center gap-2 bg-muted/50 opacity-50 cursor-not-allowed">
                                          <Upload className="w-6 h-6 text-muted-foreground" />
                                          <span className="text-xs text-muted-foreground text-center">Premium Only</span>
                                        </div>
                                      </TooltipTrigger>
                                      <TooltipContent>
                                        <p>Please contact admin to activate this module.</p>
                                      </TooltipContent>
                                    </Tooltip>
                                  </TooltipProvider>
                                ) : (
                                  <ObjectUploader
                                    maxNumberOfFiles={1}
                                    maxFileSize={5242880}
                                    onGetUploadParameters={async () => {
                                      const response = await apiRequest("POST", "/api/upload/generate-upload-url", {
                                        folder: "branding",
                                        fileName: `trademark-${Date.now()}.png`,
                                        contentType: "image/*",
                                      });
                                      const data = await response.json();
                                      return { method: "PUT" as const, url: data.uploadUrl };
                                    }}
                                    onComplete={handleTrademarkUpload}
                                    buttonVariant="outline"
                                    buttonClassName="w-full aspect-square border-2 border-dashed border-border rounded-md flex flex-col items-center justify-center gap-2 bg-muted/50 shadow-none hover:bg-muted text-muted-foreground font-normal"
                                  >
                                    <Upload className="w-6 h-6 text-muted-foreground" />
                                    <span className="text-xs text-muted-foreground text-center">Add Badge</span>
                                  </ObjectUploader>
                                )
                              )}
                            </div>

                            <div className="text-sm text-muted-foreground bg-muted/50 rounded-md p-3">
                              <div className="flex items-start gap-2">
                                <Award className="w-4 h-4 mt-0.5 shrink-0 text-primary" />
                                <div>
                                  <p className="font-medium text-foreground">Displayed on inspection reports</p>
                                  <p className="mt-1">
                                    These badges appear as a row on your PDF inspection reports. Use the arrows to reorder how they display.
                                    Common certifications include ARLA, RICS, AIIC, TDS, and other property industry accreditations.
                                  </p>
                                  <p className="mt-1 text-xs">Recommended size: 200x200 pixels. Max file size: 5MB each.</p>
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="border-t border-border pt-6 space-y-4">
                        <Label className="text-base font-medium">Company Details</Label>
                        <div className="grid gap-4">
                          <div>
                            <Label htmlFor="brandingName" className="text-sm">Company Name (for reports)</Label>
                            <Input
                              id="brandingName"
                              value={brandingName}
                              onChange={(e) => setBrandingName(e.target.value)}
                              placeholder="Your company name"
                              className="mt-1"
                              data-testid="input-branding-name"
                            />
                            <p className="text-xs text-muted-foreground mt-1">
                              This name will appear on official documents and reports
                            </p>
                          </div>

                          <div className={formGrid2}>
                            <div>
                              <Label htmlFor="brandingEmail" className="text-sm">Contact Email</Label>
                              <Input
                                id="brandingEmail"
                                type="email"
                                value={brandingEmail}
                                onChange={(e) => setBrandingEmail(e.target.value)}
                                placeholder="contact@company.com"
                                className="mt-1"
                                data-testid="input-branding-email"
                              />
                            </div>
                            <div>
                              <Label htmlFor="brandingPhone" className="text-sm">Contact Phone</Label>
                              <div className="mt-1">
                                <PhoneInput
                                  id="brandingPhone"
                                  value={brandingPhone}
                                  onChange={(value) => setBrandingPhone(value)}
                                  placeholder="7123456789"
                                  data-testid="input-branding-phone"
                                />
                              </div>
                            </div>
                          </div>

                          <div>
                            <Label htmlFor="brandingAddress" className="text-sm">Company Address</Label>
                            <AddressInput
                              id="brandingAddress"
                              value={brandingAddress}
                              onChange={(value) => setBrandingAddress(value)}
                              placeholder="Start typing to search for address..."
                              className="mt-1"
                              data-testid="input-branding-address"
                            />
                          </div>

                          <div>
                            <Label htmlFor="brandingWebsite" className="text-sm">Website</Label>
                            <Input
                              id="brandingWebsite"
                              value={brandingWebsite}
                              onChange={(e) => setBrandingWebsite(e.target.value)}
                              placeholder="www.yourcompany.com"
                              className="mt-1"
                              data-testid="input-branding-website"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="border-t border-border pt-6 space-y-4" data-testid="section-website-brand-colors">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <Label className="text-base font-medium flex items-center gap-2">
                              <Palette className="h-4 w-4" />
                              Website Brand Colours
                            </Label>
                            <p className="text-xs text-muted-foreground mt-1 max-w-xl">
                              Extract colours from your company website, or edit any swatch below to override them.
                              Changes apply to report PDFs after you save branding. Status colours (pass/fail, severity) stay unchanged.
                            </p>
                          </div>
                        </div>

                        {!isWhiteLabelEnabled ? (
                          <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                            White Label is required to extract and apply report brand colours.
                          </div>
                        ) : (
                          <div className="space-y-4">
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                disabled={
                                  extractBrandColorsMutation.isPending ||
                                  !brandingWebsite.trim()
                                }
                                onClick={() => extractBrandColorsMutation.mutate()}
                                data-testid="button-extract-brand-colors"
                              >
                                {extractBrandColorsMutation.isPending ? (
                                  <>
                                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                    Extracting…
                                  </>
                                ) : (
                                  "Extract Brand Colours"
                                )}
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                disabled={resetReportThemeMutation.isPending}
                                onClick={() => resetReportThemeMutation.mutate()}
                                data-testid="button-reset-report-theme"
                              >
                                <RotateCcw className="h-4 w-4 mr-2" />
                                Reset to Default Theme
                              </Button>
                            </div>
                            {extractMessage && (
                              <p className="text-xs text-muted-foreground" data-testid="text-extract-message">
                                {extractMessage}
                              </p>
                            )}
                            {paletteMeta?.extractionStatus && (
                              <p className="text-xs text-muted-foreground">
                                Status: {paletteMeta.extractionStatus}
                                {paletteMeta.sourceUrl ? ` · ${paletteMeta.sourceUrl}` : ""}
                              </p>
                            )}

                            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                              {PALETTE_ROLE_LABELS.map(({ key, label }) => {
                                const stored = reportPalette[key] || "";
                                const validHex = normalizeHexColor(stored);
                                return (
                                <div key={key} className="space-y-1.5">
                                  <Label className="text-xs">{label}</Label>
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="color"
                                      aria-label={label}
                                      value={validHex || "#000000"}
                                      onChange={(e) => {
                                        const hex = normalizeHexColor(e.target.value);
                                        if (!hex) return;
                                        setReportPalette((prev) => ({ ...prev, [key]: hex }));
                                        lastValidReportPaletteRef.current = {
                                          ...lastValidReportPaletteRef.current,
                                          [key]: hex,
                                        };
                                        setPaletteMeta((prev) => ({
                                          ...(prev || {}),
                                          extractionStatus: "manual",
                                        }));
                                      }}
                                      className="h-9 w-10 cursor-pointer rounded border bg-transparent p-0.5"
                                      data-testid={`input-palette-${key}`}
                                    />
                                    <Input
                                      value={stored}
                                      onChange={(e) => {
                                        // Allow free typing / paste; normalize when value becomes a valid hex
                                        const raw = e.target.value;
                                        const hex = normalizeHexColor(raw);
                                        setReportPalette((prev) => ({
                                          ...prev,
                                          [key]: hex || raw,
                                        }));
                                        if (hex) {
                                          lastValidReportPaletteRef.current = {
                                            ...lastValidReportPaletteRef.current,
                                            [key]: hex,
                                          };
                                          setPaletteMeta((prev) => ({
                                            ...(prev || {}),
                                            extractionStatus: "manual",
                                          }));
                                        }
                                      }}
                                      onBlur={() => {
                                        const hex = normalizeHexColor(reportPalette[key] || "");
                                        if (hex) {
                                          setReportPalette((prev) => ({ ...prev, [key]: hex }));
                                          lastValidReportPaletteRef.current = {
                                            ...lastValidReportPaletteRef.current,
                                            [key]: hex,
                                          };
                                          setPaletteMeta((prev) => ({
                                            ...(prev || {}),
                                            extractionStatus: "manual",
                                          }));
                                          return;
                                        }
                                        // Revert incomplete/invalid edits to last valid colour for this role
                                        const fallback =
                                          lastValidReportPaletteRef.current[key] ||
                                          DEFAULT_REPORT_PALETTE[key] ||
                                          DEFAULT_REPORT_PALETTE.primary;
                                        setReportPalette((prev) => ({
                                          ...prev,
                                          [key]: fallback,
                                        }));
                                      }}
                                      className="font-mono text-xs h-9"
                                      placeholder="#000000"
                                      spellCheck={false}
                                      data-testid={`input-palette-hex-${key}`}
                                    />
                                  </div>
                                </div>
                                );
                              })}
                            </div>

                            <div
                              className="rounded-xl border overflow-hidden shadow-sm"
                              data-testid="report-brand-preview"
                            >
                              <div
                                className="px-4 py-6 text-sm font-semibold"
                                style={{
                                  background: `linear-gradient(135deg, ${reportPalette.primary} 0%, ${reportPalette.secondary} 100%)`,
                                  color: "#fff",
                                }}
                              >
                                Report cover preview
                              </div>
                              <div
                                className="p-4 space-y-3"
                                style={{ background: reportPalette.background, color: reportPalette.text }}
                              >
                                <div
                                  className="text-sm font-semibold border-b pb-2"
                                  style={{
                                    borderColor: reportPalette.border,
                                    color: reportPalette.primary,
                                  }}
                                >
                                  Section heading
                                </div>
                                <div
                                  className="rounded-md border p-3 text-xs"
                                  style={{
                                    background: reportPalette.surface,
                                    borderColor: reportPalette.border,
                                    color: reportPalette.mutedText,
                                  }}
                                >
                                  Surface panel · muted supporting text
                                </div>
                                <div
                                  className="inline-flex rounded px-2 py-1 text-xs font-medium text-white"
                                  style={{ background: reportPalette.accent }}
                                >
                                  Accent badge
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="border-t border-border pt-6 space-y-4">
                        <Label className="text-base font-medium">Finance Department</Label>
                        <div className="grid gap-4">
                          <div>
                            <Label htmlFor="financeEmail" className="text-sm">Finance Email</Label>
                            <Input
                              id="financeEmail"
                              type="email"
                              value={financeEmail}
                              onChange={(e) => setFinanceEmail(e.target.value)}
                              placeholder="finance@yourcompany.com"
                              className="mt-1"
                              data-testid="input-finance-email"
                            />
                            <p className="text-xs text-muted-foreground mt-1">
                              Comparison reports with liability summaries can be sent to this email for deposit processing
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="border-t border-border pt-6 space-y-4">
                        <Label className="text-base font-medium">Comparison Report Settings</Label>
                        <div className="grid gap-4">
                          <div>
                            <Label htmlFor="comparisonAlertThreshold" className="text-sm">Condition/Cleanliness Alert Threshold (%)</Label>
                            <Input
                              id="comparisonAlertThreshold"
                              type="number"
                              min={1}
                              max={100}
                              value={comparisonAlertThreshold}
                              onChange={(e) => setComparisonAlertThreshold(parseInt(e.target.value) || 20)}
                              className="mt-1 w-32"
                              data-testid="input-comparison-alert-threshold"
                            />
                            <p className="text-xs text-muted-foreground mt-1">
                              Display an alert in comparison reports when the condition or cleanliness score drops by more than this percentage between check-in and check-out inspections
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="border-t border-border pt-6">
                        <Button
                          onClick={() => updateBrandingMutation.mutate()}
                          disabled={updateBrandingMutation.isPending}
                          data-testid="button-save-branding"
                        >
                          {updateBrandingMutation.isPending ? "Saving..." : "Save Branding Settings"}
                        </Button>
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {activeSection === 'internal-modules' && (
            <div className="space-y-6">
              <Card className="surface-glass-panel shadow-card">
                <CardHeader>
                  <CardTitle className="text-2xl">Internal Modules</CardTitle>
                  <CardDescription className="mt-2">
                    Turn modules off to hide them across the app. Existing records are kept and become available again when re-enabled.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <CompanyModulesSettings />
                </CardContent>
              </Card>
            </div>
          )}

          {activeSection === 'ivy' && (
            <div className="space-y-6">
              <IvySettings embedded />
            </div>
          )}

          {activeSection === 'templates' && (
            <div className="space-y-6">
              <InspectionTemplatesContent embedded />
            </div>
          )}

          {activeSection === 'completion-checklists' && (
            <div className="space-y-6">
              <CompletionChecklistsContent embedded />
            </div>
          )}

          {activeSection === 'categories' && (
            <div className="space-y-6">
              <Card className="surface-glass-panel shadow-card">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="text-2xl">Inspection Categories</CardTitle>
                      <CardDescription className="mt-2">
                        Manage inspection item categories for consistent reporting
                      </CardDescription>
                    </div>
                    <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
                      <DialogTrigger asChild>
                        <Button className="gap-2" data-testid="button-create-category">
                          <Plus className="w-4 h-4" />
                          Add Category
                        </Button>
                      </DialogTrigger>
                      <DialogContent className={cn(dialogContentBase, "max-w-lg")}>
                        <DialogHeader>
                          <DialogTitle>Create Inspection Category</DialogTitle>
                          <DialogDescription>
                            Add a new category for organizing inspection items
                          </DialogDescription>
                        </DialogHeader>
                        <Form {...createForm}>
                          <form onSubmit={createForm.handleSubmit(onCreateSubmit)} className="space-y-4">
                            <FormField
                              control={createForm.control}
                              name="name"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Category Name</FormLabel>
                                  <FormControl>
                                    <Input placeholder="e.g., Kitchen, Bathroom, Living Room" {...field} data-testid="input-category-name" />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                            <FormField
                              control={createForm.control}
                              name="description"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Description (Optional)</FormLabel>
                                  <FormControl>
                                    <Input placeholder="Brief description of this category" {...field} value={field.value ?? ""} data-testid="input-category-description" />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                            <FormField
                              control={createForm.control}
                              name="sortOrder"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Sort Order</FormLabel>
                                  <FormControl>
                                    <Input type="number" placeholder="0" {...field} data-testid="input-category-sort-order" />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                            <DialogFooter>
                              <Button type="submit" disabled={createMutation.isPending} data-testid="button-submit-category">
                                {createMutation.isPending ? "Creating..." : "Create Category"}
                              </Button>
                            </DialogFooter>
                          </form>
                        </Form>
                      </DialogContent>
                    </Dialog>
                  </div>
                </CardHeader>
                <CardContent>
                  {categoriesLoading ? (
                    <div className="text-center py-12 text-muted-foreground">Loading categories...</div>
                  ) : !categories || categories.length === 0 ? (
                    <div className="text-center py-12">
                      <Tags className="w-12 h-12 mx-auto mb-4 text-muted-foreground/40" />
                      <p className="text-muted-foreground">No inspection categories yet</p>
                      <p className="text-sm text-muted-foreground/60 mt-1">
                        Create categories to organize your inspection items
                      </p>
                    </div>
                  ) : (
                    <div className="grid gap-4">
                      {categories
                        .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
                        .map((category) => (
                          <Card key={category.id} className="rounded-lg border-border/80 bg-muted/30 shadow-sm" data-testid={`category-card-${category.id}`}>
                            <CardContent className="p-4">
                              <div className="flex items-center justify-between">
                                <div className="flex-1">
                                  <h3 className="font-semibold text-lg">{category.name}</h3>
                                  {category.description && (
                                    <p className="text-sm text-muted-foreground mt-1">{category.description}</p>
                                  )}
                                  <p className="text-xs text-muted-foreground/60 mt-1">Sort Order: {category.sortOrder || 0}</p>
                                </div>
                                <div className="flex items-center gap-2">
                                  <Dialog open={editingCategory?.id === category.id} onOpenChange={(open) => !open && setEditingCategory(null)}>
                                    <DialogTrigger asChild>
                                      <Button variant="ghost" size="sm" onClick={() => setEditingCategory(category)} data-testid={`button-edit-category-${category.id}`}>
                                        <Edit2 className="w-4 h-4" />
                                      </Button>
                                    </DialogTrigger>
                                    <DialogContent className={cn(dialogContentBase, "max-w-lg")}>
                                      <DialogHeader>
                                        <DialogTitle>Edit Inspection Category</DialogTitle>
                                        <DialogDescription>
                                          Update the category details
                                        </DialogDescription>
                                      </DialogHeader>
                                      <Form {...editForm}>
                                        <form onSubmit={editForm.handleSubmit(onEditSubmit)} className="space-y-4">
                                          <FormField
                                            control={editForm.control}
                                            name="name"
                                            render={({ field }) => (
                                              <FormItem>
                                                <FormLabel>Category Name</FormLabel>
                                                <FormControl>
                                                  <Input {...field} data-testid="input-edit-category-name" />
                                                </FormControl>
                                                <FormMessage />
                                              </FormItem>
                                            )}
                                          />
                                          <FormField
                                            control={editForm.control}
                                            name="description"
                                            render={({ field }) => (
                                              <FormItem>
                                                <FormLabel>Description (Optional)</FormLabel>
                                                <FormControl>
                                                  <Input {...field} value={field.value ?? ""} data-testid="input-edit-category-description" />
                                                </FormControl>
                                                <FormMessage />
                                              </FormItem>
                                            )}
                                          />
                                          <FormField
                                            control={editForm.control}
                                            name="sortOrder"
                                            render={({ field }) => (
                                              <FormItem>
                                                <FormLabel>Sort Order</FormLabel>
                                                <FormControl>
                                                  <Input type="number" {...field} data-testid="input-edit-category-sort-order" />
                                                </FormControl>
                                                <FormMessage />
                                              </FormItem>
                                            )}
                                          />
                                          <DialogFooter>
                                            <Button type="submit" disabled={updateMutation.isPending} data-testid="button-update-category">
                                              {updateMutation.isPending ? "Updating..." : "Update Category"}
                                            </Button>
                                          </DialogFooter>
                                        </form>
                                      </Form>
                                    </DialogContent>
                                  </Dialog>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setCategoryToDelete(category)}
                                    disabled={deleteMutation.isPending}
                                    data-testid={`button-delete-category-${category.id}`}
                                  >
                                    <Trash2 className="w-4 h-4 text-destructive" />
                                  </Button>
                                </div>
                              </div>
                            </CardContent>
                          </Card>
                        ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {activeSection === 'document-types' && (
            <ComplianceDocumentsPanel />
          )}

          {activeSection === 'teams' && (
            <SettingsTeamsPanel />
          )}

          {activeSection === 'price-book' && (
            <SettingsMaintenancePriceBookPanel />
          )}

          {activeSection === 'maintenance-admin' && (
            <SettingsMaintenanceAdminPanel />
          )}

          {activeSection === 'team' && (
            <Team />
          )}

          {activeSection === 'integrations' && (
            <div className="space-y-6">
              {maintenanceModuleOn && <FixfloIntegrationSettings />}
              <WhatsAppIntegrationSettings />
              <ReapitIntegrationSettings />
            </div>
          )}

          {activeSection === 'tenant-portal' && (
            <TenantPortalConfiguration
              organization={organization}
              tenantPortalCommunityEnabled={tenantPortalCommunityEnabled}
              tenantPortalComparisonEnabled={tenantPortalComparisonEnabled}
              tenantPortalChatbotEnabled={tenantPortalChatbotEnabled}
              tenantPortalMaintenanceEnabled={tenantPortalMaintenanceEnabled}
              checkInApprovalPeriodDays={checkInApprovalPeriodDays}
              onCommunityChange={setTenantPortalCommunityEnabled}
              onComparisonChange={setTenantPortalComparisonEnabled}
              onChatbotChange={setTenantPortalChatbotEnabled}
              onMaintenanceChange={setTenantPortalMaintenanceEnabled}
              onApprovalPeriodChange={setCheckInApprovalPeriodDays}
            />
          )}

          {activeSection === 'late-rent' && <LateRentNotificationSettings />}
          {activeSection === 'tenant-sms' && <TenantSmsNotificationSettings />}
        </div>
      </div>

      <DeleteConfirmDialog
        open={!!trademarkToDelete}
        onOpenChange={(open) => {
          if (!open) setTrademarkToDelete(null);
        }}
        title="Remove badge?"
        description="This cannot be undone. You are about to remove this trademark badge."
        isPending={deleteTrademarkMutation.isPending}
        confirmLabel="Remove"
        onConfirm={() => {
          if (trademarkToDelete) deleteTrademarkMutation.mutate(trademarkToDelete.id);
        }}
      />

      <DeleteConfirmDialog
        open={!!categoryToDelete}
        onOpenChange={(open) => {
          if (!open) setCategoryToDelete(null);
        }}
        title="Delete category?"
        description="This cannot be undone. You are about to delete"
        itemName={categoryToDelete?.name}
        isPending={deleteMutation.isPending}
        onConfirm={() => {
          if (categoryToDelete) deleteMutation.mutate(categoryToDelete.id);
        }}
      />
    </div>
  );
}

// Tenant Portal Configuration Component
function TenantPortalConfiguration({
  organization,
  tenantPortalCommunityEnabled,
  tenantPortalComparisonEnabled,
  tenantPortalChatbotEnabled,
  tenantPortalMaintenanceEnabled,
  checkInApprovalPeriodDays,
  onCommunityChange,
  onComparisonChange,
  onChatbotChange,
  onMaintenanceChange,
  onApprovalPeriodChange,
}: {
  organization?: Organization;
  tenantPortalCommunityEnabled: boolean;
  tenantPortalComparisonEnabled: boolean;
  tenantPortalChatbotEnabled: boolean;
  tenantPortalMaintenanceEnabled: boolean;
  checkInApprovalPeriodDays: number;
  onCommunityChange: (value: boolean) => void;
  onComparisonChange: (value: boolean) => void;
  onChatbotChange: (value: boolean) => void;
  onMaintenanceChange: (value: boolean) => void;
  onApprovalPeriodChange: (value: number) => void;
}) {
  const { toast } = useToast();
  const { data: user } = useQuery<User>({
    queryKey: ["/api/auth/user"],
  });
  const tenanciesEnabled = isCompanyModuleEnabled(organization, "tenancies");
  const communityPortalChecked = tenanciesEnabled && tenantPortalCommunityEnabled;

  const updateTenantPortalConfigMutation = useMutation({
    mutationFn: async () => {
      if (!user?.organizationId) return null;
      const response = await apiRequest("PATCH", `/api/organizations/${user.organizationId}/tenant-portal-config`, {
        // Community follows Tenancies — never save ON when Tenancies is OFF
        tenantPortalCommunityEnabled: tenanciesEnabled ? tenantPortalCommunityEnabled : false,
        tenantPortalComparisonEnabled,
        tenantPortalChatbotEnabled,
        tenantPortalMaintenanceEnabled,
        checkInApprovalPeriodDays,
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/organizations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/organizations", user?.organizationId] });
      toast({
        title: "Success",
        description: "Tenant portal configuration updated successfully",
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to update tenant portal configuration",
      });
    },
  });

  return (
    <div className="space-y-6">
      <Card className="surface-glass-panel shadow-card">
        <CardHeader>
          <CardTitle className="text-2xl">Tenant Portal Configuration</CardTitle>
          <CardDescription className="mt-2">
            Enable or disable features available to tenants in the tenant portal. Disabled features will be hidden from the tenant interface.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 border rounded-lg min-w-0">
              <div className="flex-1">
                <Label className="text-base font-medium">Community</Label>
                <p className="text-sm text-muted-foreground mt-1">
                  Allow tenants to access the community feature where they can interact with other
                  tenants. Requires Tenancies (Internal Modules).
                </p>
                {!tenanciesEnabled && (
                  <p className="text-xs text-muted-foreground mt-1">
                    Enable Tenancies in Internal Modules to turn Community on.
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  checked={communityPortalChecked}
                  onCheckedChange={onCommunityChange}
                  disabled={!tenanciesEnabled}
                  data-testid="toggle-community"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 border rounded-lg min-w-0">
              <div className="flex-1">
                <Label className="text-base font-medium">Comparison Reports</Label>
                <p className="text-sm text-muted-foreground mt-1">
                  Allow tenants to view and sign comparison reports for their properties
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  checked={tenantPortalComparisonEnabled}
                  onCheckedChange={onComparisonChange}
                  data-testid="toggle-comparison"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 border rounded-lg min-w-0">
              <div className="flex-1">
                <Label className="text-base font-medium">AI Chatbot</Label>
                <p className="text-sm text-muted-foreground mt-1">
                  Enable the AI chatbot assistant to help tenants with questions and maintenance issues
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  checked={tenantPortalChatbotEnabled}
                  onCheckedChange={onChatbotChange}
                  data-testid="toggle-chatbot"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 border rounded-lg min-w-0">
              <div className="flex-1">
                <Label className="text-base font-medium">Maintenance Requests</Label>
                <p className="text-sm text-muted-foreground mt-1">
                  Allow tenants to create and manage maintenance requests through the portal
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  checked={tenantPortalMaintenanceEnabled}
                  onCheckedChange={onMaintenanceChange}
                  data-testid="toggle-maintenance"
                />
              </div>
            </div>
          </div>

          <div className="border-t border-border pt-6 space-y-4">
            <div>
              <Label className="text-base font-medium">Check-In Approval Period</Label>
              <p className="text-sm text-muted-foreground mt-1 mb-3">
                Number of days tenants have to review and approve check-in inspections (default: 5 days)
              </p>
              <div className="flex items-center gap-3">
                <Input
                  type="number"
                  min={1}
                  max={30}
                  value={checkInApprovalPeriodDays}
                  onChange={(e) => onApprovalPeriodChange(parseInt(e.target.value) || 5)}
                  className="w-32"
                  data-testid="input-approval-period"
                />
                <span className="text-sm text-muted-foreground">days</span>
              </div>
            </div>
          </div>

          <div className="border-t border-border pt-6">
            <Button
              onClick={() => updateTenantPortalConfigMutation.mutate()}
              disabled={updateTenantPortalConfigMutation.isPending}
              data-testid="button-save-tenant-portal-config"
            >
              {updateTenantPortalConfigMutation.isPending ? "Saving..." : "Save Configuration"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// Compliance Documents Management Panel - Shows actual compliance documents (synced with Compliance page)
function ComplianceDocumentsPanel() {
  const { toast } = useToast();
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<ComplianceDocument | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadedFiles, setUploadedFiles] = useState<string[]>([]);
  const [documentToDelete, setDocumentToDelete] = useState<ComplianceDocument | null>(null);

  const { data: user } = useQuery<User>({
    queryKey: ["/api/auth/user"],
  });

  // Use the same API endpoint as Compliance page to ensure sync
  const { data: documents = [], isLoading } = useQuery<ComplianceDocument[]>({
    queryKey: ['/api/compliance'],
    enabled: !!user?.organizationId,
  });

  // Fetch custom document types for the dropdown
  const { data: customDocumentTypes = [] } = useQuery<ComplianceDocumentType[]>({
    queryKey: ['/api/compliance/document-types'],
    enabled: !!user?.organizationId,
  });

  // Default document types
  const DEFAULT_DOCUMENT_TYPES = [
    "Fire Safety Certificate",
    "Building Insurance",
    "Electrical Safety Certificate",
    "Gas Safety Certificate",
    "EPC Certificate",
    "HMO License",
    "Planning Permission",
    "Other",
  ];

  // Combine default and custom document types
  const allDocumentTypes = [
    ...DEFAULT_DOCUMENT_TYPES,
    ...customDocumentTypes.map(t => t.name).filter(name => !DEFAULT_DOCUMENT_TYPES.includes(name))
  ].sort();

  // Form for creating/editing compliance documents
  const uploadFormSchema = insertComplianceDocumentSchema.omit({
    organizationId: true,
    uploadedBy: true,
  }).extend({
    documentUrl: z.string().optional(),
    expiryDate: z.string().optional(),
  });

  type UploadFormValues = z.infer<typeof uploadFormSchema>;

  const form = useForm<UploadFormValues>({
    resolver: zodResolver(uploadFormSchema),
    defaultValues: {
      documentType: "",
      documentUrl: "",
      expiryDate: undefined,
    },
  });

  const editForm = useForm({
    resolver: zodResolver(z.object({
      documentType: z.string().min(1, "Please select a document type"),
      expiryDate: z.string().optional(),
    })),
    defaultValues: {
      documentType: "",
      expiryDate: undefined,
    },
  });

  const uploadMutation = useMutation({
    mutationFn: async (data: any) => {
      if (!user?.organizationId) throw new Error("User must belong to an organization");
      const payload: any = {
        ...data,
        organizationId: user.organizationId,
        uploadedBy: user.id,
      };
      if (payload.expiryDate) {
        payload.expiryDate = new Date(payload.expiryDate);
      }
      if (data.documentUrls && data.documentUrls.length > 0) {
        // Handle multiple files
        const results = [];
        for (const url of data.documentUrls) {
          const result = await apiRequest("POST", "/api/compliance", {
            ...payload,
            documentUrl: url,
          });
          results.push(await result.json());
        }
        return results;
      } else if (data.documentUrl) {
        const response = await apiRequest("POST", "/api/compliance", {
          ...payload,
          documentUrl: data.documentUrl,
        });
        return await response.json();
      }
      throw new Error("No document URL provided");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/compliance'] });
      queryClient.invalidateQueries({ queryKey: ['/api/compliance/expiring'] });
      toast({ title: "Document uploaded successfully" });
      setIsCreateDialogOpen(false);
      setUploadedFiles([]);
      form.reset();
    },
    onError: (error: any) => {
      toast({
        title: "Failed to upload document",
        description: error.message || "Please try again",
        variant: "destructive",
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const payload: any = { ...data };
      if (payload.expiryDate) {
        payload.expiryDate = new Date(payload.expiryDate);
      }
      return await apiRequest('PATCH', `/api/compliance/${id}`, payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/compliance'] });
      queryClient.invalidateQueries({ queryKey: ['/api/compliance/expiring'] });
      toast({ title: "Document updated successfully" });
      setEditingDoc(null);
      editForm.reset();
    },
    onError: (error: any) => {
      toast({
        title: "Failed to update document",
        description: error.message || "Please try again",
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/compliance/${id}`, {});
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/compliance'] });
      queryClient.invalidateQueries({ queryKey: ['/api/compliance/expiring'] });
      toast({ title: "Document deleted successfully" });
      setDocumentToDelete(null);
    },
    onError: (error: any) => {
      toast({
        title: "Failed to delete document",
        description: error.message || "Please try again",
        variant: "destructive",
      });
    },
  });

  const getStatusBadge = (doc: ComplianceDocument) => {
    if (!doc.expiryDate) {
      return <Badge variant="secondary">No Expiry</Badge>;
    }
    const expiryDate = new Date(doc.expiryDate.toString());
    const daysUntilExpiry = Math.ceil((expiryDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24));

    if (daysUntilExpiry < 0) {
      return <Badge variant="destructive">Expired</Badge>;
    } else if (daysUntilExpiry <= 30) {
      return <Badge variant="outline" className="border-[color:var(--brand-warning)]/40 text-[color:var(--brand-slate)]">Due Soon</Badge>;
    } else {
      return <Badge variant="outline" className="border-[color:var(--brand-success)]/30 text-[color:var(--brand-success)]">Current</Badge>;
    }
  };

  const handleEdit = (doc: ComplianceDocument) => {
    setEditingDoc(doc);
    editForm.reset({
      documentType: doc.documentType,
      expiryDate: doc.expiryDate ? new Date(doc.expiryDate.toString()).toISOString().split('T')[0] : undefined,
    });
  };

  const onEditSubmit = (data: any) => {
    if (editingDoc) {
      updateMutation.mutate({ id: editingDoc.id, data });
    }
  };

  const onSubmit = (data: UploadFormValues) => {
    if (!data.documentType) {
      toast({
        title: "Validation error",
        description: "Please select a document type",
        variant: "destructive",
      });
      return;
    }

    if (uploadedFiles.length === 0) {
      toast({
        title: "Validation error",
        description: "Please upload at least one document",
        variant: "destructive",
      });
      return;
    }

    uploadMutation.mutate({
      ...data,
      documentUrls: uploadedFiles,
    });
  };

  return (
    <>
    <Card className="surface-glass-panel shadow-card">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-2xl">Compliance Documents</CardTitle>
            <CardDescription className="mt-2">
              Manage compliance documents. Documents added here will also appear in the Compliance section, and vice versa.
            </CardDescription>
          </div>
          <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
            <DialogTrigger asChild>
              <Button className="gap-2">
                <Plus className="w-4 h-4" />
                Upload Document
              </Button>
            </DialogTrigger>
            <DialogContent className={cn(dialogContentBase, "max-w-2xl")}>
              <DialogHeader>
                <DialogTitle>Upload Compliance Document</DialogTitle>
                <DialogDescription>
                  Upload a new compliance document
                </DialogDescription>
              </DialogHeader>
              <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                  <FormField
                    control={form.control}
                    name="documentType"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Document Type</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select document type" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {allDocumentTypes.map((type) => (
                              <SelectItem key={type} value={type}>
                                {type}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="expiryDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Expiry Date (Optional)</FormLabel>
                        <FormControl>
                          <LocaleDateInput
                            value={field.value || ""}
                            onChange={(ymd) => field.onChange(ymd ?? "")}
                            onBlur={field.onBlur}
                            name={field.name}
                            ref={field.ref}
                            disablePast
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <div>
                    <Label>Upload File</Label>
                    <div className="mt-2">
                      <ObjectUploader
                        maxNumberOfFiles={1}
                        maxFileSize={10485760}
                        buttonVariant="outline"
                        onGetUploadParameters={async () => {
                          const response = await fetch("/api/upload/generate-upload-url", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            credentials: "include",
                          });
                          if (!response.ok) throw new Error("Failed to get upload URL");
                          const data = await response.json();
                          let uploadURL = data.uploadUrl;
                          if (uploadURL.startsWith('/')) {
                            uploadURL = `${window.location.origin}${uploadURL}`;
                          }
                          return { method: "PUT" as const, url: uploadURL };
                        }}
                        onComplete={(result) => {
                          if (result.successful && result.successful.length > 0) {
                            const fileUrl = result.successful[0].uploadURL || result.successful[0].meta?.extractedFileUrl;
                            if (fileUrl) {
                              setUploadedFiles([fileUrl]);
                            }
                          }
                        }}
                      >
                        <Upload className="w-4 h-4 mr-2" />
                        Choose File
                      </ObjectUploader>
                      {uploadedFiles.length > 0 && (
                        <p className="text-sm text-muted-foreground mt-2">
                          {uploadedFiles.length} file(s) ready to upload
                        </p>
                      )}
                    </div>
                  </div>
                  <DialogFooter>
                    <Button type="submit" disabled={uploadMutation.isPending || uploadedFiles.length === 0}>
                      {uploadMutation.isPending ? "Uploading..." : "Upload Document"}
                    </Button>
                  </DialogFooter>
                </form>
              </Form>
            </DialogContent>
          </Dialog>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="text-center py-12 text-muted-foreground">Loading...</div>
        ) : documents.length === 0 ? (
          <div className="text-center py-12">
            <FileText className="w-12 h-12 mx-auto mb-4 text-muted-foreground/50" />
            <p className="text-muted-foreground">No compliance documents yet.</p>
            <p className="text-sm text-muted-foreground mt-2">
              Upload your first compliance document to get started.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {documents.map((doc) => (
              <Card key={doc.id}>
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-2">
                        <h3 className="font-semibold">{doc.documentType}</h3>
                        {getStatusBadge(doc)}
                      </div>
                      {doc.expiryDate && (
                        <p className="text-sm text-muted-foreground">
                          Expires: {formatDate(new Date(doc.expiryDate.toString()), 'PPP')}
                        </p>
                      )}
                      {doc.createdAt && (
                        <p className="text-xs text-muted-foreground mt-1">
                          Uploaded: {formatDate(new Date(doc.createdAt.toString()), 'PPP')}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Dialog open={editingDoc?.id === doc.id} onOpenChange={(open) => !open && setEditingDoc(null)}>
                        <DialogTrigger asChild>
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-9 w-9"
                            onClick={() => handleEdit(doc)}
                          >
                            <Pencil className="w-4 h-4" />
                          </Button>
                        </DialogTrigger>
                        <DialogContent className={cn(dialogContentBase, "max-w-lg")}>
                          <DialogHeader>
                            <DialogTitle>Edit Document</DialogTitle>
                            <DialogDescription>
                              Update the document details
                            </DialogDescription>
                          </DialogHeader>
                          <Form {...editForm}>
                            <form onSubmit={editForm.handleSubmit(onEditSubmit)} className="space-y-4">
                              <FormField
                                control={editForm.control}
                                name="documentType"
                                render={({ field }) => (
                                  <FormItem>
                                    <FormLabel>Document Type</FormLabel>
                                    <Select onValueChange={field.onChange} value={field.value}>
                                      <FormControl>
                                        <SelectTrigger>
                                          <SelectValue placeholder="Select document type" />
                                        </SelectTrigger>
                                      </FormControl>
                                      <SelectContent>
                                        {allDocumentTypes.map((type) => (
                                          <SelectItem key={type} value={type}>
                                            {type}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                    <FormMessage />
                                  </FormItem>
                                )}
                              />
                              <FormField
                                control={editForm.control}
                                name="expiryDate"
                                render={({ field }) => (
                                  <FormItem>
                                    <FormLabel>Expiry Date (Optional)</FormLabel>
                                    <FormControl>
                                      <LocaleDateInput
                                        value={field.value || ""}
                                        onChange={(ymd) => field.onChange(ymd ?? "")}
                                        onBlur={field.onBlur}
                                        name={field.name}
                                        ref={field.ref}
                                        disablePast
                                      />
                                    </FormControl>
                                    <FormMessage />
                                  </FormItem>
                                )}
                              />
                              <DialogFooter>
                                <Button type="submit" disabled={updateMutation.isPending}>
                                  {updateMutation.isPending ? "Updating..." : "Update Document"}
                                </Button>
                              </DialogFooter>
                            </form>
                          </Form>
                        </DialogContent>
                      </Dialog>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-9 w-9"
                        asChild
                      >
                        <a href={`/api/compliance/${doc.id}/view`} target="_blank" rel="noopener noreferrer">
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-9 w-9 text-destructive hover:text-destructive"
                        onClick={() => setDocumentToDelete(doc)}
                        disabled={deleteMutation.isPending}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </CardContent>
    </Card>

    <DeleteConfirmDialog
      open={!!documentToDelete}
      onOpenChange={(open) => {
        if (!open) setDocumentToDelete(null);
      }}
      title="Delete document?"
      description="This cannot be undone. You are about to delete"
      itemName={documentToDelete?.documentType}
      isPending={deleteMutation.isPending}
      onConfirm={() => {
        if (documentToDelete) deleteMutation.mutate(documentToDelete.id);
      }}
    />
    </>
  );
}

function LateRentNotificationSettings() {
  const { toast } = useToast();
  const { data: settings, isLoading } = useQuery<any>({
    queryKey: ["/api/organization/rent-settings"],
  });

  const [form, setForm] = useState({
    enabled: false,
    daysBeforeDue1: 10,
    daysBeforeDue2: 5,
    daysBeforeDue3: 2,
    reminder1Subject: "",
    reminder1Body: "",
    reminder2Subject: "",
    reminder2Body: "",
    reminder3Subject: "",
    reminder3Body: "",
    overdueSubject: "",
    overdueBody: "",
  });

  useEffect(() => {
    if (settings) {
      setForm({
        enabled: !!settings.enabled,
        daysBeforeDue1: settings.daysBeforeDue1 ?? 10,
        daysBeforeDue2: settings.daysBeforeDue2 ?? 5,
        daysBeforeDue3: settings.daysBeforeDue3 ?? 2,
        reminder1Subject: settings.reminder1Subject || "",
        reminder1Body: settings.reminder1Body || "",
        reminder2Subject: settings.reminder2Subject || "",
        reminder2Body: settings.reminder2Body || "",
        reminder3Subject: settings.reminder3Subject || "",
        reminder3Body: settings.reminder3Body || "",
        overdueSubject: settings.overdueSubject || "",
        overdueBody: settings.overdueBody || "",
      });
    }
  }, [settings]);

  const saveMutation = useMutation({
    mutationFn: async () => apiRequest("PATCH", "/api/organization/rent-settings", form),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/organization/rent-settings"] });
      toast({ title: "Late rent settings saved" });
    },
    onError: (e: Error) => toast({ variant: "destructive", title: "Error", description: e.message }),
  });

  if (isLoading) {
    return <p className="text-sm text-muted-foreground">Loading...</p>;
  }

  return (
    <Card className="surface-glass-panel shadow-card">
      <CardHeader>
        <CardTitle className="text-2xl">Late Rent Notification</CardTitle>
        <CardDescription className="mt-2">
          Configure up to three reminders before rent is due, plus an overdue template used for automated
          every-other-day notices and manual Send Reminder. Variables: {"{tenant_name}"}, {"{property_name}"},
          {"{amount}"}, {"{amount_outstanding}"}, {"{due_date}"}, {"{period}"}, {"{days_overdue}"},
          {"{days_until_due}"}, {"{organization_name}"}.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 border rounded-lg min-w-0">
          <div>
            <Label className="text-base font-medium">Enable automated rent reminders</Label>
            <p className="text-sm text-muted-foreground mt-1">
              When enabled, the system emails tenants on the configured pre-due days and every other day after due until collected.
            </p>
          </div>
          <Switch
            checked={form.enabled}
            onCheckedChange={(v) => setForm((f) => ({ ...f, enabled: v }))}
            data-testid="toggle-rent-reminders"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <Label>Reminder 1 � days before due</Label>
            <Input
              type="number"
              min={0}
              value={form.daysBeforeDue1}
              onChange={(e) => setForm((f) => ({ ...f, daysBeforeDue1: Number(e.target.value) }))}
            />
          </div>
          <div>
            <Label>Reminder 2 � days before due</Label>
            <Input
              type="number"
              min={0}
              value={form.daysBeforeDue2}
              onChange={(e) => setForm((f) => ({ ...f, daysBeforeDue2: Number(e.target.value) }))}
            />
          </div>
          <div>
            <Label>Reminder 3 � days before due</Label>
            <Input
              type="number"
              min={0}
              value={form.daysBeforeDue3}
              onChange={(e) => setForm((f) => ({ ...f, daysBeforeDue3: Number(e.target.value) }))}
            />
          </div>
        </div>

        {(
          [
            ["reminder1Subject", "reminder1Body", "Reminder 1 template"],
            ["reminder2Subject", "reminder2Body", "Reminder 2 template"],
            ["reminder3Subject", "reminder3Body", "Reminder 3 template"],
            ["overdueSubject", "overdueBody", "Overdue template"],
          ] as const
        ).map(([subKey, bodyKey, label]) => (
          <div key={subKey} className="space-y-2 border rounded-lg p-4">
            <Label className="font-medium">{label}</Label>
            <Input
              placeholder="Subject"
              value={(form as any)[subKey]}
              onChange={(e) => setForm((f) => ({ ...f, [subKey]: e.target.value }))}
            />
            <Textarea
              placeholder="Body"
              rows={4}
              value={(form as any)[bodyKey]}
              onChange={(e) => setForm((f) => ({ ...f, [bodyKey]: e.target.value }))}
            />
          </div>
        ))}

        <div className="flex justify-end">
          <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} data-testid="button-save-rent-settings">
            {saveMutation.isPending ? "Saving..." : "Save settings"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

const SMS_TEMPLATE_FIELDS = [
  {
    key: "rentPreDue1Body" as const,
    label: "Rent reminder 1 (pre-due)",
    placeholders: "{tenant_name}, {property_name}, {amount}, {amount_outstanding}, {due_date}, {period}, {days_until_due}, {organization_name}",
    testEvent: "rent_pre_due_1",
  },
  {
    key: "rentPreDue2Body" as const,
    label: "Rent reminder 2 (pre-due)",
    placeholders: "{tenant_name}, {property_name}, {amount}, {amount_outstanding}, {due_date}, {period}, {days_until_due}, {organization_name}",
    testEvent: "rent_pre_due_2",
  },
  {
    key: "rentPreDue3Body" as const,
    label: "Rent reminder 3 (pre-due)",
    placeholders: "{tenant_name}, {property_name}, {amount}, {amount_outstanding}, {due_date}, {period}, {days_until_due}, {organization_name}",
    testEvent: "rent_pre_due_3",
  },
  {
    key: "rentOverdueBody" as const,
    label: "Rent overdue / Send Reminder",
    placeholders: "{tenant_name}, {property_name}, {amount}, {amount_outstanding}, {due_date}, {period}, {days_overdue}, {organization_name}",
    testEvent: "rent_overdue",
  },
  {
    key: "comparisonReportBody" as const,
    label: "Comparison report available",
    placeholders: "{tenant_name}, {property_name}, {organization_name}, {portal_link}",
    testEvent: "comparison_report",
  },
  {
    key: "checkInInspectionBody" as const,
    label: "Check-in inspection review",
    placeholders: "{tenant_name}, {property_name}, {organization_name}, {inspection_type}, {portal_link}",
    testEvent: "check_in_inspection",
  },
  {
    key: "checkOutInspectionBody" as const,
    label: "Check-out inspection review",
    placeholders: "{tenant_name}, {property_name}, {organization_name}, {inspection_type}, {portal_link}",
    testEvent: "check_out_inspection",
  },
] as const;

function TenantSmsNotificationSettings() {
  const { toast } = useToast();
  const { data: templates, isLoading } = useQuery<any>({
    queryKey: ["/api/organization/sms-templates"],
  });

  const [form, setForm] = useState({
    rentPreDue1Body: "",
    rentPreDue2Body: "",
    rentPreDue3Body: "",
    rentOverdueBody: "",
    comparisonReportBody: "",
    checkInInspectionBody: "",
    checkOutInspectionBody: "",
  });
  const [testPhone, setTestPhone] = useState("");
  const [testEventType, setTestEventType] = useState("rent_overdue");

  useEffect(() => {
    if (templates) {
      setForm({
        rentPreDue1Body: templates.rentPreDue1Body || templates.defaults?.rentPreDue1Body || "",
        rentPreDue2Body: templates.rentPreDue2Body || templates.defaults?.rentPreDue2Body || "",
        rentPreDue3Body: templates.rentPreDue3Body || templates.defaults?.rentPreDue3Body || "",
        rentOverdueBody: templates.rentOverdueBody || templates.defaults?.rentOverdueBody || "",
        comparisonReportBody:
          templates.comparisonReportBody || templates.defaults?.comparisonReportBody || "",
        checkInInspectionBody:
          templates.checkInInspectionBody || templates.defaults?.checkInInspectionBody || "",
        checkOutInspectionBody:
          templates.checkOutInspectionBody || templates.defaults?.checkOutInspectionBody || "",
      });
    }
  }, [templates]);

  const saveMutation = useMutation({
    mutationFn: async () => apiRequest("PATCH", "/api/organization/sms-templates", form),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/organization/sms-templates"] });
      toast({ title: "SMS templates saved" });
    },
    onError: (e: Error) => toast({ variant: "destructive", title: "Error", description: e.message }),
  });

  const testMutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/organization/sms-templates/test", {
        eventType: testEventType,
        phone: testPhone,
      }),
    onSuccess: () => toast({ title: "Test SMS sent" }),
    onError: (e: Error) => toast({ variant: "destructive", title: "Test SMS failed", description: e.message }),
  });

  if (isLoading) {
    return <p className="text-sm text-muted-foreground">Loading...</p>;
  }

  return (
    <Card className="surface-glass-panel shadow-card">
      <CardHeader>
        <CardTitle className="text-2xl">Tenant SMS Notifications</CardTitle>
        <CardDescription className="mt-2">
          SMS templates sent via TextMagic in addition to existing email and dashboard notifications.
          Use the same {"{placeholder}"} syntax as rent emails. Long messages are sent as multi-part SMS
          (not truncated). Tenancy End / Lease End SMS is not available yet.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          <p className="font-medium text-foreground mb-1">Email templates</p>
          <p>
            Rent email templates remain under Late Rent Notification. This section configures SMS
            bodies only (sent in addition to email / dashboard notifications).
          </p>
        </div>

        {SMS_TEMPLATE_FIELDS.map((field) => {
          const value = form[field.key];
          const len = value.length;
          const segments = len === 0 ? 0 : Math.ceil(len / 160);
          return (
            <div key={field.key} className="space-y-2 border rounded-lg p-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <Label className="font-medium">{field.label}</Label>
                <span className={cn("text-xs", len > 160 ? "text-amber-600" : "text-muted-foreground")}>
                  {len} characters{segments > 1 ? ` · ~${segments} SMS segments` : ""}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">Placeholders: {field.placeholders}</p>
              <Textarea
                rows={3}
                value={value}
                onChange={(e) => setForm((f) => ({ ...f, [field.key]: e.target.value }))}
                data-testid={`sms-template-${field.key}`}
              />
            </div>
          );
        })}

        <div className="space-y-3 border rounded-lg p-4">
          <Label className="font-medium">Send test SMS</Label>
          <p className="text-xs text-muted-foreground">
            Owner only. Sends a [TEST] message using the selected template. Requires TextMagic to be enabled
            on the server.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">Template</Label>
              <Select value={testEventType} onValueChange={setTestEventType}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SMS_TEMPLATE_FIELDS.map((f) => (
                    <SelectItem key={f.testEvent} value={f.testEvent}>
                      {f.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Phone</Label>
              <PhoneInput
                value={testPhone}
                onChange={setTestPhone}
                placeholder="7123456789"
                data-testid="input-sms-test-phone"
              />
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={testMutation.isPending || !testPhone.trim()}
            onClick={() => testMutation.mutate()}
            data-testid="button-send-test-sms"
          >
            {testMutation.isPending ? "Sending..." : "Send test SMS"}
          </Button>
        </div>

        <div className="flex justify-end">
          <Button
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending}
            data-testid="button-save-sms-templates"
          >
            {saveMutation.isPending ? "Saving..." : "Save SMS templates"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
