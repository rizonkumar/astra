"use client";

import { useQuery } from "convex/react";
import {
  BrainIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  RotateCcwIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { useNow } from "@/features/agent/hooks/use-now";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { formatDuration } from "../lib/timeline";
import { DiffStat } from "./changed-files";

/** "Working for 12s" under a running reply; the timer ticks every second. */
export const WorkingRow = ({
  startedAt,
  label = "Working",
}: {
  startedAt: number;
  label?: string;
}) => {
  const now = useNow(1000);
  return (
    <p className="flex h-7 items-center gap-1.5 text-[13px]" role="status">
      <span className="text-shimmer">{label}</span>
      <span className="text-faint-foreground tabular-nums">
        for {formatDuration(now - startedAt)}
      </span>
    </p>
  );
};

/**
 * The model's reasoning: "Thinking" (shimmering) while it streams, then
 * "Thought", with a four-line preview that expands on click.
 */
export const ReasoningRow = ({
  text,
  live,
}: {
  text: string;
  live: boolean;
}) => {
  const [expanded, setExpanded] = useState(false);
  return (
    <section aria-label="Reasoning" className="flex min-w-0 flex-col">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="group/sum text-muted-foreground hover:text-foreground focus-visible:outline-ring flex h-7 items-center gap-1.5 self-start rounded-sm text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10"
      >
        <BrainIcon aria-hidden className="size-4 shrink-0 stroke-[1.5]" />
        <span className={cn(live && "text-shimmer")}>
          {live ? "Thinking" : "Thought"}
        </span>
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "size-3.5 stroke-[1.5] opacity-0 transition-[opacity,transform] duration-(--duration-fast) group-hover/sum:opacity-100",
            expanded && "rotate-90",
          )}
        />
      </button>
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className={cn(
          "text-muted-foreground focus-visible:outline-ring ml-[22px] rounded-sm text-left text-[12.5px] leading-relaxed whitespace-pre-wrap focus-visible:outline-2",
          !expanded && "line-clamp-4",
        )}
      >
        {text.trim()}
      </button>
    </section>
  );
};

/** "18 tests passed" or "Ran 2 commands" for a settled reply's summary. */
const CommandSummary = ({ messageId }: { messageId: Id<"messages"> }) => {
  const summary = useQuery(api.commands.summaryByMessage, { messageId });
  if (!summary || summary.commands === 0) return null;
  const { tests } = summary;
  if (tests) {
    return tests.failed > 0 ? (
      <span className="text-diff-del">
        {tests.failed} {tests.failed === 1 ? "test" : "tests"} failed
      </span>
    ) : (
      <span>
        {tests.passed} {tests.passed === 1 ? "test" : "tests"} passed
      </span>
    );
  }
  return (
    <span>
      Ran {summary.commands} {summary.commands === 1 ? "command" : "commands"}
    </span>
  );
};

const Dot = () => (
  <span aria-hidden className="text-faint-foreground">
    ·
  </span>
);

/**
 * A settled turn's one-line header: "› Worked for 1m 05s · 5/5 steps · 18
 * tests passed · +13 −1". Expands to the turn's reasoning, plan and work log.
 */
export const TurnSummary = ({
  messageId,
  verb,
  durationMs,
  steps,
  stats,
  hasCommands,
  open,
  onToggle,
  children,
}: {
  messageId: Id<"messages">;
  /** "Worked", "Stopped", "Failed". */
  verb: string;
  durationMs: number | null;
  steps: { done: number; total: number } | null;
  stats: { added: number; removed: number } | null;
  hasCommands: boolean;
  open: boolean;
  onToggle: () => void;
  /** The folded work; without it the line is static. */
  children?: ReactNode;
}) => {
  const lead =
    durationMs === null
      ? verb
      : `${verb} ${verb === "Worked" ? "for" : "after"} ${formatDuration(durationMs)}`;
  const expandable = Boolean(children);
  return (
    <div className="flex min-w-0 flex-col">
      <button
        type="button"
        aria-expanded={expandable ? open : undefined}
        disabled={!expandable}
        onClick={onToggle}
        className="text-muted-foreground enabled:hover:text-foreground focus-visible:outline-ring flex min-h-7 max-w-full min-w-0 items-center gap-1.5 self-start rounded-sm text-left text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10"
      >
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "size-4 shrink-0 stroke-[1.5] transition-transform duration-(--duration-fast)",
            open && "rotate-90",
            !expandable && "invisible",
          )}
        />
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 tabular-nums">
          <span>{lead}</span>
          {steps && (
            <>
              <Dot />
              <span>
                {steps.done}/{steps.total} steps
              </span>
            </>
          )}
          {hasCommands && (
            <>
              <Dot />
              <CommandSummary messageId={messageId} />
            </>
          )}
          {stats && (stats.added > 0 || stats.removed > 0) && (
            <>
              <Dot />
              <DiffStat added={stats.added} removed={stats.removed} />
            </>
          )}
        </span>
      </button>
      {open && expandable && (
        <div className="flex min-w-0 flex-col gap-2 pt-1 pb-1 pl-[22px]">
          {children}
        </div>
      )}
    </div>
  );
};

/** A failed run: what went wrong, and Retry on the latest reply. */
export const ErrorRow = ({
  error,
  onRetry,
  retrying,
}: {
  error: string;
  onRetry?: () => void;
  retrying?: boolean;
}) => (
  <div
    role="alert"
    className="bg-destructive/8 flex items-start gap-2 rounded-xl px-3 py-2.5 text-[13px]"
  >
    <CircleAlertIcon
      aria-hidden
      className="text-destructive mt-0.5 size-4 shrink-0 stroke-[1.5]"
    />
    <span className="min-w-0 flex-1 leading-relaxed">{error}</span>
    {onRetry && (
      <Button
        type="button"
        variant="outline"
        size="xs"
        onClick={onRetry}
        disabled={retrying}
      >
        <RotateCcwIcon className="size-3.5" />
        Retry
      </Button>
    )}
  </div>
);
