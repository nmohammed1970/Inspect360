import { useEffect, useMemo, useRef, useState } from "react";
import { apiRequest } from "@/lib/queryClient";
import {
  attentionFingerprint,
  buildIvyDockQueue,
  type DockAttentionItem,
} from "@/components/ivy/ivyDockQueue";
import { IvyDockBubble } from "@/components/ivy/IvyDockBubble";

const SESSION_SUPPRESS_KEY = "ivy-dock-suppressed";
const ROTATE_MS = 5500;

function readSuppressed(): Set<string> {
  try {
    const raw = sessionStorage.getItem(SESSION_SUPPRESS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

function writeSuppressed(ids: Set<string>) {
  try {
    sessionStorage.setItem(SESSION_SUPPRESS_KEY, JSON.stringify([...ids]));
  } catch {
    /* ignore */
  }
}

type Props = {
  items: DockAttentionItem[];
  pageKey?: string | null;
  onOpenPanel: () => void;
  visible: boolean;
  /** Report whether a toast is currently showing (for tip deferral). */
  onActiveChange?: (active: boolean) => void;
};

export function IvyProactiveToast({
  items,
  pageKey,
  onOpenPanel,
  visible,
  onActiveChange,
}: Props) {
  const announcedRef = useRef<Map<string, string>>(new Map());
  const [index, setIndex] = useState(0);
  const [suppressed, setSuppressed] = useState<Set<string>>(() => readSuppressed());
  const [reducedMotion, setReducedMotion] = useState(false);
  const [hidden, setHidden] = useState(
    typeof document !== "undefined" ? document.hidden : false,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);

  useEffect(() => {
    const onVis = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const queue = useMemo(() => {
    const filtered = items.filter((i) => !suppressed.has(i.id));
    return buildIvyDockQueue(filtered, pageKey, announcedRef.current);
  }, [items, pageKey, suppressed]);

  const current = queue[index % Math.max(queue.length, 1)] || null;
  const active = visible && !!current;

  useEffect(() => {
    onActiveChange?.(active);
    return () => onActiveChange?.(false);
  }, [active, onActiveChange]);

  useEffect(() => {
    setIndex(0);
  }, [pageKey, items]);

  useEffect(() => {
    if (!visible || !current || reducedMotion || hidden || queue.length <= 1) return;
    const t = window.setInterval(() => {
      setIndex((i) => (i + 1) % queue.length);
    }, ROTATE_MS);
    return () => window.clearInterval(t);
  }, [visible, current, reducedMotion, hidden, queue.length]);

  useEffect(() => {
    if (!current) return;
    announcedRef.current.set(current.id, attentionFingerprint(current));
  }, [current]);

  if (!active || !current) return null;

  const dismiss = async () => {
    const next = new Set(suppressed);
    next.add(current.id);
    setSuppressed(next);
    writeSuppressed(next);
    if (current.source === "alert") {
      try {
        await apiRequest("POST", `/api/ivy/monitor/alerts/${current.id}/dismiss`, {
          reason: "Dismissed from IVY dock announcement",
        });
      } catch {
        /* best effort — still suppressed in session */
      }
    }
  };

  const advanceOrOpen = () => {
    if (reducedMotion && queue.length > 1) {
      setIndex((i) => (i + 1) % queue.length);
      return;
    }
    onOpenPanel();
  };

  return (
    <div className="fixed bottom-24 right-6 z-[99998]">
      <IvyDockBubble
        testId="ivy-proactive-toast"
        eyebrow={String(current.severity).toUpperCase()}
        title={current.title}
        hint={reducedMotion ? "Click to next · open panel from FAB" : "Tap to open IVY"}
        onBodyClick={advanceOrOpen}
        onDismiss={dismiss}
        dismissLabel="Dismiss announcement"
      />
    </div>
  );
}
