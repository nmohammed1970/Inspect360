import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/lib/queryClient";
import { IvyCharacter } from "@/components/ivy/IvyCharacter";
import {
  IvyDigitalEmployeePanel,
  readPanelExpandedDefault,
} from "@/components/ivy/IvyDigitalEmployeePanel";
import {
  IvyIntro,
  IvyTips,
  shouldShowIvyIntro,
  shouldShowIvyTips,
} from "@/components/ivy/intro/IvyIntro";
import { deriveIvyMood, moodToCharacterState } from "@/components/ivy/deriveIvyMood";
import { ASK_IVY_EVENT, resolveIvyPageContext } from "@/components/ivy/IvyPageContext";
import type { DockAttentionItem } from "@/components/ivy/ivyDockQueue";
import { cn } from "@/lib/utils";

const IVY_FAB_ROLES = new Set(["owner", "clerk", "compliance", "maintenance_admin"]);

/**
 * Global IVY Digital Employee — Charlie-layout FAB + floating panel.
 * IvyCharacter artwork is unchanged; only reuse.
 */
export function IvyChatbot() {
  const { user } = useAuth();
  const [location] = useLocation();
  const [search, setSearch] = useState(() =>
    typeof window !== "undefined" ? window.location.search.replace(/^\?/, "") : "",
  );
  const [isOpen, setIsOpen] = useState(false);
  // Other pages can hand IVY a suggestion: it opens with that text ready to send.
  const [seed, setSeed] = useState<{ text: string; at: number } | null>(null);
  useEffect(() => {
    const onAsk = (event: Event) => {
      const text = String((event as CustomEvent).detail || "").trim();
      if (!text) return;
      setSeed({ text, at: Date.now() });
      setIsOpen(true);
    };
    window.addEventListener(ASK_IVY_EVENT, onAsk);
    return () => window.removeEventListener(ASK_IVY_EVENT, onAsk);
  }, []);
  const [expanded, setExpanded] = useState(readPanelExpandedDefault);
  const [showIntro, setShowIntro] = useState(false);
  const [showTips, setShowTips] = useState(false);
  const [fabTipVisible, setFabTipVisible] = useState(false);
  const [idleMs, setIdleMs] = useState(0);

  const roleOk = !!user?.role && IVY_FAB_ROLES.has(user.role);
  // Include query string so tabs like /maintenance?tab=work-orders resolve correctly
  const page = useMemo(() => {
    return resolveIvyPageContext(search ? `${location}?${search}` : location);
  }, [location, search]);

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

  const attentionQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (page.pageKey) params.set("pageKey", page.pageKey);
    if (page.contextType) params.set("contextType", page.contextType);
    if (page.contextId) params.set("contextId", page.contextId);
    if (page.path) params.set("path", page.path);
    if (page.pageKey === "property" || page.pageKey === "property_form" || page.pageKey === "property_tenants") {
      if (page.contextId) params.set("propertyId", page.contextId);
    }
    const qs = params.toString();
    return qs ? `/api/ivy/attention?${qs}` : "/api/ivy/attention";
  }, [page.pageKey, page.contextType, page.contextId, page.path]);

  const { data: attention, refetch: refetchAttention, isLoading: attentionLoading } = useQuery<{
    highCount?: number;
    total?: number;
    items?: DockAttentionItem[];
  }>({
    queryKey: ["/api/ivy/attention", attentionQuery],
    queryFn: async () => (await apiRequest("GET", attentionQuery)).json(),
    enabled: roleOk && !!status?.enabled,
    refetchInterval: 60_000,
    staleTime: 30_000,
    retry: false,
  });

  useEffect(() => {
    if (!roleOk || !status?.enabled) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void refetchAttention();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [roleOk, status?.enabled, refetchAttention]);

  const highCount = Math.max(0, Number(attention?.highCount || 0));
  const badgeLabel = highCount > 9 ? "9+" : highCount > 0 ? String(highCount) : null;
  const attentionItems = Array.isArray(attention?.items) ? attention!.items! : [];

  useEffect(() => {
    const syncSearch = () => {
      const next = window.location.search.replace(/^\?/, "");
      setSearch((prev) => (prev === next ? prev : next));
    };
    syncSearch();
    window.addEventListener("popstate", syncSearch);
    const timer = window.setInterval(syncSearch, 400);
    return () => {
      window.removeEventListener("popstate", syncSearch);
      window.clearInterval(timer);
    };
  }, [location]);

  useEffect(() => {
    if (!roleOk || !status?.enabled) return;
    setShowIntro(shouldShowIvyIntro());
    setShowTips(shouldShowIvyTips());
  }, [roleOk, status?.enabled]);

  useEffect(() => {
    if (isOpen) {
      setIdleMs(0);
      return;
    }
    const t = window.setInterval(() => setIdleMs((ms) => ms + 5_000), 5_000);
    return () => window.clearInterval(t);
  }, [isOpen]);

  const fabMood = deriveIvyMood({ highCount, idleMs });
  const fabState = moodToCharacterState(fabMood);
  const showFabTip = fabTipVisible && !showTips;

  if (!roleOk) return null;

  return (
    <>
      {showIntro ? (
        <IvyIntro
          open
          onDone={() => {
            setShowIntro(false);
            setShowTips(shouldShowIvyTips());
          }}
        />
      ) : null}

      {!isOpen ? (
        <div className="pointer-events-none fixed bottom-6 right-6 z-[99999]">
          <span
            className={cn(
              "absolute bottom-full right-0 mb-2 w-max max-w-[200px] rounded-2xl bg-[color:var(--brand-deep-navy)] px-3 py-2 text-left text-xs text-white shadow-lg",
              "pointer-events-none transition-opacity duration-150",
              showFabTip ? "opacity-100" : "opacity-0",
            )}
            data-testid="ivy-fab-tip"
            aria-hidden
          >
            <span className="font-medium">Hi, I&apos;m IVY.</span>
            <span className="mt-0.5 block text-white/80">Ask me anything about operations.</span>
          </span>
          <button
            type="button"
            onClick={() => {
              setFabTipVisible(false);
              setIsOpen(true);
            }}
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse") setFabTipVisible(true);
            }}
            onPointerLeave={() => setFabTipVisible(false)}
            onFocus={(event) => {
              if (event.currentTarget.matches(":focus-visible")) setFabTipVisible(true);
            }}
            onBlur={() => setFabTipVisible(false)}
            className={cn(
              "pointer-events-auto relative h-[4.75rem] w-[4.75rem] rounded-full",
              "flex items-center justify-center overflow-visible",
              "bg-gradient-to-b from-white via-[color:var(--brand-mist,#e5f8f7)] to-[#d7f3f1]",
              "border-[3px] border-white",
              "shadow-[0_10px_28px_rgba(0,51,78,0.18),0_2px_8px_rgba(0,189,184,0.18),inset_0_1px_0_rgba(255,255,255,0.9)]",
              "cursor-pointer transition-transform duration-200 hover:scale-105",
              "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/25",
            )}
            style={{ minWidth: 76, minHeight: 76 }}
            data-testid="button-ivy-open"
            aria-label={
              badgeLabel
                ? `Open IVY Digital Employee. ${badgeLabel} high-priority items need attention.`
                : "Open IVY Digital Employee. Hi, I'm IVY. Ask me anything about operations."
            }
          >
            <span
              className="pointer-events-none absolute inset-1 rounded-full bg-[radial-gradient(circle_at_35%_28%,rgba(255,255,255,0.95),transparent_55%)]"
              aria-hidden
            />
            <span className="relative z-[1] drop-shadow-[0_2px_4px_rgba(0,51,78,0.12)]">
              <IvyCharacter state={fabState} size="lg" />
            </span>
            {badgeLabel ? (
              <span
                className="absolute -top-0.5 -right-0.5 z-[2] min-w-[1.35rem] h-5 px-1.5 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center border-2 border-white shadow-md"
                data-testid="ivy-fab-badge"
              >
                {badgeLabel}
              </span>
            ) : (
              <span className="absolute bottom-1 right-1 z-[2] h-3 w-3 rounded-full border-2 border-white bg-[color:var(--brand-success)] shadow-sm" />
            )}
          </button>
        </div>
      ) : null}

      {/* Attention items are announced by the badge only, so nothing covers the page; they open in the panel. */}
      {status?.enabled && !isOpen && !showIntro && showTips ? (
        <IvyTips visible onDismiss={() => setShowTips(false)} />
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
        attentionItems={attentionItems}
        attentionTotal={attention?.total}
        attentionLoading={attentionLoading}
        seed={seed}
      />
    </>
  );
}
