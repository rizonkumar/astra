"use client";

import { useQuery } from "convex/react";
import {
  ArrowLeftRightIcon,
  BrainIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CirclePauseIcon,
  InfoIcon,
  MessageCircleQuestionIcon,
  RotateCcwIcon,
  SettingsIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { useNow } from "@/features/agent/hooks/use-now";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  describeSwitchReason,
  modelName,
  shortModelName,
} from "../lib/backup-model";
import { formatDuration } from "../lib/timeline";
import type { Message } from "../types";
import { DiffStat } from "./changed-files";

/**
 * The assistant turn's one content column: every row with an icon puts it
 * in a fixed 16px gutter (plus an 8px gap), so its text starts on the same
 * edge as the answer. Blocks without an icon use `TURN_TEXT` to land there.
 */
export const TURN_TEXT = "pl-6";

export const GutterRow = ({
  icon,
  className,
  compact = false,
  children,
}: {
  icon?: ReactNode;
  className?: string;
  /** Only text beside the icon, nothing to press: the row stays 28px on touch. */
  compact?: boolean;
  children: ReactNode;
}) => (
  <div
    className={cn(
      "grid min-w-0 grid-cols-[16px_minmax(0,1fr)] items-start gap-x-2",
      className,
    )}
  >
    <span
      aria-hidden
      className={cn(
        "text-faint-foreground flex h-7 items-center justify-center [&_svg]:size-4 [&_svg]:shrink-0 [&_svg.lucide]:stroke-[1.5]",
        !compact && "pointer-coarse:h-10",
      )}
    >
      {icon}
    </span>
    <div className="min-w-0">{children}</div>
  </div>
);

/** Classes for a muted, clickable row label (summary, thought, work log). */
export const rowButton =
  "group/sum text-muted-foreground enabled:hover:text-foreground focus-visible:outline-ring flex h-7 max-w-full min-w-0 items-center gap-1.5 self-start rounded-sm text-left text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10";

/**
 * "Working for 12s" in the run's line. Not a live region: the timer ticks
 * every second, and the timeline announces the reply's state itself.
 */
export const WorkingRow = ({
  startedAt,
  label = "Working",
  className,
}: {
  startedAt: number;
  label?: ReactNode;
  className?: string;
}) => {
  const now = useNow(1000);
  return (
    // Plain running text: as flex items the two would sit a gap apart, wider
    // than the spaces between the words.
    <p className={cn("py-1 text-[13px] leading-5", className)}>
      <span className="text-shimmer break-words">{label}</span>{" "}
      <span className="text-faint-foreground whitespace-nowrap tabular-nums">
        for {formatDuration(now - startedAt)}
      </span>
    </p>
  );
};

/**
 * How long the model reasoned, measured while this page watched it think;
 * unknown (null) for replies that finished before the page opened. Call it
 * from the reply, which outlives the row as the turn folds into its summary.
 */
export const useThinkingTime = (live: boolean) => {
  const startedAt = useRef<number | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  useEffect(() => {
    if (live) {
      startedAt.current ??= Date.now();
    } else if (startedAt.current !== null) {
      const elapsed = Date.now() - startedAt.current;
      startedAt.current = null;
      setDuration(elapsed);
    }
  }, [live]);
  return duration;
};

/** Reasoning shorter than this reads as plain "Thought". */
const MIN_THOUGHT_MS = 1000;
/** A live thought shows only its latest characters. */
const LIVE_REASONING_CHARS = 400;

const reasoningLabel = (live: boolean, duration: number | null) => {
  if (live) return "Thinking";
  return duration !== null && duration >= MIN_THOUGHT_MS
    ? `Thought for ${formatDuration(duration)}`
    : "Thought";
};

/**
 * The model's reasoning as one muted line: "Thinking" (shimmering, with a
 * two-line preview of the newest text) while it streams, then "Thought for
 * 4s", collapsed. Clicking opens the full text in the content column.
 */
export const ReasoningRow = ({
  text,
  live,
  duration,
}: {
  text: string;
  live: boolean;
  /** From `useThinkingTime`; null shows plain "Thought". */
  duration: number | null;
}) => {
  const [expanded, setExpanded] = useState(false);
  const label = reasoningLabel(live, duration);
  return (
    <GutterRow icon={<BrainIcon />}>
      <section aria-label="Reasoning" className="flex min-w-0 flex-col">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className={rowButton}
        >
          <span className={cn("tabular-nums", live && "text-shimmer")}>
            {label}
          </span>
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "size-3.5 shrink-0 stroke-[1.5] opacity-0 transition-[opacity,transform] duration-(--duration-fast) group-hover/sum:opacity-100 group-focus-visible/sum:opacity-100",
              expanded && "rotate-90 opacity-100",
            )}
          />
        </button>
        {(expanded || live) && (
          <p
            className={cn(
              "text-faint-foreground pb-1 text-[12.5px] leading-relaxed whitespace-pre-wrap",
              !expanded && "line-clamp-2",
            )}
          >
            {expanded ? text.trim() : text.trim().slice(-LIVE_REASONING_CHARS)}
          </p>
        )}
      </section>
    </GutterRow>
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
 * tests passed · +13 −1". The lead and the diff stat always stay on one
 * line; steps and commands drop out when the timeline is narrow. Expands to
 * the turn's reasoning, plan and work log, on the same content edge.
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
    <div className="flex min-w-0 flex-col gap-1">
      <GutterRow
        icon={
          <ChevronRightIcon
            className={cn(
              "transition-transform duration-(--duration-fast)",
              open && "rotate-90",
              !expandable && "invisible",
            )}
          />
        }
      >
        <button
          type="button"
          aria-expanded={expandable ? open : undefined}
          disabled={!expandable}
          onClick={onToggle}
          className={cn(rowButton, "w-full")}
        >
          <span className="flex min-w-0 items-center gap-x-1.5 overflow-hidden whitespace-nowrap tabular-nums">
            <span className="shrink-0">{lead}</span>
            {steps && (
              <span className="hidden items-center gap-x-1.5 @[26rem]/timeline:inline-flex">
                <Dot />
                <span>
                  {steps.done}/{steps.total} steps
                </span>
              </span>
            )}
            {hasCommands && (
              <span className="hidden min-w-0 items-center gap-x-1.5 @[32rem]/timeline:inline-flex">
                <Dot />
                <span className="truncate">
                  <CommandSummary messageId={messageId} />
                </span>
              </span>
            )}
            {stats && (stats.added > 0 || stats.removed > 0) && (
              <>
                <Dot />
                <DiffStat added={stats.added} removed={stats.removed} />
              </>
            )}
          </span>
        </button>
      </GutterRow>
      {open && expandable && (
        <div className="flex min-w-0 flex-col gap-1">{children}</div>
      )}
    </div>
  );
};

/** A failed reply's way out: run it again, switch model, or ask read-only. */
export interface ErrorActions {
  onRetry?: () => void;
  retrying?: boolean;
  /** Opens the composer's model picker. */
  onPickModel?: () => void;
  /** Runs the reply again in Ask mode. */
  onAskMode?: () => void;
  /** Opens the settings section that fixes it (a key, the Ollama URL). */
  onOpenSettings?: () => void;
  /** What that section is for, e.g. "Change budget". */
  settingsLabel?: string;
  /** What another model has to be, e.g. "Use a local model". */
  pickModelLabel?: string;
}

/**
 * Why a reply failed, with its actions inline: a bold title when there is
 * one, the detail, then the buttons. Interrupted runs use a neutral tone,
 * since nothing went wrong with the request itself. Not an alert: old failures
 * would all be read out on opening a thread; the timeline announces a new one.
 */
export const ErrorRow = ({
  title,
  error,
  tone = "error",
  onRetry,
  retrying,
  onPickModel,
  onAskMode,
  onOpenSettings,
  settingsLabel = "Open settings",
  pickModelLabel = "Try another model",
}: {
  title?: string;
  error: string;
  tone?: "error" | "neutral";
} & ErrorActions) => (
  <div
    className={cn(
      "ml-6 flex items-start gap-2 rounded-xl px-3 py-2.5 text-[13px]",
      tone === "neutral" ? "bg-muted/60" : "bg-destructive/8",
    )}
  >
    {tone === "neutral" ? (
      <CirclePauseIcon
        aria-hidden
        className="text-muted-foreground mt-0.5 size-4 shrink-0 stroke-[1.5]"
      />
    ) : (
      <CircleAlertIcon
        aria-hidden
        className="text-destructive mt-0.5 size-4 shrink-0 stroke-[1.5]"
      />
    )}
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <p className="leading-relaxed">
        {title && (
          <span className="text-foreground block font-medium">{title}</span>
        )}
        <span className={cn(title && "text-muted-foreground")}>{error}</span>
      </p>
      {(onRetry || onPickModel || onAskMode || onOpenSettings) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {onOpenSettings && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onOpenSettings}
              className="pointer-coarse:h-10"
            >
              <SettingsIcon className="size-3.5" />
              {settingsLabel}
            </Button>
          )}
          {onRetry && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onRetry}
              disabled={retrying}
              className="pointer-coarse:h-10"
            >
              <RotateCcwIcon className="size-3.5" />
              Retry
            </Button>
          )}
          {onPickModel && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onPickModel}
              className="pointer-coarse:h-10"
            >
              <ArrowLeftRightIcon className="size-3.5" />
              {pickModelLabel}
            </Button>
          )}
          {onAskMode && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onAskMode}
              disabled={retrying}
              className="pointer-coarse:h-10"
            >
              <MessageCircleQuestionIcon className="size-3.5" />
              Use Ask mode
            </Button>
          )}
        </div>
      )}
    </div>
  </div>
);

/**
 * A model's name in a sentence. A very long one is shortened to the eye only:
 * hovering shows it all, and screen readers read it all.
 */
export const ModelName = ({ modelRef }: { modelRef: string }) => {
  const name = modelName(modelRef);
  const short = shortModelName(name);
  if (short === name) return name;
  return (
    <span title={name}>
      <span aria-hidden>{short}</span>
      <span className="sr-only">{name}</span>
    </span>
  );
};

/** Says that the run went on with the backup model, and why. */
export const ModelSwitchRow = ({
  modelSwitch,
}: {
  modelSwitch: NonNullable<Message["modelSwitch"]>;
}) => (
  <GutterRow compact icon={<ArrowLeftRightIcon />}>
    <p
      role="status"
      className="text-muted-foreground py-1 text-[13px] leading-5 break-words"
    >
      Switched from{" "}
      <span className="text-foreground">
        <ModelName modelRef={modelSwitch.from} />
      </span>{" "}
      to{" "}
      <span className="text-foreground">
        <ModelName modelRef={modelSwitch.to} />
      </span>
      . {describeSwitchReason(modelSwitch)}.
    </p>
  </GutterRow>
);

/**
 * A quiet hint under a finished reply, e.g. that a small model didn't make
 * the change it was asked for, with a way to pick another model.
 */
export const NoticeRow = ({
  text,
  onPickModel,
}: {
  text: string;
  onPickModel?: () => void;
}) => (
  <div className="text-muted-foreground ml-6 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[12.5px]">
    <InfoIcon aria-hidden className="size-3.5 shrink-0 stroke-[1.5]" />
    <span className="min-w-0">{text}</span>
    {onPickModel && (
      <Button
        type="button"
        variant="outline"
        size="xs"
        onClick={onPickModel}
        className="pointer-coarse:h-10"
      >
        <ArrowLeftRightIcon className="size-3.5" />
        Try another model
      </Button>
    )}
  </div>
);
