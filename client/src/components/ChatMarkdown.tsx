import { Fragment, type ReactNode } from "react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { isChatFollowUpPrompt } from "@/lib/chatFollowUp";

type ChatMarkdownProps = {
  content: string;
  className?: string;
  /** When true, use inverted (light-on-dark) styles for user bubbles */
  inverted?: boolean;
  /** Called after an in-app markdown link is clicked, e.g. to close the IVY panel. */
  onInternalNavigate?: () => void;
};

function isInternalHref(href: string): boolean {
  return /^\/(?!\/)/.test(href);
}

function isSafeHref(href: string): boolean {
  return isInternalHref(href) || href.startsWith("https://") || href.startsWith("http://");
}

/** Render common AI markdown: **bold**, *italic*, `code`, lists, headers, links. */
export function ChatMarkdown({ content, className, inverted, onInternalNavigate }: ChatMarkdownProps) {
  const lines = (content || "").replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let listBuf: { ordered: boolean; items: string[] } | null = null;

  const flushList = () => {
    if (!listBuf) return;
    const findingRows = listBuf.items.map(parseFindingLine);
    const allFindings = findingRows.every((r) => r.kind === "finding");

    if (!listBuf.ordered && allFindings) {
      blocks.push(
        <ul key={`findings-${blocks.length}`} className="my-2 space-y-2 list-none pl-0">
          {findingRows.map((row, idx) =>
            row.kind === "finding" ? (
              <li
                key={idx}
                className="rounded-xl border border-border/60 bg-muted/35 px-3 py-2.5 space-y-1"
              >
                {row.location ? (
                  <p className="text-[11px] font-medium text-muted-foreground">
                    {renderInline(row.location, inverted, onInternalNavigate)}
                  </p>
                ) : null}
                <p className="text-sm font-semibold leading-snug text-foreground">
                  {renderInline(row.title, inverted, onInternalNavigate)}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {row.status ? (
                    <span
                      className={cn(
                        "inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                        statusTone(row.status),
                      )}
                    >
                      {humanizeStatus(row.status)}
                    </span>
                  ) : null}
                  {row.updatedAt ? (
                    <span className="text-[11px] text-muted-foreground">
                      Updated {formatAskDate(row.updatedAt)}
                    </span>
                  ) : null}
                </div>
              </li>
            ) : null,
          )}
        </ul>,
      );
      listBuf = null;
      return;
    }

    const Tag = listBuf.ordered ? "ol" : "ul";
    blocks.push(
      <Tag
        key={`list-${blocks.length}`}
        className={cn(
          "my-1.5 space-y-1.5 pl-5",
          listBuf.ordered ? "list-decimal" : "list-disc",
        )}
      >
        {listBuf.items.map((item, idx) => {
          const followUp = !inverted && isChatFollowUpPrompt(item);
          return (
            <li
              key={idx}
              className={cn("leading-relaxed", followUp && "ivy-follow-up")}
              data-follow-up={followUp ? "true" : undefined}
            >
              {renderInline(item, inverted, onInternalNavigate)}
            </li>
          );
        })}
      </Tag>,
    );
    listBuf = null;
  };

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      flushList();
      blocks.push(<div key={`br-${i}`} className="h-2" />);
      i += 1;
      continue;
    }

    const orderedMatch = trimmed.match(/^(\d+)\.\s+(.*)$/);
    const bulletMatch = trimmed.match(/^[-*+]\s+(.*)$/);
    if (orderedMatch || bulletMatch) {
      const ordered = !!orderedMatch;
      const text = orderedMatch ? orderedMatch[2] : bulletMatch![1];
      if (!listBuf || listBuf.ordered !== ordered) {
        flushList();
        listBuf = { ordered, items: [] };
      }
      listBuf.items.push(text);
      i += 1;
      continue;
    }

    flushList();

    const heading = trimmed.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2];
      const headingClass =
        level === 1
          ? "text-[15px] font-semibold mt-1.5 mb-1"
          : level === 2
            ? "text-sm font-semibold mt-1.5 mb-1"
            : "text-sm font-semibold mt-1 mb-0.5";
      blocks.push(
        <p key={`h-${i}`} className={headingClass}>
          {renderInline(text, inverted, onInternalNavigate)}
        </p>,
      );
      i += 1;
      continue;
    }

    // Emphasise summary / key-findings lead-ins even without #
    if (/^(summary|key findings)\b/i.test(trimmed.replace(/[*_]/g, ""))) {
      blocks.push(
        <p key={`lead-${i}`} className="text-sm font-semibold text-foreground mt-1 mb-1">
          {renderInline(trimmed, inverted, onInternalNavigate)}
        </p>,
      );
      i += 1;
      continue;
    }

    const followUp = !inverted && isChatFollowUpPrompt(trimmed);
    blocks.push(
      <p
        key={`p-${i}`}
        className={cn(
          "my-0.5 leading-relaxed",
          followUp && "ivy-follow-up",
        )}
        data-follow-up={followUp ? "true" : undefined}
      >
        {renderInline(trimmed, inverted, onInternalNavigate)}
      </p>,
    );
    i += 1;
  }

  flushList();

  return (
    <div
      className={cn(
        "text-sm break-words [&_strong]:font-semibold [&_em]:italic",
        inverted && "[&_code]:bg-white/20 [&_a]:underline [&_a]:text-inherit",
        !inverted && "[&_code]:bg-black/10 [&_a]:text-primary [&_a]:underline",
        className,
      )}
    >
      {blocks}
    </div>
  );
}

type FindingRow =
  | {
      kind: "finding";
      location?: string;
      title: string;
      status?: string;
      updatedAt?: string;
    }
  | { kind: "plain"; text: string };

const RECORD_STATUS = /^(in[_\s-]?progress|open|delayed|urgent|pending|completed|closed|new|assigned|overdue|expired|resolved)\b/i;

function parseFindingLine(raw: string): FindingRow {
  const text = String(raw || "").trim();
  // **Location:** Title (status) (updated at DATE)
  const withLoc = text.match(
    /^\*\*(.+?):\*\*\s*(.+?)(?:\s*\(([^)]+)\))?(?:\s*\(updated at\s*([^)]+)\))?$/i,
  );
  // Only a known status or a saved-on date makes it a record card. "**3 urgent jobs:** … (27 Dec)" is an ordinary bullet.
  if (withLoc && (RECORD_STATUS.test(withLoc[3] || "") || withLoc[4])) {
    const maybeStatus = withLoc[3];
    const looksLikeStatus =
      !!maybeStatus &&
      !/^updated at/i.test(maybeStatus) &&
      maybeStatus.length < 40 &&
      !/\d{4}-\d{2}-\d{2}/.test(maybeStatus);
    return {
      kind: "finding",
      location: withLoc[1].trim(),
      title: withLoc[2].trim(),
      status: looksLikeStatus ? maybeStatus : undefined,
      updatedAt: withLoc[4]?.trim() || (!looksLikeStatus ? maybeStatus : undefined),
    };
  }

  // Title (status) (updated at DATE)
  const plain = text.match(
    /^(.+?)(?:\s*\(([^)]+)\))?(?:\s*\(updated at\s*([^)]+)\))?$/i,
  );
  if (plain && (plain[2] || plain[3]) && plain[1].length < 120) {
    const status = plain[2];
    const looksLikeStatus =
      !!status &&
      status.length < 40 &&
      RECORD_STATUS.test(status);
    if (looksLikeStatus || plain[3]) {
      return {
        kind: "finding",
        title: plain[1].replace(/\*\*/g, "").trim(),
        status: looksLikeStatus ? status : undefined,
        updatedAt: plain[3]?.trim(),
      };
    }
  }

  return { kind: "plain", text };
}

function humanizeStatus(status: string): string {
  return status.replace(/[_-]+/g, " ").trim();
}

function statusTone(status: string): string {
  const s = status.toLowerCase();
  if (/(urgent|safety|overdue|delayed|expired|critical)/.test(s)) {
    return "bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300";
  }
  if (/(progress|pending|assigned|open|new)/.test(s)) {
    return "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200";
  }
  if (/(complete|closed|done|resolved)/.test(s)) {
    return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300";
  }
  return "bg-muted text-muted-foreground";
}

function formatAskDate(value: string): string {
  const d = new Date(value);
  if (!Number.isNaN(d.getTime())) {
    return d.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }
  return value;
}

function renderInline(text: string, inverted?: boolean, onInternalNavigate?: () => void): ReactNode[] {
  const pattern =
    /(\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`|\*([^*]+)\*|_([^_]+)_)/g;
  const nodes: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) {
      nodes.push(<Fragment key={`t-${key++}`}>{text.slice(last, match.index)}</Fragment>);
    }

    if (match[2] && match[3] && isSafeHref(match[3])) {
      const href = match[3];
      const label = match[2];
      nodes.push(
        isInternalHref(href) ? (
          <Link
            key={`a-${key++}`}
            href={href}
            onClick={() => onInternalNavigate?.()}
            className={inverted ? "underline" : undefined}
          >
            {label}
          </Link>
        ) : (
          <a
            key={`a-${key++}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={inverted ? "underline" : undefined}
          >
            {label}
          </a>
        ),
      );
    } else if (match[2] && match[3]) {
      nodes.push(<Fragment key={`t-${key++}`}>{match[2]}</Fragment>);
    } else if (match[4] || match[5]) {
      nodes.push(<strong key={`b-${key++}`}>{match[4] || match[5]}</strong>);
    } else if (match[6]) {
      nodes.push(
        <code key={`c-${key++}`} className="rounded px-1 py-0.5 text-[0.85em] font-mono">
          {match[6]}
        </code>,
      );
    } else if (match[7] || match[8]) {
      nodes.push(<em key={`i-${key++}`}>{match[7] || match[8]}</em>);
    }

    last = match.index + match[0].length;
  }

  if (last < text.length) {
    nodes.push(<Fragment key={`t-${key++}`}>{text.slice(last)}</Fragment>);
  }

  return nodes.length > 0 ? nodes : [text];
}
