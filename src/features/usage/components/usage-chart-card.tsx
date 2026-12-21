"use client";

import type { FunctionReturnType } from "convex/server";
import { TableIcon } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/features/conversations/components/segmented-control";
import { SettingsGroup } from "@/features/settings/components/settings-row";

import type { api } from "../../../../convex/_generated/api";
import { buildChartModel } from "../lib/chart-model";
import {
  daysBetween,
  rangeStartDay,
  type UsageGroup,
  type UsageMetric,
  type UsageRange,
} from "../lib/usage";
import { UsageChart, UsageLegend } from "./usage-chart";
import { UsageChartTable } from "./usage-chart-table";

type Summary = NonNullable<FunctionReturnType<typeof api.usage.summary>>;

export const ChartCard = ({
  summary,
  range,
  today,
}: {
  summary: Summary;
  range: UsageRange;
  today: string;
}) => {
  const [metric, setMetric] = useState<UsageMetric>("cost");
  const [group, setGroup] = useState<UsageGroup>("provider");
  const [showTable, setShowTable] = useState(false);
  const tableId = useId();

  const from =
    rangeStartDay(range, Date.parse(`${today}T12:00:00Z`)) ??
    summary.days[0]?.day ??
    today;
  const days = useMemo(() => daysBetween(from, today), [from, today]);
  const model = useMemo(
    () => buildChartModel(summary.days, days, metric, group),
    [summary.days, days, metric, group],
  );
  const pricedNothing = metric === "cost" && summary.totals.costUsd === 0;

  return (
    <SettingsGroup title={metric === "cost" ? "Daily cost" : "Daily tokens"}>
      <div className="flex flex-col gap-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            label="Measure"
            value={metric}
            onChange={setMetric}
            options={[
              { value: "cost", label: "Cost" },
              { value: "tokens", label: "Tokens" },
            ]}
          />
          <SegmentedControl
            label="Stack by"
            value={group}
            onChange={setGroup}
            options={[
              { value: "provider", label: "Provider" },
              { value: "model", label: "Model" },
            ]}
          />
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={showTable}
            aria-controls={tableId}
            onClick={() => setShowTable((value) => !value)}
            className="text-muted-foreground ml-auto h-7 gap-1.5 text-xs pointer-coarse:h-10"
          >
            <TableIcon className="size-3.5 stroke-[1.5]" />
            {showTable ? "Hide table" : "Show table"}
          </Button>
        </div>
        {model.series.length > 1 && <UsageLegend model={model} />}
        {pricedNothing ? (
          <p className="text-muted-foreground flex h-44 items-center justify-center text-center text-[13px]">
            No spend in this range: every run was free or had no known price.
          </p>
        ) : (
          <UsageChart model={model} metric={metric} />
        )}
        <div id={tableId} hidden={!showTable}>
          {showTable && <UsageChartTable model={model} metric={metric} />}
        </div>
        <p className="text-faint-foreground text-xs">
          Days are UTC. Costs are estimates at list price.
        </p>
      </div>
    </SettingsGroup>
  );
};
