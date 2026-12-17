import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { IvyMood } from "@/components/ivy/deriveIvyMood";

export type IvyCharacterState = IvyMood;

const STATE_LABEL: Record<IvyCharacterState, string> = {
  idle: "Ivy is idle",
  listening: "Ivy is listening",
  working: "Ivy is working",
  completed: "Ivy completed a task",
  needs_decision: "Ivy needs a decision",
  urgent: "Ivy flagged something urgent",
  paused: "Ivy automation is paused",
  thinking: "Ivy is thinking",
  cheering: "Ivy is cheering",
  alert: "Ivy has an alert",
  oops: "Ivy hit a snag",
  sleepy: "Ivy is resting",
};

type IdleBeat = "none" | "glance-l" | "glance-r" | "look-up" | "tilt" | "wiggle" | "hop";

type Props = {
  state?: IvyCharacterState;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
  showStatusText?: boolean;
  /** When false, skip IntersectionObserver offscreen pause (default true). */
  pauseWhenOffscreen?: boolean;
};

const SIZE_PX = { sm: 40, md: 48, lg: 76, xl: 96 } as const;

const IDLE_BEATS: IdleBeat[] = [
  "glance-l",
  "glance-r",
  "look-up",
  "tilt",
  "wiggle",
  "hop",
  "none",
  "none",
];

/**
 * IVY artwork kept; motion system mirrors Charlie/Pip:
 * hop → body breathe (squash/stretch) → lean + idle beats + mood FX.
 */
function IvySvg({
  className,
  mood,
  idleBeat,
  blinking,
}: {
  className?: string;
  mood: IvyCharacterState;
  idleBeat: IdleBeat;
  blinking: boolean;
}) {
  const showThink = mood === "thinking" || mood === "working";
  const showSparkle = mood === "cheering" || mood === "completed";
  const showAlert = mood === "alert" || mood === "urgent";
  const showSweat = mood === "oops";
  const showZz = mood === "sleepy";

  return (
    <svg
      viewBox="0 0 100 100"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("ivy-char-svg h-full w-full", className)}
      aria-hidden
      focusable="false"
      data-mood={mood}
      data-idle={idleBeat === "none" ? undefined : idleBeat}
      data-blink={blinking ? "true" : undefined}
    >
      {/* Soft ground shadow — Charlie pip-shadow */}
      <ellipse className="ivy-char-shadow" cx="50" cy="94" rx="22" ry="4.5" />

      <g className="ivy-char-hop">
        <g className="ivy-char-body">
          <g className="ivy-char-lean">
            {/* Leaves / hair */}
            <path
              d="M49 28Q28 6 18 14Q19 31 49 33M51 28Q63 5 82 15Q78 31 51 34"
              fill="#00bdb8"
            />
            <path d="M49 30Q49 17 67 15" fill="none" stroke="#008b89" strokeWidth="3" />

            {/* Head shell */}
            <rect x="14" y="28" width="72" height="51" rx="22" fill="#00bdb8" />
            <rect x="20" y="34" width="60" height="39" rx="16" fill="#e5f8f7" />

            {/* Soft highlight */}
            <ellipse cx="34" cy="42" rx="10" ry="5" fill="#fff" opacity="0.35" />

            {/* Eyes */}
            <g className="ivy-char-eye ivy-char-eye--left">
              <ellipse cx="36" cy="50" rx="4.5" ry="6" fill="#00334e" />
              <circle className="ivy-char-pupil-glint" cx="34.5" cy="48" r="1.2" fill="#fff" />
            </g>
            <g className="ivy-char-eye ivy-char-eye--right">
              <ellipse cx="64" cy="50" rx="4.5" ry="6" fill="#00334e" />
              <circle className="ivy-char-pupil-glint" cx="62.5" cy="48" r="1.2" fill="#fff" />
            </g>

            {/* Smile variants via stroke path */}
            <path
              className="ivy-char-mouth"
              d="M43 60Q50 67 57 60"
              fill="none"
              stroke="#00334e"
              strokeWidth="2.5"
              strokeLinecap="round"
            />

            {/* Cheeks */}
            <circle className="ivy-char-cheek" cx="29" cy="61" r="3.5" fill="#8adbd7" />
            <circle className="ivy-char-cheek" cx="71" cy="61" r="3.5" fill="#8adbd7" />

            {/* Body */}
            <rect x="35" y="75" width="30" height="17" rx="8" fill="#007e86" />

            {/* Arms — left = screen-left (character's right); right = screen-right (character's left) */}
            <path
              className="ivy-char-arm ivy-char-arm--left"
              d="M38 82L36.5 83"
              stroke="#00bdb8"
              strokeWidth="5"
              strokeLinecap="round"
            />
            <path
              className="ivy-char-arm ivy-char-arm--right"
              d="M64 82L67 80"
              stroke="#00bdb8"
              strokeWidth="5"
              strokeLinecap="round"
            />

            {/* Mood FX */}
            {showThink ? (
              <g className="ivy-char-fx ivy-char-fx--think" aria-hidden>
                <circle cx="78" cy="22" r="2.2" />
                <circle cx="84" cy="16" r="2.8" />
                <circle cx="90" cy="10" r="3.4" />
              </g>
            ) : null}
            {showSparkle ? (
              <g className="ivy-char-fx ivy-char-fx--sparkle" aria-hidden>
                <path d="M18 18l1.5 3.5L23 23l-3.5 1.5L18 28l-1.5-3.5L13 23l3.5-1.5z" />
                <path d="M82 14l1.2 2.8L86 18l-2.8 1.2L82 22l-1.2-2.8L78 18l2.8-1.2z" />
              </g>
            ) : null}
            {showAlert ? (
              <g className="ivy-char-fx ivy-char-fx--alert" aria-hidden>
                <path d="M50 8l3 8h-6z" />
              </g>
            ) : null}
            {showSweat ? (
              <ellipse className="ivy-char-fx ivy-char-fx--sweat" cx="78" cy="36" rx="2.2" ry="3.2" />
            ) : null}
            {showZz ? (
              <g className="ivy-char-fx ivy-char-fx--zz" aria-hidden>
                <text x="72" y="20">
                  z
                </text>
                <text x="80" y="12">
                  z
                </text>
              </g>
            ) : null}
          </g>
        </g>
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
  const [idleBeat, setIdleBeat] = useState<IdleBeat>("none");
  const [blinking, setBlinking] = useState(false);
  const [waking, setWaking] = useState(false);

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

  // Charlie-style idle micro-beats when resting
  useEffect(() => {
    if (reduceMotion || offscreen || state !== "idle") {
      setIdleBeat("none");
      return;
    }
    let cancelled = false;
    const schedule = () => {
      const delay = 2800 + Math.random() * 3200;
      return window.setTimeout(() => {
        if (cancelled) return;
        const next = IDLE_BEATS[Math.floor(Math.random() * IDLE_BEATS.length)]!;
        setIdleBeat(next);
        window.setTimeout(() => {
          if (!cancelled) setIdleBeat("none");
          if (!cancelled) scheduleRef = schedule();
        }, next === "hop" || next === "wiggle" ? 800 : 1200);
      }, delay);
    };
    let scheduleRef = schedule();
    return () => {
      cancelled = true;
      window.clearTimeout(scheduleRef);
    };
  }, [state, reduceMotion, offscreen]);

  // Occasional blink (Charlie data-blink)
  useEffect(() => {
    if (reduceMotion || offscreen || state === "sleepy" || state === "paused") {
      setBlinking(false);
      return;
    }
    let cancelled = false;
    const tick = () => {
      const delay = 3200 + Math.random() * 4000;
      return window.setTimeout(() => {
        if (cancelled) return;
        setBlinking(true);
        window.setTimeout(() => {
          if (!cancelled) setBlinking(false);
          if (!cancelled) timer = tick();
        }, 140);
      }, delay);
    };
    let timer = tick();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [state, reduceMotion, offscreen]);

  // Wake stretch when leaving sleepy (Charlie data-waking)
  const prevState = useRef(state);
  useEffect(() => {
    if (prevState.current === "sleepy" && state !== "sleepy" && !reduceMotion) {
      setWaking(true);
      const t = window.setTimeout(() => setWaking(false), 900);
      prevState.current = state;
      return () => window.clearTimeout(t);
    }
    prevState.current = state;
  }, [state, reduceMotion]);

  const motionPaused = reduceMotion || offscreen;
  const stateClass = `ivy-char--${state.replace(/_/g, "-")}`;

  return (
    <div
      ref={rootRef}
      className={cn("inline-flex flex-col items-center gap-1", className)}
      data-ivy-state={state}
      data-ivy-motion={motionPaused ? "paused" : "running"}
      data-ivy-waking={waking ? "true" : undefined}
    >
      <span
        className={cn(
          "ivy-char relative inline-flex shrink-0 items-center justify-center overflow-visible",
          stateClass,
          motionPaused && "ivy-char--motion-paused",
          waking && "ivy-char--waking",
        )}
        style={{ width: px, height: px }}
        role="img"
        aria-label={STATE_LABEL[state]}
      >
        <IvySvg mood={state} idleBeat={idleBeat} blinking={blinking} />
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
