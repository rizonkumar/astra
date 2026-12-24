import type { FunctionReturnType } from "convex/server";
import type { ReactNode } from "react";

import { formatCost, formatCount, formatTokens, plural } from "@/lib/format";

import type { api } from "../../../../convex/_generated/api";

type Summary = NonNullable<FunctionReturnType<typeof api.usage.summary>>;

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

export const Tiles = ({ totals }: { totals: Summary["totals"] }) => {
  const localShare = totals.runs ? totals.localRuns / totals.runs : 0;
  return (
    <div className="grid grid-cols-2 gap-2 @2xl:grid-cols-4">
      <Tile
        label="Total cost"
        value={formatCost(totals.costUsd)}
        note={
          totals.unpricedRuns > 0
            ? `${plural(totals.unpricedRuns, "run")}, price unknown`
            : "Estimated at list price"
        }
      />
      <Tile
        label="Tokens"
        value={formatTokens(totals.inputTokens + totals.outputTokens)}
        note={
          <span
            title={`${formatCount(totals.inputTokens)} in · ${formatCount(totals.outputTokens)} out`}
          >
            {formatTokens(totals.inputTokens)} in ·{" "}
            {formatTokens(totals.outputTokens)} out
          </span>
        }
      />
      <Tile
        label="Runs"
        value={formatCount(totals.runs)}
        note="Finished agent replies"
      />
      <Tile
        label="Local, free"
        value={`${Math.round(localShare * 100)}%`}
        note={`${formatCount(totals.localRuns)} of ${formatCount(totals.runs)} runs`}
      />
    </div>
  );
};
