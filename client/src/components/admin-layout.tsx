import { ReactNode } from "react";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AdminSidebar } from "./admin-sidebar";
import { AdminProfileMenu } from "./admin-profile-menu";
import { AdminPageSearch } from "./admin-page-search";
import { AppBreadcrumbs } from "@/navigation";

interface AdminLayoutProps {
  children: ReactNode;
  /** @deprecated Registry-driven AppBreadcrumbs replaces per-route arrays */
  breadcrumbs?: Array<{ label: string; href?: string }>;
}

export function AdminLayout({ children }: AdminLayoutProps) {
  const style = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "3rem",
  } as React.CSSProperties;

  return (
    <SidebarProvider style={style}>
      <div className="flex h-screen w-full min-w-0">
        <AdminSidebar />
        <div className="flex flex-col flex-1 min-w-0">
          <header className="flex h-14 items-center justify-between gap-3 border-b px-3 sm:px-4 surface-chrome-blur shrink-0">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
              <SidebarTrigger data-testid="button-admin-sidebar-toggle" className="shrink-0" />
              <span className="h-5 w-px shrink-0 bg-border" aria-hidden />
              <AppBreadcrumbs />
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <AdminPageSearch />
              <AdminProfileMenu />
            </div>
          </header>
          <main className="flex-1 overflow-auto app-canvas min-w-0">
            {children}
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
