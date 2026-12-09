import { motion } from "framer-motion";
import { Building2, Building, ClipboardList, Star, Tag as TagIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ContextualLink } from "@/navigation";
import { cn } from "@/lib/utils";

export type PortfolioCardMetric = {
  label: string;
  value: string;
  emphasize?: boolean;
};

export type PortfolioCardTag = {
  id: string;
  name: string;
  color?: string | null;
};

const PASTEL_THEMES = [
  {
    key: "mint",
    header: "bg-gradient-to-br from-emerald-50 via-teal-50 to-cyan-50",
    iconWrap: "bg-white/70 text-teal-700 ring-1 ring-teal-200/60",
    chip: "bg-teal-500/10 text-teal-800 ring-teal-500/20",
    accent: "bg-teal-500",
    ring: "stroke-teal-500",
    ringTrack: "stroke-teal-200/70",
  },
  {
    key: "peach",
    header: "bg-gradient-to-br from-orange-50 via-amber-50 to-yellow-50",
    iconWrap: "bg-white/70 text-amber-700 ring-1 ring-amber-200/60",
    chip: "bg-amber-500/10 text-amber-900 ring-amber-500/20",
    accent: "bg-amber-500",
    ring: "stroke-amber-500",
    ringTrack: "stroke-amber-200/70",
  },
  {
    key: "sky",
    header: "bg-gradient-to-br from-sky-50 via-blue-50 to-indigo-50",
    iconWrap: "bg-white/70 text-sky-700 ring-1 ring-sky-200/60",
    chip: "bg-sky-500/10 text-sky-900 ring-sky-500/20",
    accent: "bg-sky-500",
    ring: "stroke-sky-500",
    ringTrack: "stroke-sky-200/70",
  },
  {
    key: "sand",
    header: "bg-gradient-to-br from-stone-50 via-orange-50/80 to-rose-50",
    iconWrap: "bg-white/70 text-stone-700 ring-1 ring-stone-200/70",
    chip: "bg-rose-500/10 text-rose-900 ring-rose-500/20",
    accent: "bg-rose-400",
    ring: "stroke-rose-400",
    ringTrack: "stroke-rose-200/70",
  },
] as const;

function themeForId(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return PASTEL_THEMES[hash % PASTEL_THEMES.length];
}

function ProgressRing({
  value,
  ringClass,
  trackClass,
}: {
  value: number;
  ringClass: string;
  trackClass: string;
}) {
  const size = 44;
  const stroke = 3.5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative h-11 w-11 shrink-0" aria-label={`${clamped}%`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          className={trackClass}
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          className={ringClass}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[10px] font-semibold text-foreground">
        {clamped}%
      </span>
    </div>
  );
}

type PortfolioEntityCardProps = {
  id: string;
  kind: "property" | "block" | "inspection";
  title: string;
  subtitle?: string | null;
  href: string;
  fromLabel: string;
  /**
   * `media` = photo / pastel placeholder banner (properties & blocks).
   * `compact` = icon chip + accent strip, no image (inspections).
   */
  cover?: "media" | "compact";
  /** Cover / exterior photo — falls back to pastel placeholder icon when missing. */
  imageUrl?: string | null;
  progressPercent?: number | null;
  /** Replaces the progress ring when provided (e.g. status badge). */
  titleAside?: ReactNode;
  rating?: string | number | null;
  metrics?: PortfolioCardMetric[];
  tags?: PortfolioCardTag[];
  /** Extra body content between metrics/tags and footer (AI progress, comments, etc.). */
  body?: ReactNode;
  headerActions?: ReactNode;
  footer?: ReactNode;
  testId?: string;
  className?: string;
};

export function PortfolioEntityCard({
  id,
  kind,
  title,
  subtitle,
  href,
  fromLabel,
  cover,
  imageUrl,
  progressPercent,
  titleAside,
  rating,
  metrics = [],
  tags = [],
  body,
  headerActions,
  footer,
  testId,
  className,
}: PortfolioEntityCardProps) {
  const theme = themeForId(id);
  const Icon = kind === "block" ? Building : kind === "inspection" ? ClipboardList : Building2;
  const coverMode = cover ?? (kind === "inspection" ? "compact" : "media");
  const [imageFailed, setImageFailed] = useState(false);
  const resolvedImage = String(imageUrl || "").trim();
  const showPhoto = coverMode === "media" && !!resolvedImage && !imageFailed;
  const showProgress =
    !titleAside &&
    progressPercent !== null &&
    progressPercent !== undefined &&
    !Number.isNaN(Number(progressPercent));

  return (
    <motion.div
      layout
      whileHover={{ y: -4 }}
      transition={{ type: "spring", stiffness: 380, damping: 28 }}
      className={cn("h-full", className)}
      data-testid={testId}
    >
      <div className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card transition-shadow duration-200 hover:shadow-card-hover">
        {coverMode === "compact" ? (
          <div className={cn("absolute inset-y-0 left-0 w-1", theme.accent)} aria-hidden />
        ) : null}

        {coverMode === "media" ? (
          <div
            className={cn(
              "relative h-36 w-full overflow-hidden sm:h-40",
              !showPhoto && theme.header,
            )}
          >
            <div className="absolute right-2 top-2 z-10 flex items-center gap-0.5">
              {headerActions}
            </div>
            <ContextualLink href={href} fromLabel={fromLabel} className="block h-full w-full">
              {showPhoto ? (
                <img
                  src={resolvedImage}
                  alt={title}
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  loading="lazy"
                  onError={() => setImageFailed(true)}
                  data-testid={`card-image-${id}`}
                />
              ) : (
                <div
                  className="flex h-full w-full items-center justify-center"
                  data-testid={`card-image-placeholder-${id}`}
                >
                  <div
                    className={cn(
                      "flex h-16 w-16 items-center justify-center rounded-2xl shadow-sm backdrop-blur-sm",
                      theme.iconWrap,
                    )}
                  >
                    <Icon className="h-8 w-8" strokeWidth={1.5} />
                  </div>
                </div>
              )}
            </ContextualLink>
            {showPhoto ? (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/25 to-transparent" />
            ) : null}
          </div>
        ) : null}

        <div
          className={cn(
            "flex flex-1 flex-col px-4 pb-4 pt-3",
            coverMode === "compact" && "pl-5",
          )}
        >
          {coverMode === "compact" && headerActions ? (
            <div className="mb-2 flex justify-end gap-0.5">{headerActions}</div>
          ) : null}

          <ContextualLink href={href} fromLabel={fromLabel} className="min-w-0">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                {coverMode === "compact" ? (
                  <div
                    className={cn(
                      "mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1",
                      theme.chip,
                    )}
                  >
                    <Icon className="h-5 w-5" strokeWidth={1.75} />
                  </div>
                ) : null}
                <div className="min-w-0 space-y-0.5">
                  <h3 className="truncate text-base font-semibold tracking-tight text-foreground">
                    {title}
                  </h3>
                  {subtitle ? (
                    <p className="line-clamp-2 text-xs text-muted-foreground">{subtitle}</p>
                  ) : null}
                </div>
              </div>
              {titleAside ? (
                <div className="shrink-0">{titleAside}</div>
              ) : showProgress ? (
                <ProgressRing
                  value={Number(progressPercent)}
                  ringClass={theme.ring}
                  trackClass={theme.ringTrack}
                />
              ) : null}
            </div>
          </ContextualLink>

          {metrics.length > 0 ? (
            <div className="mt-4 grid grid-cols-3 gap-2 border-t border-border/50 pt-3">
              {metrics.slice(0, 3).map((metric) => (
                <div key={metric.label} className="min-w-0 text-center">
                  <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                    {metric.label}
                  </p>
                  <p
                    className={cn(
                      "mt-0.5 truncate text-sm font-semibold text-foreground",
                      metric.emphasize && "text-destructive",
                    )}
                    title={metric.value}
                  >
                    {metric.value}
                  </p>
                </div>
              ))}
            </div>
          ) : null}

          {(rating != null && rating !== "") || tags.length > 0 ? (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {rating != null && rating !== "" ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200/70">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                  {rating}
                </span>
              ) : null}
              {tags.slice(0, 4).map((tag) => (
                <span
                  key={tag.id}
                  className="inline-flex max-w-[7.5rem] items-center gap-1 truncate rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground ring-1 ring-border/60"
                  style={
                    tag.color
                      ? { backgroundColor: `${tag.color}22`, color: undefined }
                      : undefined
                  }
                  data-testid={`tag-${id}-${tag.id}`}
                >
                  <TagIcon className="h-3 w-3 shrink-0 opacity-70" />
                  <span className="truncate">{tag.name}</span>
                </span>
              ))}
              {tags.length > 4 ? (
                <span className="text-[11px] text-muted-foreground">+{tags.length - 4}</span>
              ) : null}
            </div>
          ) : null}

          {body ? <div className="mt-3 space-y-2">{body}</div> : null}

          {footer ? <div className="mt-auto border-t border-border/50 pt-3">{footer}</div> : null}
        </div>
      </div>
    </motion.div>
  );
}
