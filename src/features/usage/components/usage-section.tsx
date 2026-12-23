"use client";

import { useQuery } from "convex/react";
import { useEffect, useState } from "react";

import { AiOffNotice } from "@/features/settings/components/ai-off-notice";
import { SegmentedControl } from "@/features/conversations/components/segmented-control";

import { api } from "../../../../convex/_generated/api";
import { rangeStartDay, utcDay, type UsageRange } from "../lib/usage";
import { Breakdown } from "./usage-breakdown";
import { BudgetGroup } from "./usage-budget-group";
import { ChartCard } from "./usage-chart-card";
import { UsageErrorBoundary } from "./usage-error-boundary";
import { LoadingState, UsageEmptyState } from "./usage-states";
import { Tiles } from "./usage-tiles";
import { TopRuns } from "./usage-top-runs";

const RANGES: { value: UsageRange; label: string }[] = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "all", label: "All" },
];

/** Today's UTC day, refreshed at most once a minute so queries stay cached. */
const useToday = () => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return utcDay(now);
};

const UsageBody = ({ range, today }: { range: UsageRange; today: string }) => {
  const fromDay = rangeStartDay(range, Date.parse(`${today}T12:00:00Z`));
  const summary = useQuery(api.usage.summary, fromDay ? { fromDay } : {});

  if (summary === undefined) return <LoadingState />;
  if (summary === null) {
    return (
      <p className="text-muted-foreground text-[13px]">
        Sign in to see your usage.
      </p>
    );
  }
  // Searches by meaning cost a little too, without being runs.
  if (summary.totals.runs === 0 && summary.totals.inputTokens === 0)
    return <UsageEmptyState range={range} />;

  return (
    <div className="flex flex-col gap-6">
      <Tiles totals={summary.totals} />
      <ChartCard summary={summary} range={range} today={today} />
      <Breakdown summary={summary} />
      <TopRuns runs={summary.topRuns} />
      {summary.truncated && (
        <p className="text-faint-foreground text-xs">
          Showing the most recent rows only; pick a shorter range for exact
          totals.
        </p>
      )}
    </div>
  );
};

/** Settings → Usage: tokens and estimated cost over time, and the budget. */
export const UsageSection = () => {
  const [range, setRange] = useState<UsageRange>("30d");
  const today = useToday();

  return (
    <div className="flex flex-col gap-6">
      <AiOffNotice />
      <SegmentedControl
        label="Date range"
        value={range}
        onChange={setRange}
        options={RANGES}
        className="self-start"
      />
      <UsageErrorBoundary>
        <UsageBody range={range} today={today} />
      </UsageErrorBoundary>
      <UsageErrorBoundary>
        <BudgetGroup today={today} />
      </UsageErrorBoundary>
    </div>
  );
};
