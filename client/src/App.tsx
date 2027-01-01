import { PageHeader } from "@/components/PageHeader";
import { Switch, Route, Redirect, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { ImagePreviewProvider } from "@/components/ImagePreview";
import { EntitlementLockHost } from "@/components/EntitlementLockHost";
import { UnsentWork } from "@/components/UnsentWork";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { TenantSidebar } from "@/components/tenant-sidebar";
import { TenantLoading } from "@/components/tenant/tenantUi";
import { useAuth } from "@/hooks/useAuth";
import NotFound from "@/pages/not-found";
import Auth from "@/pages/Auth";
import ForgotPassword from "@/pages/ForgotPassword";
import ResetPassword from "@/pages/ResetPassword";
import Dashboard from "@/pages/Dashboard";
import Properties from "@/pages/Properties";
import PropertyDetail from "@/pages/PropertyDetail";
import Credits from "@/pages/Credits";
import Billing from "@/pages/Billing";
import Profile from "@/pages/Profile";
import Marketplace from "@/pages/Marketplace";
import Inspections from "@/pages/Inspections";
import InspectionDetail from "@/pages/InspectionDetail";
import Compliance from "@/pages/Compliance";
import Maintenance from "@/pages/Maintenance";
import WorkOrderQuotation from "@/pages/WorkOrderQuotation";
import WorkOrderQuotationNew from "@/pages/WorkOrderQuotationNew";
import WorkOrderInvoiceNew from "@/pages/WorkOrderInvoiceNew";
import WorkOrderInvoice from "@/pages/WorkOrderInvoice";
import MaintenanceFinance from "@/pages/MaintenanceFinance";
import WorkOrderDetailPage from "@/pages/WorkOrderDetailPage";
import MaintenanceFeedback from "@/pages/MaintenanceFeedback";
import MaintenanceJobFeedbackPublic from "@/pages/MaintenanceJobFeedbackPublic";
import PublicQuote from "@/pages/PublicQuote";
import PublicInvoice from "@/pages/PublicInvoice";
import PublicWorkOrderAccept from "@/pages/PublicWorkOrderAccept";
import Analytics from "@/pages/Analytics";
import Reports from "@/pages/Reports";
import InspectionsReport from "@/pages/InspectionsReport";
import BlocksReport from "@/pages/BlocksReport";
import PropertiesReport from "@/pages/PropertiesReport";
import TenantsReport from "@/pages/TenantsReport";
import InventoryReport from "@/pages/InventoryReport";
import ComplianceReport from "@/pages/ComplianceReport";
import PortfolioReport from "@/pages/PortfolioReport";
import PropertyHistoryReport from "@/pages/PropertyHistoryReport";
import ComparisonReports from "@/pages/ComparisonReports";
import ComparisonReportDetail from "@/pages/ComparisonReportDetail";
import OrganizationSetup from "@/pages/OrganizationSetup";
import Team from "@/pages/Team";
import Blocks from "@/pages/Blocks";
import BlockDetail from "@/pages/BlockDetail";
import BlockTenants from "@/pages/BlockTenants";
import Settings from "@/pages/Settings";
import AssetInventory from "@/pages/AssetInventory";
import AssetInventoryFormPage from "@/pages/AssetInventoryFormPage";
import AssetQrPrintPage from "@/pages/AssetQrPrintPage";
import PropertyFormPage from "@/pages/PropertyFormPage";
import BlockFormPage from "@/pages/BlockFormPage";
import BlockManagementOverview from "@/pages/block-management/BlockManagementOverview";
import BlockManagementHub from "@/pages/block-management/BlockManagementHub";
import MobilisationPage from "@/pages/block-management/MobilisationPage";
import PeopleDirectoryPage from "@/pages/block-management/PeopleDirectoryPage";
import StakeholderProfilePage from "@/pages/block-management/StakeholderProfilePage";
import PpmPage from "@/pages/block-management/PpmPage";
import MaintenanceBoardPage from "@/pages/block-management/MaintenanceBoardPage";
import ProjectsPage from "@/pages/block-management/ProjectsPage";
import ProjectDetailPage from "@/pages/block-management/ProjectDetailPage";
import LegalPage from "@/pages/block-management/LegalPage";
import LegalCaseDetailPage from "@/pages/block-management/LegalCaseDetailPage";
import LeaseDetailPage from "@/pages/block-management/LeaseDetailPage";
import RiskPage from "@/pages/block-management/RiskPage";
import RiskRecordDetailPage from "@/pages/block-management/RiskRecordDetailPage";
import DocumentsPage from "@/pages/block-management/DocumentsPage";
import DocumentDetailPage from "@/pages/block-management/DocumentDetailPage";
import PacksPage from "@/pages/block-management/PacksPage";
import ReportDetailPage from "@/pages/block-management/ReportDetailPage";
import FinancePage from "@/pages/block-management/FinancePage";
import CompliancePage from "@/pages/block-management/CompliancePage";
import InspectionFormPage from "@/pages/InspectionFormPage";
import ComparisonFormPage from "@/pages/ComparisonFormPage";
import MaintenanceFormPage from "@/pages/MaintenanceFormPage";
import ContactFormPage from "@/pages/ContactFormPage";
import TeamMemberFormPage from "@/pages/TeamMemberFormPage";
import TenantFormPage from "@/pages/TenantFormPage";
import ComplianceFormPage from "@/pages/ComplianceFormPage";
import CommunityDiscussionFormPage from "@/pages/CommunityDiscussionFormPage";
import InspectionTemplates from "@/pages/InspectionTemplates";
import TemplateFormPage from "@/pages/TemplateFormPage";
import CompletionChecklistFormPage from "@/pages/CompletionChecklistFormPage";
import InspectionCapture from "@/pages/InspectionCapture";
import InspectionReview from "@/pages/InspectionReview";
import InspectionReport from "@/pages/InspectionReport";
import Contacts from "@/pages/Contacts";
import PropertyTenants from "@/pages/PropertyTenants";
import TenantDetail from "@/pages/TenantDetail";
import TenantEditFormPage from "@/pages/TenantEditFormPage";
import AdminLogin from "@/pages/AdminLogin";
import AdminDashboard from "@/pages/AdminDashboard";
import AdminCreditRequests from "@/pages/AdminCreditRequests";
import AdminTeam from "@/pages/AdminTeam";
import AdminUnitPricing from "@/pages/AdminUnitPricing";
import AdminBillingPricing from "@/pages/AdminBillingPricing";
import AdminBillingOperations from "@/pages/admin/AdminBillingOperations";
import AdminEnterprise from "@/pages/admin/AdminEnterprise";
import AdminPartnerProgramme from "@/pages/admin/partner-programme/AdminPartnerProgramme";
import PartnerProgrammePortal from "@/pages/PartnerProgrammePortal";
import { PartnerReferralCapture } from "@/components/PartnerReferralCapture";
import AdminInspectionTemplates from "@/pages/AdminInspectionTemplates";
import Pricing from "@/pages/Pricing";
import KnowledgeBase from "@/pages/KnowledgeBase";
import { AdminPageWrapper } from "@/components/admin-page-wrapper";
import { ExtensiveInspectionManagement, QuotationsManagement, ModuleManagement } from "@/pages/EcoAdminComponents";
import TenantLogin from "@/pages/TenantLogin";
import TenantHome from "@/pages/TenantHome";
import TenantLogRequest from "@/pages/TenantLogRequest";
import TenantRequests from "@/pages/TenantRequests";
import TenantComparisonReports from "@/pages/TenantComparisonReports";
import TenantComparisonReportDetail from "@/pages/TenantComparisonReportDetail";
import TenantCheckInReview from "@/pages/TenantCheckInReview";
import TenantInspections from "@/pages/TenantInspections";
import TenantCommunity from "@/pages/TenantCommunity";
import TenantProfile from "@/pages/TenantProfile";
import MessagesPage from "@/features/messaging/MessagesPage";
import CommunityModeration from "@/pages/CommunityModeration";
import MyFeedback from "@/pages/MyFeedback";
import FeedbackPage from "@/pages/Feedback";
import FeedbackDetailPage from "@/pages/FeedbackDetail";
import AdminFeedbackInbox from "@/pages/admin/AdminFeedbackInbox";
import AdminFeedbackDetail from "@/pages/admin/AdminFeedbackDetail";
import AdminFeatureRequests from "@/pages/admin/AdminFeatureRequests";
import AdminFeedbackTeam from "@/pages/admin/AdminFeedbackTeam";
import BulkImport from "@/pages/BulkImport";
import HmoDashboard from "@/pages/HmoDashboard";
import HmoRulesReview from "@/pages/HmoRulesReview";
import CommunicationsInbox from "@/pages/communications/CommunicationsInbox";
import CaseWorkspace from "@/pages/communications/CaseWorkspace";
import CommunicationsAnalytics from "@/pages/communications/CommunicationsAnalytics";
import CommunicationsSettings from "@/pages/communications/CommunicationsSettings";
import NewCase from "@/pages/communications/NewCase";
import TenantCaseDetail from "@/pages/communications/TenantCaseDetail";
import TenantNewRequest from "@/pages/communications/TenantNewRequest";
import RentManagement from "@/pages/rent/RentManagement";
import TenantMyRent from "@/pages/rent/TenantMyRent";
import { Blocks as BlocksIcon, ClipboardList, FileText, Loader2 } from "lucide-react";
import { UserProfileMenu } from "@/components/UserProfileMenu";
import { AppBreadcrumbs } from "@/navigation";
import { HeaderNotifications } from "@/components/workspace/HeaderNotifications";
import { HeaderMessagingButton } from "@/features/messaging/HeaderMessagingButton";
import { MessagingDockHost } from "@/features/messaging/MessagingDockHost";
import { TenantProfileMenu } from "@/components/TenantProfileMenu";
import { AIChatbot } from "@/components/AIChatbot";
import { IvyChatbot } from "@/components/IvyChatbot";
import IvyWorkspace from "@/pages/ivy/IvyWorkspace";
import IvyDecisions from "@/pages/ivy/IvyDecisions";
import IvyActivity from "@/pages/ivy/IvyActivity";
import IvyReports from "@/pages/ivy/IvyReports";
import IvyWatch from "@/pages/ivy/IvyWatch";
import { LocaleProvider } from "@/contexts/LocaleContext";
import { Onboarding } from "@/components/Onboarding";
import { useState, useEffect, useLayoutEffect } from "react";
import { useNotifications } from "@/hooks/useNotifications";
import { NotificationPopup } from "@/components/NotificationPopup";
import StockOverviewPage from "@/pages/block-management/inventory/StockOverviewPage";
import StockItemPage from "@/pages/block-management/inventory/StockItemPage";
import { StorePage, StoresPage } from "@/pages/block-management/inventory/StoresPage";
import MovementsPage from "@/pages/block-management/inventory/MovementsPage";
import ReplenishmentPage from "@/pages/block-management/inventory/ReplenishmentPage";
import StocktakesPage from "@/pages/block-management/inventory/StocktakesPage";
import StockReportsPage from "@/pages/block-management/inventory/ReportsPage";
import StockSetupPage from "@/pages/block-management/inventory/SetupPage";
import ScanPage from "@/pages/block-management/inventory/ScanPage";
import { CompanyModuleRoute } from "@/components/CompanyModuleRoute";
import { isCompanyModuleEnabled } from "@shared/companyModules";

// Redirect field roles (clerk / contractor) away from owner-only areas
function FieldRoleRedirect({ to }: { to: string }) {
  const [, setLocation] = useLocation();
  useEffect(() => {
    setLocation(to);
  }, [to, setLocation]);
  return null;
}

function isFieldStaffRole(role: string | undefined): boolean {
  return role === "clerk" || role === "contractor";
}

function isMaintenanceAdminRole(role: string | undefined): boolean {
  return role === "maintenance_admin";
}

function AppContent() {
  // Always call hooks at the top level
  const { isAuthenticated, user, logoutMutation, isLoading } = useAuth();
  const [location, setLocation] = useLocation();
  const [showOnboarding, setShowOnboarding] = useState(false);

  // Fetch organization for tenant portal settings - must be called unconditionally
  const { data: tenantOrganization, isPending: tenantOrganizationPending } = useQuery<any>({
    queryKey: ["/api/organizations", user?.organizationId],
    enabled: !!(user?.role === "tenant" && user?.organizationId),
  });

  // List of public routes that don't require authentication
  const publicRoutes = [
    "/",
    "/auth",
    "/register",
    "/forgot-password",
    "/reset-password",
    "/admin/login",
    "/admin/forgot-password",
    "/admin/reset-password",
    "/admin/dashboard",
    "/admin/team",
    "/admin/knowledge-base",
    "/admin/extensive",
    "/admin/modules",
    "/admin/unit-pricing",
    "/admin/quotations",
    "/admin/credit-requests",
    "/admin/billing-pricing",
    "/admin/billing-operations",
    "/admin/enterprise",
    "/admin/partner-programme",
    "/admin/templates",
    "/admin/feedback",
    "/tenant/login",
    "/public/quotes",
    "/public/invoices",
    "/public/work-orders",
    "/maintenance-feedback",
    "/pricing",
  ];

  // Check if current route is a protected route
  const isProtectedRoute = !publicRoutes.some(route => {
    if (route === "/") {
      return location === "/";
    }
    return location.startsWith(route);
  });

  // Redirect unauthorized users trying to access protected routes
  // Use useLayoutEffect + window.location.href for immediate hard redirect before paint
  // This prevents any blank page from showing
  useLayoutEffect(() => {
    if (!isLoading && !isAuthenticated && isProtectedRoute) {
      // Preserve the return URL so we can redirect back after login
      const returnUrl = encodeURIComponent(location);
      window.location.href = `/auth?returnUrl=${returnUrl}`;
    }
  }, [isLoading, isAuthenticated, isProtectedRoute, location]);

  // Check if user needs to see onboarding (first-time login)
  // Only show onboarding for owner/operator role
  // NOTE: This hook must be called before any early returns to follow Rules of Hooks
  useEffect(() => {
    if (user && user.organizationId && !user.onboardingCompleted && user.role === "owner") {
      setShowOnboarding(true);
    } else {
      setShowOnboarding(false);
    }
  }, [user]);

  // Redirect admin users without organizationId to admin dashboard
  // This must be at the top level to follow Rules of Hooks
  // Only redirect if not already on an admin route to prevent loops
  useLayoutEffect(() => {
    if (user && !user.organizationId && (user.role === "admin" || (user as any).isAdmin)) {
      // Only redirect if not already on an admin route
      if (!location.startsWith("/admin/")) {
        window.location.href = "/admin/dashboard";
      }
    }
  }, [user, location]);

  // Redirect admin users to admin dashboard if they're not on an admin route
  // This must be at the top level to follow Rules of Hooks
  useLayoutEffect(() => {
    if (user && (user.role === "admin" || (user as any).isAdmin) && !location.startsWith("/admin/")) {
      window.location.href = "/admin/dashboard";
    }
  }, [user, location]);

  // Check if user is admin (even if not authenticated via regular auth)
  // This handles the case where admin logs in via /api/admin/login
  const isAdminUser = user && (user.role === "admin" || (user as any).isAdmin);

  // If admin user, show admin routes (they have their own auth system)
  if (isAdminUser) {
    return (
      <TooltipProvider>
        <Switch>
          <Route path="/admin/login" component={AdminLogin} />
          <Route path="/admin/forgot-password">
            {() => <ForgotPassword portal="admin" />}
          </Route>
          <Route path="/admin/reset-password">
            {() => <ResetPassword portal="admin" />}
          </Route>
          <Route path="/admin/dashboard">
            {() => (
              <AdminPageWrapper>
                <AdminDashboard />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/team">
            {() => (
              <AdminPageWrapper>
                <AdminTeam />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/knowledge-base">
            {() => (
              <AdminPageWrapper>
                <KnowledgeBase />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/tiers">
            {() => {
              window.location.replace("/admin/dashboard");
              return null;
            }}
          </Route>
          <Route path="/admin/addon-packs">
            {() => {
              window.location.replace("/admin/dashboard");
              return null;
            }}
          </Route>
          <Route path="/admin/extensive">
            {() => (
              <AdminPageWrapper>
                <div className="container mx-auto max-w-7xl min-w-0 p-4 md:p-6">
                  <PageHeader icon={ClipboardList} title="Extensive Inspections" description="Manage extensive inspection types and pricing" className="mb-6" />
                  <ExtensiveInspectionManagement />
                </div>
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/modules">
            {() => (
              <AdminPageWrapper>
                <div className="container mx-auto max-w-7xl min-w-0 p-4 md:p-6">
                  <PageHeader icon={BlocksIcon} title="Modules" description="Manage modules" className="mb-6" />
                  <ModuleManagement />
                </div>
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/templates">
            {() => (
              <AdminPageWrapper>
                <AdminInspectionTemplates />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/unit-pricing">
            {() => (
              <AdminPageWrapper>
                <AdminUnitPricing />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/billing-pricing">
            {() => (
              <AdminPageWrapper>
                <AdminBillingPricing />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/billing-operations">
            {() => (
              <AdminPageWrapper>
                <AdminBillingOperations />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/enterprise">
            {() => (
              <AdminPageWrapper>
                <AdminEnterprise />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/partner-programme">
            {() => (
              <AdminPageWrapper>
                <AdminPartnerProgramme />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/credit-requests">
            {() => (
              <AdminPageWrapper>
                <AdminCreditRequests />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/quotations">
            {() => (
              <AdminPageWrapper>
                <div className="container mx-auto max-w-7xl min-w-0 p-4 md:p-6">
                  <PageHeader icon={FileText} title="Quotations" description="Manage quotation requests and quotes" className="mb-6" />
                  <QuotationsManagement />
                </div>
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/feedback/feature-requests">
            {() => (
              <AdminPageWrapper>
                <AdminFeatureRequests />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/feedback/team">
            {() => (
              <AdminPageWrapper>
                <AdminFeedbackTeam />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/feedback/:id">
            {() => (
              <AdminPageWrapper>
                <AdminFeedbackDetail />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/feedback">
            {() => (
              <AdminPageWrapper>
                <AdminFeedbackInbox />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="*">
            {() => (
              <div className="app-canvas flex items-center justify-center h-screen">
                <Loader2 className="w-8 h-8 animate-spin text-primary" />
              </div>
            )}
          </Route>
        </Switch>
        <Toaster />
      </TooltipProvider>
    );
  }

  // If unauthorized and trying to access protected route, show loading while redirecting
  if (!isLoading && !isAuthenticated && isProtectedRoute) {
    return (
      <div className="app-canvas flex items-center justify-center h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const style = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "3rem",
  };
  const tenantStyle = {
    "--sidebar-width": "14rem",
    "--sidebar-width-icon": "3.5rem",
  };

  // Not authenticated - show public routes (including admin and tenant routes)
  if (!isAuthenticated && !isLoading) {
    return (
      <TooltipProvider>
        <Switch>
          <Route path="/" component={Auth} />
          <Route path="/auth" component={Auth} />
          <Route path="/register" component={Auth} />
          <Route path="/reset-password">
            {() => <ResetPassword portal="user" />}
          </Route>
          <Route path="/admin/login" component={AdminLogin} />
          <Route path="/admin/forgot-password">
            {() => <ForgotPassword portal="admin" />}
          </Route>
          <Route path="/admin/reset-password">
            {() => <ResetPassword portal="admin" />}
          </Route>
          <Route path="/admin/dashboard">
            {() => (
              <AdminPageWrapper>
                <AdminDashboard />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/team">
            {() => (
              <AdminPageWrapper>
                <AdminTeam />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/knowledge-base">
            {() => (
              <AdminPageWrapper>
                <KnowledgeBase />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/tiers">
            {() => {
              window.location.replace("/admin/dashboard");
              return null;
            }}
          </Route>
          <Route path="/admin/addon-packs">
            {() => {
              window.location.replace("/admin/dashboard");
              return null;
            }}
          </Route>
          <Route path="/admin/extensive">
            {() => (
              <AdminPageWrapper>
                <div className="container mx-auto max-w-7xl min-w-0 p-4 md:p-6">
                  <PageHeader icon={ClipboardList} title="Extensive Inspections" description="Manage extensive inspection types and pricing" className="mb-6" />
                  <ExtensiveInspectionManagement />
                </div>
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/modules">
            {() => (
              <AdminPageWrapper>
                <div className="container mx-auto max-w-7xl min-w-0 p-4 md:p-6">
                  <PageHeader icon={BlocksIcon} title="Modules" description="Manage modules" className="mb-6" />
                  <ModuleManagement />
                </div>
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/templates">
            {() => (
              <AdminPageWrapper>
                <AdminInspectionTemplates />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/unit-pricing">
            {() => (
              <AdminPageWrapper>
                <AdminUnitPricing />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/billing-pricing">
            {() => (
              <AdminPageWrapper>
                <AdminBillingPricing />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/billing-operations">
            {() => (
              <AdminPageWrapper>
                <AdminBillingOperations />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/enterprise">
            {() => (
              <AdminPageWrapper>
                <AdminEnterprise />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/partner-programme">
            {() => (
              <AdminPageWrapper>
                <AdminPartnerProgramme />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/credit-requests">
            {() => (
              <AdminPageWrapper>
                <AdminCreditRequests />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/quotations">
            {() => (
              <AdminPageWrapper>
                <div className="container mx-auto max-w-7xl min-w-0 p-4 md:p-6">
                  <PageHeader icon={FileText} title="Quotations" description="Manage quotation requests and quotes" className="mb-6" />
                  <QuotationsManagement />
                </div>
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/feedback/feature-requests">
            {() => (
              <AdminPageWrapper>
                <AdminFeatureRequests />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/feedback/team">
            {() => (
              <AdminPageWrapper>
                <AdminFeedbackTeam />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/feedback/:id">
            {() => (
              <AdminPageWrapper>
                <AdminFeedbackDetail />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/admin/feedback">
            {() => (
              <AdminPageWrapper>
                <AdminFeedbackInbox />
              </AdminPageWrapper>
            )}
          </Route>
          <Route path="/pricing">
            {() => (
              <div className="app-canvas min-h-screen">
                <Pricing />
              </div>
            )}
          </Route>
          <Route path="/public/quotes/:token" component={PublicQuote} />
          <Route path="/public/invoices/:token" component={PublicInvoice} />
          <Route path="/public/work-orders/accept/:token" component={PublicWorkOrderAccept} />
          <Route path="/maintenance-feedback/:token" component={MaintenanceJobFeedbackPublic} />
          <Route path="/tenant/login" component={TenantLogin} />
          <Route>
            {() => (
              <div className="[&>div]:min-h-screen">
                <NotFound />
              </div>
            )}
          </Route>
        </Switch>
        <Toaster />
      </TooltipProvider>
    );
  }

  // Show loading while checking authentication status
  if (isLoading) {
    return (
      <div className="app-canvas flex items-center justify-center h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  // Tenant role - show tenant portal with sidebar
  // Check this BEFORE organization check since tenants may not have organizationId
  if (user && user.role === "tenant") {
    const tenantModulesReady = !user.organizationId || !tenantOrganizationPending;
    const showChatbot = tenantOrganization?.tenantPortalChatbotEnabled ?? true;
    const showMaintenance =
      (tenantOrganization?.tenantPortalMaintenanceEnabled ?? true) &&
      isCompanyModuleEnabled(tenantOrganization, "maintenance");
    const showCommunications = isCompanyModuleEnabled(
      tenantOrganization,
      "communications",
    );
    const showRequests = showMaintenance || showCommunications;
    const showComparison = tenantOrganization?.tenantPortalComparisonEnabled ?? true;
    const showCommunity =
      (tenantOrganization?.tenantPortalCommunityEnabled ?? true) &&
      isCompanyModuleEnabled(tenantOrganization, "tenancies");

    return (
      <TooltipProvider>
        <SidebarProvider style={tenantStyle as React.CSSProperties}>
          <div className="tenant-shell flex h-screen w-full min-w-0 bg-background">
            <TenantSidebar />
            <div className="flex flex-col flex-1 min-w-0">
              <header className="tenant-topbar flex items-center gap-2 shrink-0 min-w-0">
                <SidebarTrigger data-testid="button-sidebar-toggle" className="shrink-0" />
                <AppBreadcrumbs />
                <div className="flex-1 min-w-0" />
                <div className="tenant-icon-btn inline-flex items-center justify-center">
                  <HeaderMessagingButton />
                </div>
                <div className="tenant-icon-btn tenant-bell inline-flex items-center justify-center">
                  <HeaderNotifications />
                </div>
                <TenantProfileMenu />
              </header>
              <main className="tenant-portal flex-1 overflow-auto bg-background min-w-0">
                {!tenantModulesReady ? (
                  <TenantLoading />
                ) : (
                  <Switch>
                    <Route path="/" component={TenantHome} />
                    <Route path="/tenant/home" component={TenantHome} />
                    <Route path="/tenant/maintenance">
                      <Redirect to="/tenant/requests" />
                    </Route>
                    {showMaintenance && <Route path="/tenant/log-request" component={TenantLogRequest} />}
                    {showCommunications && (
                      <Route path="/tenant/requests/new" component={TenantNewRequest} />
                    )}
                    {showCommunications && (
                      <Route path="/tenant/requests/:id" component={TenantCaseDetail} />
                    )}
                    {showRequests && (
                      <Route path="/tenant/requests">{() => <TenantRequests />}</Route>
                    )}
                    {showComparison && <Route path="/tenant/comparison-reports/:id" component={TenantComparisonReportDetail} />}
                    {showComparison && <Route path="/tenant/comparison-reports" component={TenantComparisonReports} />}
                    {showCommunity && <Route path="/tenant/community" component={TenantCommunity} />}
                    <Route path="/tenant/inspection-review/:id" component={TenantCheckInReview} />
                    <Route path="/tenant/check-in-review/:id" component={TenantCheckInReview} />
                    <Route path="/tenant/inspections/:id/capture" component={InspectionCapture} />
                    <Route path="/tenant/inspections" component={TenantInspections} />
                    <Route path="/tenant/profile" component={TenantProfile} />
                    {isCompanyModuleEnabled(tenantOrganization, "rentals") && (
                      <Route path="/tenant/rent" component={TenantMyRent} />
                    )}
                    <Route path="/messages/:conversationId" component={MessagesPage} />
                    <Route path="/messages" component={MessagesPage} />
                    <Route path="/dashboard" component={TenantHome} />
                    <Route component={NotFound} />
                  </Switch>
                )}
              </main>
            </div>
          </div>
          {/* Inside SidebarProvider so the IVY panel can read mobile layout */}
          {showChatbot && <AIChatbot />}
        </SidebarProvider>
        <NotificationSystem />
        <MessagingDockHost />
        <Toaster />
      </TooltipProvider>
    );
  }

  // Authenticated but no organization - show onboarding (for staff users only, not admins)
  // Admins don't need organizations, they should use the admin portal
  if (user && !user.organizationId && user.role !== "admin" && !user.isAdmin) {
    return (
      <TooltipProvider>
        <Switch>
          <Route path="*" component={OrganizationSetup} />
        </Switch>
        <Toaster />
      </TooltipProvider>
    );
  }

  // If admin user somehow gets here without organizationId, allow them to access admin routes
  // The redirect is handled by useLayoutEffect above, but if they're already on an admin route, let them through
  // Admin routes are handled separately and don't require organizationId
  if (user && !user.organizationId && (user.role === "admin" || (user as any).isAdmin)) {
    // If on admin route, allow access (AdminPageWrapper will handle auth check)
    if (location.startsWith("/admin/")) {
      // Allow admin routes to render - they have their own auth wrapper
      // Don't return early, let the routing continue
    } else {
      // Not on admin route, show loading while redirecting
      return (
        <div className="app-canvas flex items-center justify-center h-screen">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      );
    }
  }

  // Authenticated with organization - show app with sidebar
  // First check if onboarding is needed
  if (showOnboarding) {
    return (
      <TooltipProvider>
        <Onboarding onComplete={() => setShowOnboarding(false)} />
        <Toaster />
      </TooltipProvider>
    );
  }


  return (
    <TooltipProvider>
      <SidebarProvider style={style as React.CSSProperties}>
        <div className="flex h-screen w-full min-w-0">
          <AppSidebar />
          <div className="flex flex-col flex-1 min-w-0">
            <header className="flex items-center gap-2 px-3 py-2.5 sm:px-4 sm:py-3 border-b surface-chrome-blur shrink-0 min-w-0 z-10">
              <SidebarTrigger data-testid="button-sidebar-toggle" className="shrink-0" />
              <AppBreadcrumbs />
              <div className="flex-1 min-w-0" />
              <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                <a
                  href="https://inspect360.ai"
                  target="_blank"
                  rel="noreferrer"
                  className="hidden sm:inline-flex h-9 items-center px-2.5 text-sm text-muted-foreground hover:text-foreground rounded-md hover:bg-muted/60"
                  data-testid="link-header-help"
                >
                  Help
                </a>
                <HeaderMessagingButton />
                <HeaderNotifications />
                <UserProfileMenu />
              </div>
            </header>
            <main className="app-canvas flex-1 overflow-auto min-w-0">
              <Switch>
                <Route path="/ivy/decisions" component={IvyDecisions} />
                <Route path="/ivy/activity" component={IvyActivity} />
                <Route path="/ivy/settings">
                  {() => <FieldRoleRedirect to="/settings?tab=ivy" />}
                </Route>
                <Route path="/ivy/reports" component={IvyReports} />
                <Route path="/ivy/watch" component={IvyWatch} />
                <Route path="/ivy" component={IvyWorkspace} />
                {isMaintenanceAdminRole(user?.role) ? (
                  <>
                    <Route path="/" component={Dashboard} />
                    <Route path="/dashboard" component={Dashboard} />
                    <Route path="/settings">
                      {() => <FieldRoleRedirect to="/maintenance" />}
                    </Route>
                    <Route path="/billing">
                      {() => <FieldRoleRedirect to="/maintenance" />}
                    </Route>
                    <Route path="/inspections">
                      {() => <FieldRoleRedirect to="/maintenance" />}
                    </Route>
                    <Route path="/properties">
                      {() => <FieldRoleRedirect to="/maintenance" />}
                    </Route>
                    <Route path="/compliance">
                      {() => <FieldRoleRedirect to="/maintenance" />}
                    </Route>
                    <Route path="/hmo">
                      {() => <FieldRoleRedirect to="/maintenance" />}
                    </Route>
                    <Route path="/reports">
                      {() => <FieldRoleRedirect to="/maintenance" />}
                    </Route>
                    <Route path="/asset-inventory">
                      {() => <FieldRoleRedirect to="/maintenance" />}
                    </Route>
                    <Route path="/community-moderation">
                      {() => <FieldRoleRedirect to="/maintenance" />}
                    </Route>
                    <Route path="/feedback">
                      {() => <FieldRoleRedirect to="/maintenance" />}
                    </Route>
                    <Route path="/comparisons">
                      {() => <FieldRoleRedirect to="/maintenance" />}
                    </Route>
                  </>
                ) : isFieldStaffRole(user?.role) ? (
                  <>
                    <Route path="/">
                      {() => <FieldRoleRedirect to="/inspections" />}
                    </Route>
                    <Route path="/dashboard">
                      {() => <FieldRoleRedirect to="/inspections" />}
                    </Route>
                    <Route path="/settings">
                      {() => <FieldRoleRedirect to="/inspections" />}
                    </Route>
                    <Route path="/hmo/rules">
                      {() => <FieldRoleRedirect to="/inspections" />}
                    </Route>
                    <Route path="/hmo">
                      {() => <FieldRoleRedirect to="/inspections" />}
                    </Route>
                    <Route path="/billing">
                      {() => <FieldRoleRedirect to="/inspections" />}
                    </Route>
                    <Route path="/analytics">
                      {() => (
                        <FieldRoleRedirect
                          to={
                            user?.role === "clerk"
                              ? "/inspections"
                              : "/maintenance?tab=work-orders"
                          }
                        />
                      )}
                    </Route>
                  </>
                ) : (
                  <>
                    <Route path="/" component={Dashboard} />
                    <Route path="/dashboard" component={Dashboard} />
                    <Route path="/settings/partner-programme" component={PartnerProgrammePortal} />
                    <Route path="/settings" component={Settings} />
                  </>
                )}
                <Route path="/block-management/blocks/:id">
                  {(params) => (
                    <FieldRoleRedirect
                      to={`/blocks/${(params as { id?: string })?.id || ""}${typeof window !== "undefined" ? window.location.search || "" : ""}`}
                    />
                  )}
                </Route>
                <Route path="/block-management/overview">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <BlockManagementOverview />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/mobilisation/:planId">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <MobilisationPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/mobilisation">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <MobilisationPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/people/:stakeholderId">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <StakeholderProfilePage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/people">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <PeopleDirectoryPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/ppm">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <PpmPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/maintenance">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <MaintenanceBoardPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/projects/:projectId">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <ProjectDetailPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/projects">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <ProjectsPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/legal/leases/:leaseId">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <LeaseDetailPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/legal/:caseId">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <LegalCaseDetailPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/legal">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <LegalPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/risk/:recordId">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <RiskRecordDetailPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/risk">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <RiskPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/compliance/:obligationId">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <CompliancePage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/compliance">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <CompliancePage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/documents/:documentId">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <DocumentDetailPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/documents">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <DocumentsPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/reports/:reportId">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <ReportDetailPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/reports">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <PacksPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/packs">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <PacksPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/finance">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <FinancePage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/inventory/items/:itemId">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <StockItemPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/inventory/locations/:locationId">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <StorePage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/inventory/locations">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <StoresPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/inventory/movements">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <MovementsPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/inventory/replenishment">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <ReplenishmentPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/inventory/stocktakes">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <StocktakesPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/inventory/reports">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <StockReportsPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/inventory/settings">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <StockSetupPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/inventory/scan">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <ScanPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/inventory">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <StockOverviewPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/assets/:id">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <AssetInventoryFormPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management/assets">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <AssetInventory />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/block-management">
                  {() => (
                    <CompanyModuleRoute module="block_management">
                      <BlockManagementHub />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/blocks/new" component={BlockFormPage} />
                <Route path="/blocks/:id/edit" component={BlockFormPage} />
                <Route path="/blocks/:id/tenants">
                  {() => (
                    <CompanyModuleRoute module="tenancies">
                      <BlockTenants />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/blocks/:id" component={BlockDetail} />
                <Route path="/blocks" component={Blocks} />
                <Route path="/properties/new" component={PropertyFormPage} />
                <Route path="/properties/:id/edit" component={PropertyFormPage} />
                <Route path="/properties/:propertyId/tenants/new">
                  {() => (
                    <CompanyModuleRoute module="tenancies">
                      <TenantFormPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/properties/:id/tenants">
                  {() => (
                    <CompanyModuleRoute module="tenancies">
                      <PropertyTenants />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/tenants/:id/edit">
                  {() => (
                    <CompanyModuleRoute module="tenancies">
                      <TenantEditFormPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/tenants/:id">
                  {() => (
                    <CompanyModuleRoute module="tenancies">
                      <TenantDetail />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/properties/:id" component={PropertyDetail} />
                <Route path="/properties" component={Properties} />
                <Route path="/credits" component={Credits} />
                <Route path="/profile" component={Profile} />
                <Route path="/inspections/new" component={InspectionFormPage} />
                <Route path="/inspections/:id/edit" component={InspectionFormPage} />
                <Route path="/inspections/:id/capture" component={InspectionCapture} />
                <Route path="/inspections/:id/review" component={InspectionReview} />
                <Route path="/inspections/:id/report" component={InspectionReport} />
                <Route path="/inspections/:id" component={InspectionDetail} />
                <Route path="/inspections" component={Inspections} />
                <Route path="/compliance/new">
                  {() => (
                    <CompanyModuleRoute module="compliance">
                      <ComplianceFormPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/compliance/:id/edit">
                  {() => (
                    <CompanyModuleRoute module="compliance">
                      <ComplianceFormPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/compliance">
                  {() => (
                    <CompanyModuleRoute module="compliance">
                      <Compliance />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/hmo/rules">
                  {() => (
                    <CompanyModuleRoute module="hmo_compliance">
                      <HmoRulesReview />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/hmo">
                  {() => (
                    <CompanyModuleRoute module="hmo_compliance">
                      <HmoDashboard />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/public/quotes/:token" component={PublicQuote} />
                <Route path="/public/invoices/:token" component={PublicInvoice} />
                <Route path="/public/work-orders/accept/:token" component={PublicWorkOrderAccept} />
                <Route path="/maintenance-feedback/:token" component={MaintenanceJobFeedbackPublic} />
                <Route path="/work-orders/:workOrderId/quotes/new">
                  {() => (
                    <CompanyModuleRoute module="maintenance">
                      <WorkOrderQuotationNew />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/work-orders/:workOrderId/quotes/:quoteId">
                  {() => (
                    <CompanyModuleRoute module="maintenance">
                      <WorkOrderQuotation />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/work-orders/:workOrderId/invoices/new">
                  {() => (
                    <CompanyModuleRoute module="maintenance">
                      <WorkOrderInvoiceNew />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/work-orders/:workOrderId/invoices/:invoiceId">
                  {() => (
                    <CompanyModuleRoute module="maintenance">
                      <WorkOrderInvoice />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/maintenance/work-orders/:workOrderId">
                  {() => (
                    <CompanyModuleRoute module="maintenance">
                      <WorkOrderDetailPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/maintenance/feedback">
                  {() => (
                    <CompanyModuleRoute module="maintenance">
                      <MaintenanceFeedback />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/maintenance/finance">
                  {() => (
                    <CompanyModuleRoute module="maintenance">
                      <MaintenanceFinance />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/maintenance/new">
                  {() => (
                    <CompanyModuleRoute module="maintenance">
                      <MaintenanceFormPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/maintenance/:id/edit">
                  {() => (
                    <CompanyModuleRoute module="maintenance">
                      <MaintenanceFormPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/maintenance/:id">
                  {() => (
                    <CompanyModuleRoute module="maintenance">
                      <Maintenance />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/maintenance">
                  {() => (
                    <CompanyModuleRoute module="maintenance">
                      <Maintenance />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/communications/cases/new">
                  {() => (
                    <CompanyModuleRoute module="communications">
                      <NewCase />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/communications/cases/:id">
                  {() => (
                    <CompanyModuleRoute module="communications">
                      <CaseWorkspace />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/communications/analytics">
                  {() => (
                    <CompanyModuleRoute module="communications">
                      <CommunicationsAnalytics />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/communications/settings">
                  {() => (
                    <CompanyModuleRoute module="communications">
                      <CommunicationsSettings />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/communications">
                  {() => (
                    <CompanyModuleRoute module="communications">
                      <CommunicationsInbox />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/rent">
                  {() => (
                    <CompanyModuleRoute module="rentals">
                      <RentManagement />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/analytics">
                  {() => (
                    <CompanyModuleRoute module="maintenance">
                      <Analytics />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/reports/inspections" component={InspectionsReport} />
                <Route path="/reports/blocks" component={BlocksReport} />
                <Route path="/reports/properties" component={PropertiesReport} />
                <Route path="/reports/tenants">
                  {() => (
                    <CompanyModuleRoute module="tenancies">
                      <TenantsReport />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/reports/inventory" component={InventoryReport} />
                <Route path="/reports/compliance">
                  {() => (
                    <CompanyModuleRoute module="compliance">
                      <ComplianceReport />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/reports/portfolio" component={PortfolioReport} />
                <Route path="/reports/property-history" component={PropertyHistoryReport} />
                <Route path="/reports" component={Reports} />
                <Route path="/comparisons/new" component={ComparisonFormPage} />
                <Route path="/comparisons/:id" component={ComparisonReportDetail} />
                <Route path="/comparisons" component={ComparisonReports} />
                <Route path="/messages/:conversationId" component={MessagesPage} />
                <Route path="/messages" component={MessagesPage} />
                {["owner", "clerk"].includes(user?.role ?? "") && <Route path="/settings/import" component={BulkImport} />}
                <Route path="/team/new" component={TeamMemberFormPage} />
                <Route path="/team/:id/edit" component={TeamMemberFormPage} />
                <Route path="/team" component={Team} />
                <Route path="/contacts/new" component={ContactFormPage} />
                <Route path="/contacts/:id/edit" component={ContactFormPage} />
                <Route path="/contacts" component={Contacts} />
                <Route path="/asset-inventory/new" component={AssetInventoryFormPage} />
                <Route path="/asset-inventory/:id/qr-print" component={AssetQrPrintPage} />
                <Route path="/asset-inventory/:id/edit" component={AssetInventoryFormPage} />
                <Route path="/asset-inventory" component={AssetInventory} />
                <Route path="/inspection-templates/new" component={TemplateFormPage} />
                <Route path="/inspection-templates/:id/edit" component={TemplateFormPage} />
                <Route path="/inspection-templates">
                  {(params) => <InspectionTemplates />}
                </Route>
                <Route path="/completion-checklists/new" component={CompletionChecklistFormPage} />
                <Route path="/completion-checklists/:id/edit" component={CompletionChecklistFormPage} />
                <Route path="/completion-checklists">
                  {() => <FieldRoleRedirect to="/settings?tab=completion-checklists" />}
                </Route>
                <Route path="/billing" component={Billing} />
                <Route path="/pricing" component={Pricing} />
                <Route path="/marketplace" component={Marketplace} />
                <Route path="/community-moderation/new">
                  {() => (
                    <CompanyModuleRoute module="tenancies">
                      <CommunityDiscussionFormPage />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/community-moderation">
                  {() => (
                    <CompanyModuleRoute module="tenancies">
                      <CommunityModeration />
                    </CompanyModuleRoute>
                  )}
                </Route>
                <Route path="/feedback/:id" component={FeedbackDetailPage} />
                <Route path="/feedback" component={FeedbackPage} />
                <Route path="/my-feedback" component={MyFeedback} />
                <Route component={NotFound} />
              </Switch>
            </main>
          </div>
        </div>
        {/* Inside SidebarProvider so expand can leave the side menu uncovered */}
        <IvyChatbot />
      </SidebarProvider>
      <NotificationSystem />
      <MessagingDockHost />
      <Toaster />
    </TooltipProvider>
  );
}

// Component to handle notifications (only for authenticated users)
function NotificationSystem() {
  const { user, isAuthenticated } = useAuth();
  const { popupNotification, handleClosePopup, handleViewNotification } = useNotifications();

  // Only show notifications for authenticated users
  if (!isAuthenticated || !user) {
    return null;
  }

  // Only show popup for tenants
  if (user.role !== "tenant") {
    return null;
  }

  if (!popupNotification) {
    return null;
  }

  return (
    <NotificationPopup
      notification={popupNotification}
      onClose={handleClosePopup}
      onView={() => handleViewNotification(popupNotification)}
    />
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <LocaleProvider>
        <ImagePreviewProvider>
          <EntitlementLockHost />
          <AppContent />
          <UnsentWork />
        </ImagePreviewProvider>
      </LocaleProvider>
    </QueryClientProvider>
  );
}
