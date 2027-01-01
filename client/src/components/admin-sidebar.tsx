import { useState } from "react";
import { Search } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Link, useLocation } from "wouter";
import { BRAND_LOGO_MASTER } from "@/lib/brandAssets";
import { ADMIN_NAV, activeAdminUrl } from "./admin-nav";

export function AdminSidebar() {
  const [location] = useLocation();
  const { isMobile, setOpenMobile } = useSidebar();
  const [filter, setFilter] = useState("");
  const activeUrl = activeAdminUrl(location);

  const q = filter.trim().toLowerCase();
  const groups = ADMIN_NAV.map((group) => ({
    ...group,
    items: group.items.filter((item) => !q || `${item.title} ${item.keywords ?? ""} ${group.label}`.toLowerCase().includes(q)),
  })).filter((group) => group.items.length > 0);

  return (
    <Sidebar data-testid="sidebar-admin">
      <SidebarHeader className="gap-3 border-b p-4">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <img src={BRAND_LOGO_MASTER} alt="Inspect360" className="h-8 w-auto max-w-[70%] object-contain" />
          <span className="shrink-0 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">Admin</span>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <SidebarInput
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Find a page"
            aria-label="Find a page in the menu"
            className="h-9 pl-8"
            data-testid="input-admin-menu-filter"
          />
        </div>
      </SidebarHeader>
      <SidebarContent className="gap-0 py-2">
        {groups.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">No page matches “{filter.trim()}”.</p>
        ) : (
          groups.map((group) => (
            <SidebarGroup key={group.label} className="py-1.5">
              <SidebarGroupLabel className="h-7 text-xs font-medium text-muted-foreground">{group.label}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu className="gap-0.5">
                  {group.items.map((item) => (
                    <SidebarMenuItem key={item.url}>
                      <SidebarMenuButton
                        asChild
                        data-active={item.url === activeUrl}
                        className="h-9 gap-2.5 data-[active=true]:bg-primary/10 data-[active=true]:text-foreground data-[active=true]:shadow-[inset_3px_0_0_0_hsl(var(--primary))]"
                      >
                        <Link
                          href={item.url}
                          aria-current={item.url === activeUrl ? "page" : undefined}
                          onClick={() => {
                            if (isMobile) setOpenMobile(false);
                          }}
                        >
                          <item.icon className="h-4 w-4 shrink-0" />
                          <span className="truncate font-medium">{item.title}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))
        )}
      </SidebarContent>
    </Sidebar>
  );
}
