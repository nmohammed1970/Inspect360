import type { CSSProperties, ReactNode } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Parts shared by the pages in Requirements/inspector-portal-handoff. Styles: styles/portal-page.css. */

export type Look = { bg: string; fg: string; ac: string; icon: LucideIcon };
export const PLAIN_LOOK = { bg: "#FFFFFF", fg: "#2E4566", ac: "#C9D4E0" };

export const colours = ({ bg, fg, ac }: Omit<Look, "icon">) => ({ "--bg": bg, "--fg": fg, "--ac": ac }) as CSSProperties;
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

export function Tag({ look, children }: { look: Look; children: ReactNode }) {
  return (
    <span className="pp-tag" style={colours(look)}>
      <look.icon aria-hidden />
      {children}
    </span>
  );
}

/** A native select whose first option, "all", means no filter. */
export function FilterSelect({ label, icon: Icon, value, allLabel, onChange, testId, children }: {
  label: string;
  icon: LucideIcon;
  value: string;
  allLabel: string;
  onChange: (value: string) => void;
  testId: string;
  children: ReactNode;
}) {
  return (
    <label className={cn("pp-select", value !== "all" && "is-set")} title={label}>
      <Icon aria-hidden />
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} data-testid={testId}>
        <option value="all">{allLabel}</option>
        {children}
      </select>
      <ChevronDown className="pp-chevron" aria-hidden />
    </label>
  );
}

export type Tile<T extends string = string> = { value: T; label: string; note: string; count: number; look: Look };

/** Counts that filter the list below them. */
export function Tiles<T extends string>({ label, tiles, value, onChange, testId }: {
  label: string;
  tiles: Tile<T>[];
  value: T;
  onChange: (value: T) => void;
  testId: string;
}) {
  return (
    <div className="pp-tiles" role="group" aria-label={label}>
      {tiles.map((tile) => (
        <button
          key={tile.value}
          type="button"
          className={cn("pp-tile", value === tile.value && "is-on")}
          aria-pressed={value === tile.value}
          onClick={() => onChange(tile.value)}
          data-testid={`${testId}-${tile.value}`}
        >
          <span className="pp-tile-icon" style={colours(tile.look)}><tile.look.icon aria-hidden /></span>
          <span className="min-w-0">
            <span className="pp-tile-label">{tile.label}</span>
            <span className="pp-tile-note">{tile.note}</span>
          </span>
          <span className="pp-tile-count">{tile.count.toLocaleString("en-GB")}</span>
        </button>
      ))}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, text, alert, children }: {
  icon: LucideIcon;
  title: string;
  text: string;
  alert?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="pp-empty" role={alert ? "alert" : undefined}>
      <div className="pp-empty-icon"><Icon aria-hidden /></div>
      <p className="pp-empty-title" data-testid="text-empty-state">{title}</p>
      <p className="pp-empty-text">{text}</p>
      {children}
    </div>
  );
}

/** One step of "what happens next", inside an <ol className="fk-flow">. Styles: styles/feedback.css. */
export function FlowStep({ step, icon: Icon, title, text }: { step: number; icon: LucideIcon; title: string; text: string }) {
  return (
    <li>
      <span className="fk-flow-icon"><Icon aria-hidden /><b aria-hidden>{step}</b></span>
      <p>{title}</p>
      <p>{text}</p>
    </li>
  );
}
