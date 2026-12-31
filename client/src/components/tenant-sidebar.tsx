import {
  Home,
  FileText,
  FileCheck,
  Users,
  ClipboardCheck,
  PoundSterling,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useAuth } from "@/hooks/useAuth";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import type { Organization } from "@shared/schema";
import { BRAND_LOGO_MASTER } from "@/lib/brandAssets";
import { isLockedAppPath } from "@shared/entitlements";
import { useEntitlement } from "@/hooks/useEntitlement";
import { notifyEntitlementLock } from "@/lib/queryClient";
import { isCompanyModuleEnabled } from "@shared/companyModules";

export function TenantSidebar() {
  const { user } = useAuth();
  const [location] = useLocation();
  const { isMobile, setOpenMobile } = useSidebar();

  const { data: organization } = useQuery<Organization>({
    queryKey: ["/api/organizations", user?.organizationId],
    enabled: !!user?.organizationId,
  });

  // Prefer org white-label logo; otherwise approved Inspect360 master mark
  const getLogoSrc = () => {
    if (!organization?.logoUrl) return BRAND_LOGO_MASTER;
    const separator = organization.logoUrl.includes('?') ? '&' : '?';
    const cacheBuster = organization.updatedAt 
      ? new Date(organization.updatedAt).getTime() 
      : Date.now();
    return `${organization.logoUrl}${separator}v=${cacheBuster}`;
  };
  
  const logoSrc = getLogoSrc();
  const companyName = organization?.brandingName || organization?.name || "Inspect360";

  const menuGroups = [
    {
      label: "MY HOME",
      first: true,
      items: [
        { title: "Home", url: "/dashboard", icon: Home, enabled: true },
        {
          title: "My Rent",
          url: "/tenant/rent",
          icon: PoundSterling,
          enabled: isCompanyModuleEnabled(organization, "rentals"),
        },
        { title: "My Inspections", url: "/tenant/inspections", icon: ClipboardCheck, enabled: true },
      ].filter((item) => item.enabled),
    },
    {
      label: "REPAIRS",
      items: [
        {
          title: "My Requests",
          url: "/tenant/requests",
          icon: FileText,
          enabled:
            isCompanyModuleEnabled(organization, "communications") ||
            ((organization?.tenantPortalMaintenanceEnabled ?? true) &&
              isCompanyModuleEnabled(organization, "maintenance")),
        },
      ].filter((item) => item.enabled),
    },
    {
      label: "REPORTS & COMMUNITY",
      items: [
        {
          title: "Comparison Reports",
          url: "/tenant/comparison-reports",
          icon: FileCheck,
          enabled: organization?.tenantPortalComparisonEnabled ?? true,
        },
        {
          title: "Community",
          url: "/tenant/community",
          icon: Users,
          enabled:
            (organization?.tenantPortalCommunityEnabled ?? true) &&
            isCompanyModuleEnabled(organization, "tenancies"),
        },
      ].filter((item) => item.enabled),
    },
  ].filter((group) => group.items.length > 0);

  const { data: entitlement } = useEntitlement();

  return (
    <Sidebar data-testid="sidebar-tenant" className="tenant-sidebar">
      <SidebarHeader className="h-16 px-4 border-b flex items-center">
        <div className="tenant-nav-brand">
          <img
            key={organization?.logoUrl || "default"}
            src={logoSrc}
            alt={companyName}
            data-testid="img-sidebar-logo"
            onError={(e) => {
              if (e.currentTarget.src !== BRAND_LOGO_MASTER) {
                e.currentTarget.src = BRAND_LOGO_MASTER;
              }
            }}
          />
          <div className="tenant-nav-logo">
            <span className="tenant-nav-pill">Tenant</span>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent>
        {menuGroups.map((group) => (
          <SidebarGroup key={group.label}>
            <p className={group.first ? "tenant-nav-grp is-first" : "tenant-nav-grp"}>{group.label}</p>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => {
                  const isActive =
                    location === item.url ||
                    location.startsWith(item.url + "/") ||
                    (item.url === "/dashboard" && (location === "/" || location === "/tenant/home"));
                  const itemLocked = !!entitlement?.locked && isLockedAppPath(item.url);
                  return (
                    <SidebarMenuItem key={item.title}>
                      <SidebarMenuButton
                        asChild
                        data-active={isActive}
                        data-testid={`link-${item.title.toLowerCase().replace(/\s+/g, "-")}`}
                      >
                        <Link
                          href={item.url}
                          className={itemLocked ? "opacity-50" : undefined}
                          onClick={(event) => {
                            if (
                              itemLocked &&
                              (entitlement?.code === "TRIAL_EXPIRED" || entitlement?.code === "CREDITS_EXPIRED")
                            ) {
                              event.preventDefault();
                              notifyEntitlementLock(entitlement.code);
                              return;
                            }
                            if (isMobile) {
                              setOpenMobile(false);
                            }
                          }}
                        >
                          <item.icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{item.title}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
    </Sidebar>
  );
}

