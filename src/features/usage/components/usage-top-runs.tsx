"use client";

import type { FunctionReturnType } from "convex/server";
import Link from "next/link";

import { agentHref } from "@/features/agent/lib/routes";
import { SettingsGroup } from "@/features/settings/components/settings-row";
import { useSettingsDialog } from "@/features/settings/store/use-settings-dialog";
import { formatCost, formatTokens } from "@/lib/format";
import { cn } from "@/lib/utils";

import type { api } from "../../../../convex/_generated/api";
import { modelLabel } from "../lib/usage";

type Summary = NonNullable<FunctionReturnType<typeof api.usage.summary>>;

const runDate = (at: number) =>
  new Date(at).toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

export const TopRuns = ({ runs }: { runs: Summary["topRuns"] }) => {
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
