import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export type IvyCharacterState =
  | "idle"
  | "listening"
  | "working"
  | "completed"
  | "needs_decision"
  | "urgent"
  | "paused";

const STATE_LABEL: Record<IvyCharacterState, string> = {
  idle: "Ivy is idle",
  listening: "Ivy is listening",
  working: "Ivy is working",
  completed: "Ivy completed a task",
  needs_decision: "Ivy needs a decision",
  urgent: "Ivy flagged something urgent",
  paused: "Ivy automation is paused",
};

type Props = {
  state?: IvyCharacterState;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
  showStatusText?: boolean;
  /** When false, skip IntersectionObserver offscreen pause (default true). */
  pauseWhenOffscreen?: boolean;
};

const SIZE_PX = { sm: 40, md: 48, lg: 64, xl: 96 } as const;

/** Spec character paths from ivy-character.svg / ivy-motion-preview.html */
function IvySvg({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("ivy-char-svg h-full w-full", className)}
      aria-hidden
      focusable="false"
    >
      <g className="ivy-char-body">
        {/* Leaves / hair */}
        <path
          d="M49 28Q28 6 18 14Q19 31 49 33M51 28Q63 5 82 15Q78 31 51 34"
          fill="#00bdb8"
        />
        <path
          d="M49 30Q49 17 67 15"
          fill="none"
          stroke="#008b89"
          strokeWidth="3"
        />
        {/* Head shell */}
        <rect x="14" y="28" width="72" height="51" rx="22" fill="#00bdb8" />
        <rect x="20" y="34" width="60" height="39" rx="16" fill="#e5f8f7" />
        {/* Eyes — blink via CSS scaleY */}
        <ellipse
          className="ivy-char-eye"
          cx="36"
          cy="50"
          rx="4.5"
          ry="6"
          fill="#00334e"
        />
        <ellipse
          className="ivy-char-eye"
          cx="64"
          cy="50"
          rx="4.5"
          ry="6"
          fill="#00334e"
        />
        {/* Smile */}
        <path
          className="ivy-char-mouth"
          d="M43 60Q50 67 57 60"
          fill="none"
          stroke="#00334e"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        {/* Cheeks */}
        <circle cx="29" cy="61" r="3.5" fill="#8adbd7" />
        <circle cx="71" cy="61" r="3.5" fill="#8adbd7" />
        {/* Body / arms */}
        <rect x="35" y="75" width="30" height="17" rx="8" fill="#007e86" />
        <path
          className="ivy-char-arm ivy-char-arm--left"
          d="M34 83L25 88"
          stroke="#00bdb8"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <path
          className="ivy-char-arm ivy-char-arm--right"
          d="M66 83L75 78"
          stroke="#00bdb8"
          strokeWidth="5"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}

export function IvyCharacter({
  state = "idle",
  size = "md",
  className,
  showStatusText = false,
  pauseWhenOffscreen = true,
}: Props) {
  const px = SIZE_PX[size];
  const rootRef = useRef<HTMLDivElement>(null);
  const [offscreen, setOffscreen] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduceMotion(mq.matches);
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);

  useEffect(() => {
    if (!pauseWhenOffscreen || typeof IntersectionObserver === "undefined") return;
    const el = rootRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => setOffscreen(!entry.isIntersecting),
      { root: null, threshold: 0.01 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [pauseWhenOffscreen]);

  const motionPaused = reduceMotion || offscreen || state === "paused";

  const stateClass =
    state === "working"
      ? "ivy-char--working"
      : state === "listening"
        ? "ivy-char--listening"
        : state === "urgent"
          ? "ivy-char--urgent"
          : state === "needs_decision"
            ? "ivy-char--decision"
            : state === "completed"
              ? "ivy-char--completed"
              : state === "paused"
                ? "ivy-char--paused"
                : "ivy-char--idle";

  return (
    <div
      ref={rootRef}
      className={cn("inline-flex flex-col items-center gap-1", className)}
      data-ivy-state={state}
      data-ivy-motion={motionPaused ? "paused" : "running"}
    >
      <span
        className={cn(
          "ivy-char relative inline-flex shrink-0 items-center justify-center overflow-visible",
          stateClass,
          motionPaused && "ivy-char--motion-paused",
        )}
        style={{ width: px, height: px }}
        role="img"
        aria-label={STATE_LABEL[state]}
      >
        <IvySvg />
      </span>
      {showStatusText ? (
        <span className="sr-only sm:not-sr-only text-[11px] text-muted-foreground">
          {STATE_LABEL[state]}
        </span>
      ) : (
        <span className="sr-only">{STATE_LABEL[state]}</span>
      )}
    </div>
  );
}
