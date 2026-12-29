import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { SearchableSelect, type SearchableSelectOption } from "@/components/SearchableSelect";
import { Label } from "@/components/ui/label";
import { apiRequest } from "@/lib/queryClient";

const getJson = async (url: string) => (await apiRequest("GET", url)).json();

const shortDate = (value?: string | null) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : null;
};

const words = (value?: string | null) => String(value ?? "").replace(/_/g, " ");

const joined = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(" · ");

/** Every open and closed Inbox case, newest first. Stops at 500 so a long history can't stall the page. */
async function loadCases() {
  const items: any[] = [];
  let cursor: string | null = null;
  do {
    const query: string = new URLSearchParams({
      view: "all",
      includeClosed: "1",
      limit: "100",
      ...(cursor ? { cursor } : {}),
    }).toString();
    const page: any = await getJson(`/api/communications/cases?${query}`);
    items.push(...(page.items ?? []));
    cursor = page.nextCursor ?? null;
  } while (cursor && items.length < 500);
  return items;
}

type Source = {
  key: (blockId: string) => unknown[];
  load: (blockId: string) => Promise<any[]>;
  toOption: (row: any) => SearchableSelectOption;
  needsBlock?: boolean;
  empty: string;
};

const SOURCES = {
  compliance: {
    key: (blockId) => ["/api/blocks", blockId, "compliance"],
    load: (blockId) => getJson(`/api/blocks/${blockId}/compliance`),
    toOption: (d) => ({
      value: d.id,
      label: joined(d.documentType || "Document", d.expiryDate ? `expires ${shortDate(d.expiryDate)}` : null),
    }),
    needsBlock: true,
    empty: "This block has no compliance documents yet.",
  },
  inspection: {
    key: (blockId) => ["/api/blocks", blockId, "inspections"],
    load: (blockId) => getJson(`/api/blocks/${blockId}/inspections`),
    toOption: (i) => ({
      value: i.id,
      label: joined(i.templateName || "Inspection", i.propertyName, shortDate(i.scheduledDate)),
    }),
    needsBlock: true,
    empty: "This block has no inspections yet.",
  },
  buildingDocument: {
    key: (blockId) => ["/api/block-management/documents", blockId || "all"],
    load: (blockId) =>
      getJson(`/api/block-management/documents${blockId ? `?blockId=${encodeURIComponent(blockId)}` : ""}`),
    toOption: (d) => ({ value: d.id, label: d.title || "Untitled document" }),
    empty: "No building documents yet.",
  },
  project: {
    key: () => ["/api/block-management/projects"],
    load: () => getJson("/api/block-management/projects"),
    toOption: (p) => ({ value: p.id, label: p.title || "Untitled project" }),
    empty: "No major works projects found.",
  },
  job: {
    key: () => ["/api/maintenance", "bm-picker"],
    load: () => getJson("/api/maintenance"),
    toOption: (m) => ({ value: m.id, label: joined(m.title, words(m.status), shortDate(m.createdAt)) }),
    empty: "No maintenance jobs found.",
  },
  case: {
    key: () => ["/api/communications/cases", "bm-picker"],
    load: loadCases,
    toOption: (c) => ({ value: c.id, label: joined(c.reference, c.subject) }),
    empty: "No Inbox cases found.",
  },
} satisfies Record<string, Source>;

/** Choose an existing record by name, instead of typing its ID. */
export function BmRecordPicker({
  source,
  label,
  value,
  onValueChange,
  blockId = "",
  "data-testid": testId,
}: {
  source: keyof typeof SOURCES;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  /** Only show records of this block. */
  blockId?: string;
  "data-testid"?: string;
}) {
  const config: Source = SOURCES[source];
  const { data, isLoading, isError } = useQuery<any[]>({
    queryKey: config.key(blockId),
    queryFn: () => config.load(blockId),
    enabled: !config.needsBlock || !!blockId,
    retry: false,
  });

  const options = useMemo(() => {
    let rows = Array.isArray(data) ? data : [];
    // Projects and jobs come for every block: narrow them here. Jobs on a flat carry no block, so keep those.
    if (blockId && !config.needsBlock) rows = rows.filter((r) => !r.blockId || r.blockId === blockId);
    const list = rows.map(config.toOption);
    if (value && !list.some((o) => o.value === value)) list.unshift({ value, label: "Linked record" });
    return list;
  }, [data, blockId, value, config]);

  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <SearchableSelect
        options={options}
        value={value}
        onValueChange={onValueChange}
        allowNone
        noneLabel={isLoading ? "Loading…" : "None"}
        emptyText={isError ? "This list isn't available to you." : config.empty}
        searchPlaceholder="Search by name…"
        sortAlphabetically={false}
        data-testid={testId}
      />
    </div>
  );
}
