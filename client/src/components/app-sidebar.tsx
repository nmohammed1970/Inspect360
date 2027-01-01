import { useEffect, useState } from "react";
import {
  Building2,
  ChevronRight,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  Settings,
  Wrench,
  Boxes,
  Clipboard,
  Package,
  Warehouse,
  Contact,
  GitCompare,
  BarChart3,
  FileBarChart,
  CreditCard,
  Shield,
  MessageSquarePlus,
  Inbox,
  PoundSterling,
  Landmark,
  Sparkles,
  Activity,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useAuth } from "@/hooks/useAuth";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { Link, useLocation, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import type { Organization } from "@shared/schema";
import { BRAND_LOGO_MASTER } from "@/lib/brandAssets";
import { isLockedAppPath } from "@shared/entitlements";
import { useEntitlement } from "@/hooks/useEntitlement";
import { apiRequest, notifyEntitlementLock } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

const FINANCE_URL = "/maintenance/finance";

type MenuItem = {
  title: string;
  /** Shorter name used inside a group, where the group already says the rest. */
  short?: string;
  url: string;
  icon: typeof LayoutDashboard;
  /** Who sees it. Left out: everyone except `exceptRoles`. */
  roles?: string[];
  exceptRoles?: string[];
  /** False hides it, for example when its module is switched off. */
  when?: boolean;
  /** Other addresses that belong to this item. */
  also?: string[];
  testId?: string;
};

/** A group with one visible page is shown as that page, so nobody opens a group to find a single link. */
type MenuGroup = { title: string; icon: typeof LayoutDashboard; items: MenuItem[] };

/** How well an address fits a menu item: 0 = not at all, higher = more specific. */
function matchScore(item: MenuItem, path: string, search: string): number {
  const [itemPath, itemQuery] = item.url.split("?");
  if (itemQuery) {
    const here = new URLSearchParams(search);
    const wanted = Array.from(new URLSearchParams(itemQuery));
    return path === itemPath && wanted.every(([key, value]) => here.get(key) === value) ? item.url.length : 0;
  }
  const hit = [itemPath, ...(item.also ?? [])].filter((p) => path === p || path.startsWith(`${p}/`));
  return Math.max(0, ...hit.map((p) => p.length));
}

export function AppSidebar() {
  const { user } = useAuth();
  const [location] = useLocation();
  const search = useSearch();
  const { isMobile, setOpenMobile } = useSidebar();
  const {
    complianceEnabled,
    maintenanceEnabled,
    hmoComplianceEnabled,
    tenanciesEnabled,
    communicationsEnabled,
    rentalsEnabled,
    blockManagementEnabled,
  } = useCompanyModules();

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

  const { data: entitlement } = useEntitlement();

  const canSeeFinanceBadge =
    !!maintenanceEnabled &&
    !!user &&
    ["owner", "contractor", "maintenance_admin"].includes(user.role || "");

  const { data: financePending } = useQuery<{ count: number }>({
    queryKey: ["/api/maintenance-finance/pending-count"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/maintenance-finance/pending-count");
      return res.json();
    },
    enabled: canSeeFinanceBadge,
    refetchOnWindowFocus: true,
    refetchInterval: 60_000,
  });
  const financePendingCount = financePending?.count ?? 0;

  const groups: MenuGroup[] = [
    {
      title: "Dashboard",
      icon: LayoutDashboard,
      items: [{ title: "Dashboard", url: "/dashboard", icon: LayoutDashboard, roles: ["owner", "compliance", "tenant", "maintenance_admin"] }],
    },
    {
      title: "Properties",
      icon: Building2,
      items: [
        { title: "Properties", url: "/properties", icon: Building2, roles: ["owner", "compliance"] },
        // Block Management has its own block list, so the plain Blocks page only shows without it.
        { title: "Blocks", url: "/blocks", icon: Boxes, roles: ["owner", "compliance"], when: !blockManagementEnabled },
        { title: "Block Management", url: "/block-management", icon: Landmark, roles: ["owner", "compliance"], when: blockManagementEnabled, also: ["/blocks"] },
        { title: "HMO Portfolio", short: "HMO", url: "/hmo", icon: Shield, roles: ["owner", "compliance"], when: hmoComplianceEnabled },
      ],
    },
    {
      title: "Inspections",
      icon: ClipboardCheck,
      items: [
        { title: "Inspections", url: "/inspections", icon: ClipboardCheck, roles: ["owner", "clerk", "contractor"] },
        { title: "Comparisons", url: "/comparisons", icon: GitCompare, roles: ["owner", "tenant"] },
      ],
    },
    {
      title: "Compliance",
      icon: FileText,
      items: [{ title: "Compliance", url: "/compliance", icon: FileText, roles: ["owner", "compliance"], when: complianceEnabled }],
    },
    {
      title: "Maintenance",
      icon: Wrench,
      items: [
        { title: "Maintenance", short: "Requests", url: "/maintenance", icon: Wrench, roles: ["owner", "clerk", "tenant", "contractor", "maintenance_admin"], when: maintenanceEnabled },
        { title: "Work Orders", short: "Work orders", url: "/analytics", icon: BarChart3, roles: ["owner", "maintenance_admin"], when: maintenanceEnabled },
        { title: "My Work Orders", short: "My work orders", url: "/maintenance?tab=work-orders", icon: Clipboard, roles: ["contractor", "clerk"], when: maintenanceEnabled },
        { title: "Maintenance Feedback", short: "Customer ratings", url: "/maintenance/feedback", icon: MessageSquarePlus, roles: ["owner", "maintenance_admin", "clerk"], when: maintenanceEnabled },
      ],
    },
    {
      title: "Inventory",
      icon: Package,
      items: [
        { title: "Internal Inventory", short: "Internal", url: "/asset-inventory", icon: Package, roles: ["owner", "clerk", "compliance", "contractor"] },
        { title: "External Inventory", short: "External", url: "/block-management/inventory", icon: Warehouse, roles: ["owner", "clerk", "compliance", "maintenance_admin"], when: blockManagementEnabled && !!organization?.bmInventoryEnabled },
      ],
    },
    {
      title: "IVY",
      icon: Sparkles,
      items: [
        { title: "IVY", short: "Decision Centre", url: "/ivy", icon: Sparkles, roles: ["owner", "compliance", "maintenance_admin"] },
        { title: "IVY Activity", short: "Activity", url: "/ivy/activity", icon: Activity, roles: ["owner", "compliance", "maintenance_admin"] },
      ],
    },
    {
      title: "Inbox",
      icon: Inbox,
      items: [
        { title: "Inbox", url: "/communications", icon: Inbox, roles: ["owner", "clerk", "maintenance_admin"], when: communicationsEnabled },
        { title: "Inbox Analytics", short: "Analytics", url: "/communications/analytics", icon: BarChart3, roles: ["owner", "clerk"], when: communicationsEnabled, testId: "link-analytics" },
        { title: "Inbox settings", url: "/communications/settings", icon: Settings, roles: ["owner"], when: communicationsEnabled },
      ],
    },
    {
      title: "Finance",
      icon: PoundSterling,
      items: [
        { title: "Rent Management", short: "Rent", url: "/rent", icon: PoundSterling, roles: ["owner"], when: rentalsEnabled },
        { title: "Quotes & Invoicing", short: "Quotes & invoices", url: FINANCE_URL, icon: FileText, roles: ["owner", "contractor", "maintenance_admin"], when: maintenanceEnabled },
      ],
    },
    {
      title: "Contacts",
      icon: Contact,
      items: [{ title: "Contacts", url: "/contacts", icon: Contact, roles: ["owner", "compliance"] }],
    },
    {
      title: "Reports",
      icon: FileBarChart,
      items: [{ title: "Reports", url: "/reports", icon: FileBarChart, roles: ["owner", "compliance"] }],
    },
    {
      title: "Settings",
      icon: Settings,
      items: [
        { title: "Settings", short: "Company settings", url: "/settings", icon: Settings, exceptRoles: ["clerk", "contractor", "maintenance_admin"] },
        { title: "Billing", url: "/billing", icon: CreditCard, roles: ["owner"] },
        { title: "Community", url: "/community-moderation", icon: Shield, roles: ["owner"], when: tenanciesEnabled },
        { title: "Feedback", url: "/feedback", icon: MessageSquarePlus, roles: ["owner", "compliance", "clerk", "contractor"] },
      ],
    },
  ];

  const role = user?.role || "";
  const visibleGroups = groups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          (!("when" in item) || !!item.when) &&
          (item.roles ? item.roles.includes(role) : !item.exceptRoles?.includes(role)),
      ),
    }))
    .filter((group) => group.items.length > 0);

  // Only the closest match is highlighted: Customer ratings must not light up Requests as well.
  let activeUrl = "";
  let currentGroup = "";
  let best = 0;
  for (const group of visibleGroups) {
    for (const item of group.items) {
      const score = matchScore(item, location, search);
      if (score > best) {
        best = score;
        activeUrl = item.url;
        currentGroup = group.title;
      }
    }
  }

  // Every group starts closed. Going to a page inside a group opens it; one opened by hand stays open.
  const [openGroups, setOpenGroups] = useState<string[]>(currentGroup ? [currentGroup] : []);
  useEffect(() => {
    if (currentGroup) setOpenGroups((open) => (open.includes(currentGroup) ? open : [...open, currentGroup]));
  }, [currentGroup]);
  const toggleGroup = (title: string) =>
    setOpenGroups((open) => (open.includes(title) ? open.filter((t) => t !== title) : [...open, title]));

  // Dynamic active state styling based on organization's brand color
  const getActiveStyle = (isActive: boolean) => {
    if (!isActive) return undefined;
    if (organization?.brandingPrimaryColor) {
      return {
        backgroundColor: `${organization.brandingPrimaryColor}20`, // 20% opacity tint
        borderLeft: `3px solid ${organization.brandingPrimaryColor}`,
      };
    }
    return undefined; // Fall back to CSS class
  };

  const activeClass = organization?.brandingPrimaryColor
    ? ""
    : "data-[active=true]:bg-primary/10 data-[active=true]:text-foreground data-[active=true]:shadow-[inset_3px_0_0_0_hsl(var(--primary))]";

  const financeBadge = (
    <SidebarMenuBadge className="top-1.5 bg-primary !text-primary-foreground" data-testid="badge-finance-pending">
      {financePendingCount > 99 ? "99+" : financePendingCount}
    </SidebarMenuBadge>
  );
  const hasFinanceBadge = (items: MenuItem[]) =>
    financePendingCount > 0 && items.some((item) => item.url === FINANCE_URL);

  const renderLink = (item: MenuItem, label: string, withIcon: boolean) => {
    const itemLocked = !!entitlement?.locked && isLockedAppPath(item.url.split("?")[0]);
    const handleClick = (event: { preventDefault: () => void }) => {
      if (
        itemLocked &&
        (entitlement?.code === "TRIAL_EXPIRED" || entitlement?.code === "CREDITS_EXPIRED")
      ) {
        event.preventDefault();
        notifyEntitlementLock(entitlement.code);
        return;
      }
      if (isMobile) setOpenMobile(false);
    };
    return (
      <Link
        href={item.url}
        onClick={handleClick}
        aria-current={item.url === activeUrl ? "page" : undefined}
        className={itemLocked ? "opacity-50" : undefined}
      >
        {withIcon ? <item.icon className="w-4 h-4 shrink-0" /> : null}
        <span className="truncate font-medium">{label}</span>
      </Link>
    );
  };
  const testIdFor = (item: MenuItem) => item.testId ?? `link-${item.title.toLowerCase().replace(/\s+/g, "-")}`;

  const renderSingle = (item: MenuItem) => (
    <SidebarMenuItem key={item.url}>
      <SidebarMenuButton
        asChild
        data-active={item.url === activeUrl}
        className={cn("h-9 gap-2.5", activeClass)}
        style={getActiveStyle(item.url === activeUrl)}
        data-testid={testIdFor(item)}
      >
        {renderLink(item, item.title, true)}
      </SidebarMenuButton>
      {hasFinanceBadge([item]) ? financeBadge : null}
    </SidebarMenuItem>
  );

  const renderGroup = (group: MenuGroup) => {
    const isOpen = openGroups.includes(group.title);
    const highlight = !isOpen && group.title === currentGroup;
    const slug = group.title.toLowerCase();
    return (
      <SidebarMenuItem key={group.title}>
        <SidebarMenuButton
          type="button"
          onClick={() => toggleGroup(group.title)}
          aria-expanded={isOpen}
          aria-controls={`menu-${slug}`}
          data-active={highlight}
          className={cn("h-9 gap-2.5", activeClass)}
          style={getActiveStyle(highlight)}
          data-testid={`menu-group-${slug}`}
        >
          <group.icon className="w-4 h-4 shrink-0" />
          <span className="flex-1 truncate font-medium">{group.title}</span>
          {!isOpen && hasFinanceBadge(group.items) ? (
            <span
              className="rounded-md bg-primary px-1.5 text-xs font-medium tabular-nums leading-5 text-primary-foreground"
              data-testid="badge-finance-pending"
            >
              {financePendingCount > 99 ? "99+" : financePendingCount}
            </span>
          ) : null}
          <ChevronRight
            className={cn("text-muted-foreground transition-transform duration-200", isOpen && "rotate-90")}
            aria-hidden
          />
        </SidebarMenuButton>
        {isOpen ? (
          <SidebarMenuSub id={`menu-${slug}`} className="my-0.5 mr-0 gap-0.5 pr-0">
            {group.items.map((item) => (
              <SidebarMenuSubItem key={item.url}>
                <SidebarMenuSubButton
                  asChild
                  data-active={item.url === activeUrl}
                  className={cn("h-8", activeClass)}
                  style={getActiveStyle(item.url === activeUrl)}
                  data-testid={testIdFor(item)}
                >
                  {renderLink(item, item.short ?? item.title, false)}
                </SidebarMenuSubButton>
                {hasFinanceBadge([item]) ? financeBadge : null}
              </SidebarMenuSubItem>
            ))}
          </SidebarMenuSub>
        ) : null}
      </SidebarMenuItem>
    );
  };

  return (
    <Sidebar data-testid="sidebar-main">
      <SidebarHeader className="p-4 border-b">
        <div className="flex items-center gap-2 min-w-0">
          <img
            key={organization?.logoUrl || 'default'}
            src={logoSrc}
            alt={companyName}
            className="h-8 w-auto max-w-full object-contain"
            data-testid="img-sidebar-logo"
            onError={(e) => {
              // Fallback to default logo if image fails to load
              if (e.currentTarget.src !== BRAND_LOGO_MASTER) {
                e.currentTarget.src = BRAND_LOGO_MASTER;
              }
            }}
          />
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              {visibleGroups.map((group) =>
                group.items.length === 1 ? renderSingle(group.items[0]) : renderGroup(group),
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}
