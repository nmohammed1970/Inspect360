import { Cell, Pie, PieChart } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";

const STATUS_COLORS: Record<string, string> = {
  new: "#3378B3",
  triaged: "#F2B84B",
  assigned: "#04C6BD",
  in_progress: "#007e86",
  awaiting_tenant: "#E07A3D",
  awaiting_approval: "#C4922A",
  awaiting_third_party: "#8A6A3B",
  resolved: "#2E8B75",
  closed: "#013765",
  cancelled: "#94A3B8",
  duplicate: "#CBD5E1",
  unknown: "#94A3B8",
};

type CountRow = {
  key: string;
  count: number;
};

function formatChartLabel(value: string): string {
  return value.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

function toChartRows(rows: CountRow[]) {
  return rows
    .filter((row) => row.count > 0)
    .map((row) => ({
      key: row.key,
      name: formatChartLabel(row.key),
      value: row.count,
      fill: STATUS_COLORS[row.key] || STATUS_COLORS.unknown,
    }));
}

function buildConfig(rows: Array<{ key: string; name: string; fill: string }>): ChartConfig {
  return rows.reduce<ChartConfig>((config, row) => {
    return {
      ...config,
      [row.key]: { label: row.name, color: row.fill },
    };
  }, {});
}

export function StatusMixChart({ rows }: { rows: CountRow[] }) {
  const slices = toChartRows(rows);
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const config = buildConfig(slices);

  if (total === 0) {
    return <p className="py-10 text-sm text-muted-foreground">No cases in this window</p>;
  }

  return (
    <div>
      <div className="relative">
      <ChartContainer config={config} className="aspect-auto h-[200px] w-full">
        <PieChart>
          <ChartTooltip content={<ChartTooltipContent hideLabel nameKey="key" />} />
          <Pie
            data={slices}
            dataKey="value"
            nameKey="key"
            innerRadius={62}
            outerRadius={88}
            paddingAngle={2}
            strokeWidth={0}
          >
            {slices.map((slice) => (
              <Cell key={slice.key} fill={slice.fill} />
            ))}
          </Pie>
        </PieChart>
      </ChartContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <p className="text-2xl font-semibold tabular-nums text-foreground">{total}</p>
        <p className="text-[11px] text-muted-foreground">Cases</p>
      </div>
      </div>
      <ul className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-xs">
        {slices.map((slice) => (
          <li key={slice.key} className="flex items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: slice.fill }} />
            {slice.name}
          </li>
        ))}
      </ul>
    </div>
  );
}
