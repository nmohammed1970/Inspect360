import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Label } from "@/components/ui/label";
import { BlockSelect, formatBlockOptionLabel } from "@/components/SearchableSelect";
import { useAuth } from "@/hooks/useAuth";

export type BmBlockOption = {
  id: string;
  name: string;
  address?: string | null;
  reference?: string | null;
};

export function useBmBlocks() {
  const { user } = useAuth();
  return useQuery<BmBlockOption[]>({
    queryKey: ["/api/blocks", "summary", "bm"],
    queryFn: async () => {
      const res = await fetch("/api/blocks?summary=1", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load blocks");
      return res.json();
    },
    enabled: !!user?.organizationId,
  });
}

export function useBmBlockLabelMap(blocks: BmBlockOption[] | undefined) {
  return useMemo(() => {
    const map = new Map<string, string>();
    for (const b of blocks || []) {
      map.set(b.id, formatBlockOptionLabel(b));
    }
    return map;
  }, [blocks]);
}

type BmBlockSelectProps = {
  value: string;
  onValueChange: (blockId: string) => void;
  label?: string;
  optional?: boolean;
  disabled?: boolean;
  className?: string;
  "data-testid"?: string;
};

/** Searchable block picker for BM screens — shows alphanumeric code + name. */
export function BmBlockSelect({
  value,
  onValueChange,
  label = "Block",
  optional = false,
  disabled,
  className,
  "data-testid": testId = "bm-select-block",
}: BmBlockSelectProps) {
  const { data: blocks = [], isLoading } = useBmBlocks();

  return (
    <div className={className ? `space-y-2 ${className}` : "space-y-2"}>
      <Label>{label}</Label>
      <BlockSelect
        blocks={blocks}
        value={value}
        onValueChange={onValueChange}
        allowNone={optional}
        noneLabel={optional ? "All blocks / none" : "None"}
        noneValue=""
        disabled={disabled || isLoading}
        placeholder={isLoading ? "Loading blocks…" : "Search or select block"}
        data-testid={testId}
      />
    </div>
  );
}
