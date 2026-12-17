import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { IvyCharacter } from "@/components/ivy/IvyCharacter";
import { IvyDockBubble } from "@/components/ivy/IvyDockBubble";

const INTRO_KEY = "ivy-intro-seen";
const TIPS_KEY = "ivy-tips-seen";

const TIPS = [
  "Ask IVY about overdue inspections or urgent maintenance.",
  "Use Tools → Instruct to preview a change before it runs.",
  "The badge on IVY shows high-priority items needing attention.",
];

export function shouldShowIvyIntro(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (sessionStorage.getItem(INTRO_KEY)) return false;
  } catch {
    return false;
  }
  if (window.innerWidth < 768) return false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  return true;
}

export function shouldShowIvyTips(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (localStorage.getItem(TIPS_KEY)) return false;
  } catch {
    return false;
  }
  // Tips when intro is skipped (mobile / reduced motion) or after intro
  return !shouldShowIvyIntro();
}

type IntroProps = {
  open: boolean;
  onDone: () => void;
};

export function IvyIntro({ open, onDone }: IntroProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
    };
    window.addEventListener("keydown", onKey);
    const timer = window.setTimeout(finish, 10_000);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const finish = () => {
    try {
      sessionStorage.setItem(INTRO_KEY, "1");
    } catch {
      /* ignore */
    }
    onDone();
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-label="Meet IVY"
      data-testid="ivy-intro"
      onClick={finish}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-border bg-background p-6 shadow-2xl text-center space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <IvyCharacter state="listening" size="xl" />
        <h2 className="text-lg font-semibold">Meet IVY</h2>
        <p className="text-sm text-muted-foreground">
          Your digital employee for property operations — ask questions, preview
          actions, and keep an eye on what needs attention.
        </p>
        <Button type="button" onClick={finish} data-testid="ivy-intro-skip">
          Get started
        </Button>
      </div>
    </div>
  );
}

type TipsProps = {
  visible: boolean;
  onDismiss: () => void;
};

export function IvyTips({ visible, onDismiss }: TipsProps) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (!visible) return;
    const t = window.setInterval(() => {
      setIndex((i) => {
        if (i >= TIPS.length - 1) {
          window.clearInterval(t);
          return i;
        }
        return i + 1;
      });
    }, 5500);
    return () => window.clearInterval(t);
  }, [visible]);

  if (!visible) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(TIPS_KEY, "1");
    } catch {
      /* ignore */
    }
    onDismiss();
  };

  return (
    <div className="fixed bottom-24 right-6 z-[99997]">
      <IvyDockBubble
        testId="ivy-tips"
        eyebrow={`Tip ${index + 1} of ${TIPS.length}`}
        title={TIPS[index]}
        hint="Got it? Dismiss anytime"
        onDismiss={dismiss}
        dismissLabel="Dismiss tip"
      />
    </div>
  );
}
