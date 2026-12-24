"use client";

import {
  BotIcon,
  CheckIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CirclePauseIcon,
} from "lucide-react";
import { useId, useState } from "react";

import { Markdown } from "@/components/ai-elements/markdown";
import { Spinner } from "@/components/ui/spinner";
import { useNow } from "@/features/agent/hooks/use-now";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { modelName } from "../lib/backup-model";
import {
  HELPER_KIND_LABEL,
  helperState,
  sumUsage,
  type HelperRun,
} from "../lib/helpers";
import { formatDuration, shownDuration } from "../lib/timeline";
import { describeUsage, formatUsage } from "../lib/usage";
import type { ToolActivityItem } from "../types";
import type { ChangedFile } from "./timeline-context";
import { GutterRow } from "./turn-rows";
import { WorkLog } from "./work-log";

type HelperState = ReturnType<typeof helperState>;

const STATE_LABEL: Record<HelperState, string> = {
  running: "Working",
  completed: "Done",
  failed: "Failed",
  stopped: "Stopped",
};

const StateGlyph = ({ state }: { state: HelperState }) => {
  switch (state) {
    case "running":
      return <Spinner className="text-foreground size-3.5!" />;
    case "completed":
      return <CheckIcon className="text-muted-foreground" />;
    case "failed":
      return <CircleAlertIcon className="text-destructive" />;
    default:
      return <CirclePauseIcon />;
  }
};

/** Ticks on its own, so the rest of the row doesn't render every second. */
const LiveDuration = ({ startedAt }: { startedAt: number }) => (
  <>{formatDuration(useNow(1000) - startedAt)}</>
);

/** The dot is for the eye; a screen reader pauses at the comma. */
const Dot = () => (
  <>
    <span aria-hidden>·</span>
    <span className="sr-only">, </span>
  </>
);

const HelperRow = ({
  helper,
  state,
  endedAt,
  activity,
  files,
  onOpenFile,
}: {
  helper: HelperRun;
  state: HelperState;
  /** When it ended; unknown for some that were stopped. */
  endedAt: number | undefined;
  /** What this helper did. */
  activity: ToolActivityItem[];
  files: ChangedFile[];
  onOpenFile?: (fileId: Id<"checkpoints">) => void;
}) => {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const running = state === "running";
  const usage = sumUsage(helper.usage);
  const took = shownDuration(helper.startedAt, endedAt);

  return (
    <GutterRow icon={<StateGlyph state={state} />}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? detailsId : undefined}
        onClick={() => setOpen(!open)}
        className="group/helper focus-visible:outline-ring flex min-h-7 w-full min-w-0 items-start gap-1.5 rounded-sm py-1 text-left text-[13px] leading-5 focus-visible:outline-2 pointer-coarse:min-h-10 pointer-coarse:py-2.5"
      >
        {/* The details go under the title where the timeline is narrow. */}
        <span className="flex min-w-0 flex-1 flex-col gap-x-3 @[36rem]/timeline:flex-row @[36rem]/timeline:items-baseline @[36rem]/timeline:justify-between">
          <span
            className={cn(
              "text-foreground/90 group-hover/helper:text-foreground min-w-0 transition-colors duration-(--duration-fast)",
              open ? "wrap-anywhere" : "truncate",
            )}
          >
            <span title={helper.title}>{helper.title}</span>
            <span className="sr-only">, </span>
          </span>
          <span className="text-muted-foreground flex min-w-0 shrink-0 flex-wrap items-center gap-x-1.5 text-xs leading-5 tabular-nums">
            <span
              className={cn(
                running && "text-shimmer",
                state === "failed" && "text-destructive",
              )}
            >
              {STATE_LABEL[state]}
            </span>
            <Dot />
            <span>{HELPER_KIND_LABEL[helper.kind]}</span>
            <Dot />
            <span>
              {helper.steps} {helper.steps === 1 ? "step" : "steps"}
            </span>
            {(running || took !== null) && (
              <>
                <Dot />
                <span>
                  {running ? (
                    <LiveDuration startedAt={helper.startedAt} />
                  ) : (
                    formatDuration(took!)
                  )}
                </span>
              </>
            )}
            {usage && (
              <>
                <Dot />
                <span title={describeUsage(usage)}>{formatUsage(usage)}</span>
              </>
            )}
          </span>
        </span>
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "text-faint-foreground mt-[3px] size-3.5 shrink-0 stroke-[1.5] opacity-0 transition-[opacity,transform] duration-(--duration-fast) group-hover/helper:opacity-100 group-focus-visible/helper:opacity-100 pointer-coarse:opacity-100",
            open && "rotate-90 opacity-100",
          )}
        />
      </button>
      {open && (
        <div
          id={detailsId}
          className="bg-muted/40 mb-1.5 flex min-w-0 flex-col gap-2 rounded-lg px-3 py-2.5"
        >
          {activity.length > 0 && (
            <WorkLog
              activity={activity}
              running={running}
              files={files}
              onOpenFile={onOpenFile}
              defaultOpen={running}
            />
          )}
          {helper.error && (
            <p className="text-destructive text-[13px] leading-relaxed wrap-anywhere">
              {helper.error}
            </p>
          )}
          {helper.result && (
            <Markdown className="min-w-0 text-[13px] wrap-anywhere">
              {helper.result}
            </Markdown>
          )}
          {!helper.error && !helper.result && (
            <p className="text-muted-foreground text-[13px]">
              {running
                ? "Its report shows here once it is done."
                : "It was stopped before it could report."}
            </p>
          )}
          <p className="text-faint-foreground truncate text-xs">
            {modelName(helper.modelId)}
          </p>
        </div>
      )}
    </GutterRow>
  );
};

/**
 * The helpers of a reply, one compact row each: how it is doing, its title
 * and what it took. A row opens to what the helper did and reported.
 */
export const HelperRows = ({
  helpers,
  activity,
  running,
  endedAt,
  files,
  onOpenFile,
}: {
  helpers: HelperRun[];
  /** The reply's whole work log. */
  activity: ToolActivityItem[];
  /** The reply is still running. */
  running: boolean;
  /** When the reply ended. */
  endedAt: number | undefined;
  files: ChangedFile[];
  onOpenFile?: (fileId: Id<"checkpoints">) => void;
}) => {
  if (helpers.length === 0) return null;
  const done = helpers.filter(({ status }) => status !== "running").length;

  return (
    <section aria-label="Helpers" className="flex min-w-0 flex-col">
      <GutterRow compact icon={<BotIcon />}>
        <p
          role="status"
          className="text-muted-foreground flex h-7 items-center gap-1.5 text-[13px]"
        >
          Helpers
          <span className="text-faint-foreground tabular-nums">
            {done}/{helpers.length}
            <span className="sr-only"> finished</span>
          </span>
        </p>
      </GutterRow>
      <ul className="flex min-w-0 flex-col">
        {helpers.map((helper) => (
          <li key={helper.id} className="min-w-0">
            <HelperRow
              helper={helper}
              state={helperState(helper, running)}
              endedAt={helper.completedAt ?? endedAt}
              activity={activity.filter((item) => item.helperId === helper.id)}
              files={files}
              onOpenFile={onOpenFile}
            />
          </li>
        ))}
      </ul>
    </section>
  );
};
