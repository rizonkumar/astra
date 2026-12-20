"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronsUpDownIcon,
  TableIcon,
} from "lucide-react";
import Link from "next/link";
import {
  Component,
  useEffect,
  useId,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { agentHref } from "@/features/agent/lib/routes";
import { SegmentedControl } from "@/features/conversations/components/segmented-control";
import { AiOffNotice } from "@/features/settings/components/ai-off-notice";
import { SettingsGroup } from "@/features/settings/components/settings-row";
import { useSettingsDialog } from "@/features/settings/store/use-settings-dialog";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import {
  budgetLevel,
  costText,
  daysBetween,
  formatCost,
  formatTokens,
  formatTokensFull,
  isLocalModel,
  modelLabel,
  monthStartDay,
  providerKey,
  providerLabel,
  rangeStartDay,
  utcDay,
  type UsageCell,
  type UsageGroup,
  type UsageMetric,
  type UsageRange,
} from "../lib/usage";
import {
  buildChartModel,
  UsageChart,
  UsageChartTable,
  UsageLegend,
} from "./usage-chart";

type Summary = NonNullable<FunctionReturnType<typeof api.usage.summary>>;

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

/* ───────────────────────────── Error boundary ───────────────────────────── */

export class UsageErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean; attempt: number }
> {
  state = { failed: false, attempt: 0 };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) {
      return <div key={this.state.attempt}>{this.props.children}</div>;
    }
    return (
      <div
        role="alert"
        className="bg-card edge-paper flex flex-col items-start gap-3 rounded-lg p-5"
      >
        <div className="flex flex-col gap-1">
          <p className="font-display text-[15px] font-semibold">
            Couldn’t load usage
          </p>
          <p className="text-muted-foreground text-[13px]">
            Check your connection and try again.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            this.setState((s) => ({ failed: false, attempt: s.attempt + 1 }))
          }
        >
          Try again
        </Button>
      </div>
    );
  }
}

/* ───────────────────────────────── Tiles ───────────────────────────────── */

const Tile = ({
  label,
  value,
  note,
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
}) => (
  <div className="bg-card edge-paper flex min-w-0 flex-col gap-1.5 rounded-lg px-4 py-3">
    <span className="label-micro">{label}</span>
    <span className="font-display truncate text-[22px] leading-tight font-semibold tracking-[-0.02em] tabular-nums">
      {value}
    </span>
    {note ? (
      <span className="text-faint-foreground truncate text-xs">{note}</span>
    ) : null}
  </div>
);

const Tiles = ({ totals }: { totals: Summary["totals"] }) => {
  const localShare = totals.runs ? totals.localRuns / totals.runs : 0;
  return (
    <div className="grid grid-cols-2 gap-2 @2xl:grid-cols-4">
      <Tile
        label="Total cost"
        value={formatCost(totals.costUsd)}
        note={
          totals.unpricedRuns > 0
            ? `${totals.unpricedRuns} ${totals.unpricedRuns === 1 ? "run" : "runs"}, price unknown`
            : "Estimated at list price"
        }
      />
      <Tile
        label="Tokens"
        value={formatTokens(totals.inputTokens + totals.outputTokens)}
        note={
          <span
            title={`${formatTokensFull(totals.inputTokens)} in · ${formatTokensFull(totals.outputTokens)} out`}
          >
            {formatTokens(totals.inputTokens)} in ·{" "}
            {formatTokens(totals.outputTokens)} out
          </span>
        }
      />
      <Tile
        label="Runs"
        value={totals.runs.toLocaleString("en")}
        note="Finished agent replies"
      />
      <Tile
        label="Local, free"
        value={`${Math.round(localShare * 100)}%`}
        note={`${totals.localRuns.toLocaleString("en")} of ${totals.runs.toLocaleString("en")} runs`}
      />
    </div>
  );
};

/* ───────────────────────────────── Chart ───────────────────────────────── */

const ChartCard = ({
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

/* ─────────────────────────────── Breakdown ─────────────────────────────── */

type SortKey = "name" | "runs" | "tokens" | "cost";
type BreakdownRow = UsageCell & {
  id: string;
  name: string;
  detail?: string;
  muted?: boolean;
};

const sortValue = (row: BreakdownRow, key: SortKey) =>
  key === "name"
    ? row.name.toLowerCase()
    : key === "runs"
      ? row.runs
      : key === "tokens"
        ? row.inputTokens + row.outputTokens
        : row.costUsd;

const SortHeader = ({
  label,
  column,
  sort,
  onSort,
  align = "right",
  className,
}: {
  label: string;
  column: SortKey;
  sort: { key: SortKey; desc: boolean };
  onSort: (key: SortKey) => void;
  align?: "left" | "right";
  className?: string;
}) => {
  const active = sort.key === column;
  const Icon = active
    ? sort.desc
      ? ArrowDownIcon
      : ArrowUpIcon
    : ChevronsUpDownIcon;
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.desc ? "descending" : "ascending") : "none"}
      className={cn("p-0 font-medium", className)}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        className={cn(
          "hover:text-foreground focus-visible:outline-ring flex h-8 w-full items-center gap-1 px-3 text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10",
          align === "right" ? "justify-end" : "justify-start",
          active ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {label}
        <Icon
          aria-hidden
          className={cn(
            "size-3 stroke-[1.5]",
            !active && "text-faint-foreground",
          )}
        />
      </button>
    </th>
  );
};

const CostCell = ({ row }: { row: BreakdownRow }) => {
  const text = costText(row);
  const partlyUnknown =
    row.unpricedRuns > 0 && row.unpricedRuns < row.runs && text !== "free";
  return (
    <span className="flex flex-col items-end">
      <span
        className={cn(
          (text === "free" || text === "price unknown") &&
            "text-muted-foreground",
        )}
      >
        {text}
      </span>
      {partlyUnknown && (
        <span className="text-faint-foreground text-[11px]">
          +{row.unpricedRuns} price unknown
        </span>
      )}
    </span>
  );
};

const Breakdown = ({ summary }: { summary: Summary }) => {
  const [by, setBy] = useState<"model" | "project">("model");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({
    key: "cost",
    desc: true,
  });

  const rows: BreakdownRow[] = useMemo(
    () =>
      by === "model"
        ? summary.models.map((row) => ({
            ...row,
            id: row.modelId,
            name: modelLabel(row.modelId),
            detail: providerLabel(providerKey(row.modelId)),
          }))
        : summary.projects.map((row) => ({
            ...row,
            id: row.projectId,
            name: row.name ?? "Deleted project",
            muted: row.name === null,
          })),
    [by, summary],
  );

  const sorted = useMemo(() => {
    const direction = sort.desc ? -1 : 1;
    return [...rows].sort((a, b) => {
      const x = sortValue(a, sort.key);
      const y = sortValue(b, sort.key);
      if (x === y) return a.name.localeCompare(b.name);
      return x < y ? -direction : direction;
    });
  }, [rows, sort]);

  const onSort = (key: SortKey) =>
    setSort((current) =>
      current.key === key
        ? { key, desc: !current.desc }
        : { key, desc: key !== "name" },
    );

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <h3 className="label-micro">Breakdown</h3>
        <SegmentedControl
          label="Break down by"
          value={by}
          onChange={setBy}
          options={[
            { value: "model", label: "By model" },
            { value: "project", label: "By project" },
          ]}
        />
      </div>
      <div className="bg-card edge-paper overflow-x-auto rounded-lg">
        <table className="w-full min-w-[20rem] text-[13px] tabular-nums">
          <caption className="sr-only">
            Usage by {by}, sorted by {sort.key}
          </caption>
          <thead>
            <tr className="border-border/70 border-b">
              <SortHeader
                label={by === "model" ? "Model" : "Project"}
                column="name"
                sort={sort}
                onSort={onSort}
                align="left"
                className="w-full"
              />
              <SortHeader
                label="Runs"
                column="runs"
                sort={sort}
                onSort={onSort}
              />
              <SortHeader
                label="Tokens"
                column="tokens"
                sort={sort}
                onSort={onSort}
              />
              <SortHeader
                label="Cost"
                column="cost"
                sort={sort}
                onSort={onSort}
              />
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <tr
                key={row.id}
                className="border-border/70 hover:bg-muted/40 border-b transition-colors duration-(--duration-fast) last:border-0"
              >
                <th
                  scope="row"
                  className="max-w-0 px-3 py-2 text-left font-normal"
                >
                  <span
                    className={cn(
                      "block truncate",
                      row.muted && "text-muted-foreground italic",
                    )}
                    title={row.name}
                  >
                    {row.name}
                  </span>
                  {row.detail && (
                    <span className="text-faint-foreground block truncate text-xs">
                      {row.detail}
                      {isLocalModel(row.id) && " · local"}
                    </span>
                  )}
                </th>
                <td className="px-3 py-2 text-right whitespace-nowrap">
                  {row.runs.toLocaleString("en")}
                </td>
                <td
                  className="px-3 py-2 text-right whitespace-nowrap"
                  title={`${formatTokensFull(row.inputTokens)} in · ${formatTokensFull(row.outputTokens)} out`}
                >
                  {formatTokens(row.inputTokens + row.outputTokens)}
                </td>
                <td className="px-3 py-2 text-right whitespace-nowrap">
                  <CostCell row={row} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};

/* ─────────────────────────────── Top runs ─────────────────────────────── */

const runDate = (at: number) =>
  new Date(at).toLocaleDateString("en", { month: "short", day: "numeric" });

const TopRuns = ({ runs }: { runs: Summary["topRuns"] }) => {
  const close = useSettingsDialog((state) => state.setOpen);
  if (runs.length === 0) return null;
  return (
    <SettingsGroup
      title="Most expensive runs"
      description="Runs with a known price, most expensive first."
    >
      {runs.map((run) => {
        const body = (
          <>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span
                className={cn(
                  "truncate text-[13px]",
                  !run.title && "text-muted-foreground italic",
                )}
              >
                {run.title ?? "Deleted thread"}
              </span>
              <span className="text-faint-foreground truncate text-xs">
                {run.projectName ?? "Deleted project"} ·{" "}
                {modelLabel(run.modelId)} · {runDate(run.at)}
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
              <span className="text-[13px] font-medium">
                {formatCost(run.costUsd)}
              </span>
              <span className="text-faint-foreground text-xs">
                {formatTokens(run.inputTokens + run.outputTokens)} tokens
              </span>
            </span>
          </>
        );
        const row =
          "flex min-h-14 items-center gap-4 px-4 py-2.5 pointer-coarse:min-h-16";
        return run.conversationId && run.projectName ? (
          <Link
            key={run._id}
            href={agentHref(run.projectId, {
              thread: run.conversationId,
              run: run.messageId,
            })}
            onClick={() => close(false)}
            className={cn(
              row,
              "hover:bg-muted/40 focus-visible:outline-ring transition-colors duration-(--duration-fast) first:rounded-t-lg last:rounded-b-lg focus-visible:outline-2 focus-visible:-outline-offset-2",
            )}
          >
            {body}
          </Link>
        ) : (
          <div key={run._id} className={row}>
            {body}
          </div>
        );
      })}
    </SettingsGroup>
  );
};

/* ──────────────────────────────── Budget ──────────────────────────────── */

const BudgetGroup = ({ today }: { today: string }) => {
  const status = useQuery(api.usage.budget, {
    monthStart: monthStartDay(Date.parse(`${today}T12:00:00Z`)),
  });
  const setBudget = useMutation(api.usage.setMonthlyBudget);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const inputId = useId();
  const errorId = useId();

  const budgetUsd = status?.budgetUsd ?? null;
  const value = draft ?? (budgetUsd === null ? "" : String(budgetUsd));
  const level = status ? budgetLevel(status.spentUsd, budgetUsd) : null;
  const share = budgetUsd && status ? status.spentUsd / budgetUsd : 0;

  const save = async (next: number | null) => {
    setSaving(true);
    try {
      await setBudget({ budgetUsd: next });
      setDraft(null);
      setError(null);
      toast.success(next === null ? "Budget removed" : "Budget saved");
    } catch {
      toast.error("Couldn't save the budget. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const submit = () => {
    const trimmed = value.trim().replace(/^\$/, "");
    if (!trimmed) return void save(null);
    const amount = Number(trimmed);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Enter an amount above $0, like 20.");
      return;
    }
    if (amount > 1_000_000) {
      setError("Enter an amount up to $1,000,000.");
      return;
    }
    void save(amount);
  };

  return (
    <SettingsGroup
      title="Monthly budget"
      description="A soft limit. The composer warns at 80% and 100%; nothing is blocked."
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="flex flex-col gap-3 px-4 py-3"
      >
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <div className="flex min-w-0 flex-col gap-0.5">
            <label htmlFor={inputId} className="text-[13px] font-medium">
              Budget per month
            </label>
            <span className="text-muted-foreground text-xs">
              {status === undefined
                ? "Loading…"
                : budgetUsd === null
                  ? "No budget set."
                  : `${formatCost(status?.spentUsd ?? 0)} of ${formatCost(budgetUsd)} spent this month (UTC).`}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <div className="relative">
              <span
                aria-hidden
                className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[13px]"
              >
                $
              </span>
              <Input
                id={inputId}
                inputMode="decimal"
                autoComplete="off"
                placeholder="None"
                value={value}
                disabled={status === undefined}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setError(null);
                }}
                className="w-28 pl-6 tabular-nums"
              />
            </div>
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={saving || draft === null}
              className="pointer-coarse:h-10"
            >
              Save
            </Button>
            {budgetUsd !== null && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={saving}
                onClick={() => void save(null)}
                className="text-muted-foreground pointer-coarse:h-10"
              >
                Remove
              </Button>
            )}
          </div>
        </div>
        {error && (
          <p id={errorId} className="text-destructive text-xs">
            {error}
          </p>
        )}
        {budgetUsd !== null && status && (
          <div className="flex flex-col gap-1.5">
            <div
              role="meter"
              aria-label="Budget used this month"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(share * 100)}
              aria-valuetext={`${Math.round(share * 100)}% of budget used`}
              className="bg-muted h-1.5 overflow-hidden rounded-full"
            >
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-(--duration-normal)",
                  level ? "bg-warning" : "bg-foreground/70",
                )}
                style={{ width: `${Math.min(100, share * 100)}%` }}
              />
            </div>
            <span
              className={cn(
                "text-xs tabular-nums",
                level ? "text-warning" : "text-faint-foreground",
              )}
            >
              {Math.round(share * 100)}% used
              {level === "over" && " · over budget"}
              {level === "near" && " · nearing the limit"}
            </span>
          </div>
        )}
      </form>
    </SettingsGroup>
  );
};

/* ─────────────────────────────── States ─────────────────────────────── */

const LoadingState = () => (
  <div aria-busy aria-label="Loading usage" className="flex flex-col gap-6">
    <div className="grid grid-cols-2 gap-2 @2xl:grid-cols-4">
      {Array.from({ length: 4 }, (_, i) => (
        <div
          key={i}
          className="bg-card edge-paper flex flex-col gap-2.5 rounded-lg px-4 py-3"
        >
          <Skeleton className="h-2.5 w-16" />
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-3 w-28" />
        </div>
      ))}
    </div>
    <div className="bg-card edge-paper flex flex-col gap-4 rounded-lg p-4">
      <div className="flex gap-2">
        <Skeleton className="h-7 w-28" />
        <Skeleton className="h-7 w-36" />
      </div>
      <div className="flex h-44 items-end gap-1.5 pl-11">
        {Array.from({ length: 24 }, (_, i) => (
          <Skeleton
            key={i}
            className="flex-1 rounded-b-none"
            style={{ height: `${18 + ((i * 37) % 70)}%` }}
          />
        ))}
      </div>
    </div>
    <div className="bg-card edge-paper flex flex-col gap-3 rounded-lg p-4">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-5 w-full" />
      ))}
    </div>
  </div>
);

const EmptyState = ({ range }: { range: UsageRange }) => {
  const setSection = useSettingsDialog((state) => state.setSection);
  return (
    <div className="bg-card edge-paper flex flex-col items-center gap-3 rounded-lg px-6 py-12 text-center">
      <p className="font-display text-[18px] font-semibold tracking-[-0.02em]">
        No usage yet
      </p>
      <p className="text-muted-foreground max-w-sm text-[13px]">
        {range === "all"
          ? "Tokens and estimated cost show up here once an agent run finishes."
          : "No agent run finished in this range. Try a longer one."}
      </p>
      {range === "all" && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setSection("models")}
          className="pointer-coarse:h-10"
        >
          Choose a model
        </Button>
      )}
    </div>
  );
};

/* ─────────────────────────────── Section ─────────────────────────────── */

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
  if (summary.totals.runs === 0) return <EmptyState range={range} />;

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
