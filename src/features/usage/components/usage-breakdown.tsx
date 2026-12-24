"use client";

import type { FunctionReturnType } from "convex/server";
import { ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { SegmentedControl } from "@/features/conversations/components/segmented-control";
import { formatCount, formatTokens } from "@/lib/format";
import { cn } from "@/lib/utils";

import type { api } from "../../../../convex/_generated/api";
import {
  costText,
  isLocalModel,
  modelLabel,
  providerKey,
  providerLabel,
  type UsageCell,
} from "../lib/usage";

type Summary = NonNullable<FunctionReturnType<typeof api.usage.summary>>;

type SortKey = "name" | "runs" | "tokens" | "cost";
type BreakdownRow = UsageCell & {
  id: string;
  name: string;
  detail?: string;
  muted?: boolean;
};

const sortValue = (row: BreakdownRow, key: SortKey) => {
  if (key === "name") return row.name.toLowerCase();
  if (key === "runs") return row.runs;
  return key === "tokens" ? row.inputTokens + row.outputTokens : row.costUsd;
};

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
  let Icon = ChevronsUpDownIcon;
  if (active) Icon = sort.desc ? ArrowDownIcon : ArrowUpIcon;
  let ariaSort: "none" | "ascending" | "descending" = "none";
  if (active) ariaSort = sort.desc ? "descending" : "ascending";
  return (
    <th
      scope="col"
      aria-sort={ariaSort}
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

export const Breakdown = ({ summary }: { summary: Summary }) => {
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
                  {formatCount(row.runs)}
                </td>
                <td
                  className="px-3 py-2 text-right whitespace-nowrap"
                  title={`${formatCount(row.inputTokens)} in · ${formatCount(row.outputTokens)} out`}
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
