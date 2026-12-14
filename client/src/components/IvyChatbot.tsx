import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/lib/queryClient";
import { IvyCharacter } from "@/components/ivy/IvyCharacter";
import {
  IvyDigitalEmployeePanel,
  readPanelExpandedDefault,
} from "@/components/ivy/IvyDigitalEmployeePanel";
import { resolveIvyPageContext } from "@/components/ivy/IvyPageContext";
import { cn } from "@/lib/utils";

const IVY_FAB_ROLES = new Set(["owner", "clerk", "compliance", "maintenance_admin"]);

/**
 * Global IVY Digital Employee — Charlie-layout FAB + floating panel.
 * IvyCharacter artwork is unchanged; only reuse.
 */
export function IvyChatbot() {
  const { user } = useAuth();
  const [location] = useLocation();
  const [isOpen, setIsOpen] = useState(false);
  const [expanded, setExpanded] = useState(readPanelExpandedDefault);

  const roleOk = !!user?.role && IVY_FAB_ROLES.has(user.role);
  // Include query string so tabs like /maintenance?tab=work-orders resolve correctly
  const page = useMemo(() => {
    const search =
      typeof window !== "undefined" ? window.location.search.replace(/^\?/, "") : "";
    return resolveIvyPageContext(search ? `${location}?${search}` : location);
  }, [location]);

  const { data: status } = useQuery<{ enabled: boolean }>({
    queryKey: ["/api/ivy/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/status")).json(),
    enabled: roleOk,
    retry: false,
  });

  const { data: usage } = useQuery<{ asksToday?: number }>({
    queryKey: ["/api/ivy/usage/today"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/usage/today")).json(),
    enabled: roleOk && !!status?.enabled,
    staleTime: 30_000,
    retry: false,
  });

  if (!roleOk) return null;

  return (
    <>
      {!isOpen ? (
        <div className="group/ivy-fab fixed bottom-6 right-6 z-[99999] flex items-end gap-2">
          <div
            className={cn(
              "mb-2 max-w-[200px] rounded-2xl bg-[color:var(--brand-deep-navy)] px-3 py-2 text-left text-xs text-white shadow-lg",
              "pointer-events-none opacity-0 transition-opacity duration-150",
              "group-hover/ivy-fab:opacity-100 group-focus-within/ivy-fab:opacity-100",
            )}
            data-testid="ivy-fab-tip"
            aria-hidden
          >
            <span className="font-medium">Hi, I&apos;m IVY.</span>
            <span className="mt-0.5 block text-white/80">Ask me anything about operations.</span>
          </div>
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            className={cn(
              "relative h-16 w-16 rounded-full shadow-2xl",
              "bg-gradient-to-br from-primary via-[color:var(--brand-teal)] to-[color:var(--brand-teal-deep)]",
              "border-2 border-white/40 flex items-center justify-center",
              "cursor-pointer transition-transform hover:scale-105",
            )}
            style={{ minWidth: 64, minHeight: 64 }}
            data-testid="button-ivy-open"
            aria-label="Open IVY Digital Employee. Hi, I'm IVY. Ask me anything about operations."
          >
            <IvyCharacter state="idle" size="lg" />
            <span className="absolute bottom-1 right-1 h-3 w-3 rounded-full border-2 border-white bg-[color:var(--brand-success)]" />
          </button>
        </div>
      ) : null}

      <IvyDigitalEmployeePanel
        open={isOpen}
        onClose={() => {
          setIsOpen(false);
          setExpanded(false);
        }}
        onMinimize={() => {
          setIsOpen(false);
          setExpanded(false);
        }}
        page={page}
        expanded={expanded}
        onToggleExpand={() => setExpanded((v) => !v)}
        asksToday={usage?.asksToday ?? null}
      />
    </>
  );
}
