"use client";

import { ArrowDownIcon, SquareIcon } from "lucide-react";
import { memo, useLayoutEffect } from "react";
import { useStickToBottomContext } from "use-stick-to-bottom";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { REDUCED_MOTION, useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

import { useLiveReply } from "../hooks/use-live-reply";
import { modelName } from "../lib/backup-model";
import { isWaiting, runLabel, runStepOf, type RunStep } from "../lib/run-line";
import { turnTiming } from "../lib/timeline";
import type { Message, PlanStep } from "../types";
import { PlanChecklist } from "./plan-checklist";
import { useTimeline, type TimelineDensity } from "./timeline-context";
import { ModelName, WorkingRow } from "./turn-rows";

/** Follows the model's name while a run waits for it. */
const NOT_ANSWERING = "isn't answering, trying again";

/** The step in words; in a plan it opens the whole checklist. */
const Step = ({ step, plan }: { step: RunStep; plan: PlanStep[] }) => {
  if (step.kind === "activity") {
    return (
      <span
        className="text-muted-foreground min-w-0 truncate"
        title={step.text}
      >
        {step.text}
      </span>
    );
  }
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="Show the plan"
          className="hover:bg-muted data-[state=open]:bg-muted focus-visible:outline-ring -mx-1.5 flex h-7 min-w-0 items-center gap-1.5 rounded-sm px-1.5 text-left transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10"
        >
          {step.kind === "planDone" ? (
            <span className="text-muted-foreground truncate">
              All {step.total} steps done
            </span>
          ) : (
            <>
              <span className="text-muted-foreground shrink-0 tabular-nums">
                <span className="@max-[30rem]/run:sr-only">Step </span>
                {step.step}
                <span aria-hidden className="@min-[30rem]/run:hidden">
                  /
                </span>
                <span className="@max-[30rem]/run:sr-only"> of </span>
                {step.total}
              </span>
              <span className="text-foreground min-w-0 truncate">
                {step.title}
              </span>
              {step.left > 0 && (
                <span className="text-faint-foreground shrink-0 tabular-nums @max-[36rem]/run:sr-only">
                  {step.left} more to do
                </span>
              )}
            </>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        aria-label="Plan"
        className="max-h-[min(24rem,60dvh)] w-[min(24rem,calc(100vw-1.5rem))] overflow-y-auto px-3 py-2"
      >
        <PlanChecklist plan={plan} running />
      </PopoverContent>
    </Popover>
  );
};

const JumpToLatest = () => {
  const { isAtBottom, scrollToBottom } = useStickToBottomContext();
  const reducedMotion = useMediaQuery(REDUCED_MOTION);
  if (isAtBottom) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      aria-label="Jump to latest"
      title="Jump to latest"
      onClick={() => void scrollToBottom(reducedMotion ? "instant" : undefined)}
      className="text-muted-foreground hover:text-foreground pointer-coarse:h-10 pointer-coarse:min-w-10"
    >
      <ArrowDownIcon className="size-3.5" />
      <span className="@max-[24rem]/run:hidden">Latest</span>
    </Button>
  );
};

/** Text that streams in changes none of this, so it doesn't render with it. */
const RunLineView = memo(
  ({
    message,
    author,
    retrying,
    retryingSince,
    density,
    onStop,
  }: {
    message: Message;
    author: string | null;
    /** The model that doesn't answer, and since when. */
    retrying: string | undefined;
    retryingSince: number | undefined;
    density: TimelineDensity;
    onStop?: () => void;
  }) => {
    const { state, scrollToBottom } = useStickToBottomContext();
    // The line takes room from the thread: its end stays in view.
    useLayoutEffect(() => {
      if (state.isAtBottom) void scrollToBottom("instant");
    }, [state, scrollToBottom]);

    const step = isWaiting(message) || retrying ? null : runStepOf(message);
    return (
      <div className="border-border/60 shrink-0 border-t">
        <div
          role="group"
          aria-label="Current run"
          className={cn(
            "@container/run flex min-h-9 items-center gap-1 text-[13px]",
            density === "roomy"
              ? "mx-auto w-full max-w-3xl px-4 sm:px-6"
              : "pr-1.5 pl-3",
          )}
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <WorkingRow
              startedAt={retryingSince ?? turnTiming(message).startedAt}
              className={step ? "shrink-0" : "min-w-0"}
              label={
                retrying ? (
                  <>
                    <ModelName modelRef={retrying} /> {NOT_ANSWERING}
                  </>
                ) : (
                  runLabel(message, author)
                )
              }
            />
            {step && <Step step={step} plan={message.plan ?? []} />}
          </div>
          {/* The timer ticks, so the line isn't read out itself. */}
          <p role="status" className="sr-only">
            {retrying && `${modelName(retrying)} ${NOT_ANSWERING}`}
          </p>
          <JumpToLatest />
          {onStop && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onStop}
              className="text-muted-foreground hover:text-foreground pointer-coarse:h-10 pointer-coarse:min-w-10"
            >
              <SquareIcon aria-hidden className="size-2.5! fill-current" />
              Stop
              <span className="sr-only"> the agent</span>
            </Button>
          )}
        </div>
      </div>
    );
  },
);
RunLineView.displayName = "RunLineView";

/**
 * Where the thread's run is, between the thread and the composer, so it stays
 * in view while scrolling: how long it works, its step, and what is left. The
 * only timer of a run; the reply above shows the details.
 */
export const RunLine = ({
  message,
  onStop,
}: {
  message: Message;
  onStop?: () => void;
}) => {
  const { density, authorOf } = useTimeline();
  const { retrying } = useLiveReply(message);
  const notAnswering = isWaiting(message) ? undefined : retrying;
  return (
    <RunLineView
      message={message}
      author={authorOf(message)}
      retrying={notAnswering?.modelId}
      retryingSince={notAnswering?.since}
      density={density}
      onStop={onStop}
    />
  );
};
