"use client";

import {
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  RefreshCwIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { useNow } from "@/features/agent/hooks/use-now";
import { useCopy } from "@/hooks/use-copy";
import { errorText } from "@/lib/error-text";
import { cn } from "@/lib/utils";

import type { Doc } from "../../../../convex/_generated/dataModel";
import { isErrorLine } from "../lib/build-log";
import { currentLogState } from "../lib/failure";
import { fetchDeployLog } from "../lib/requests";
import { DEPLOY_TARGETS, isFinished } from "../lib/targets";

const copyFailed = () =>
  toast.error("Couldn't copy. Select the log and copy it.");

/** Fetches the log again, for a deploy from before it was kept too. */
const LogStatus = ({ deployment }: { deployment: Doc<"deployments"> }) => {
  const now = useNow(15_000);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { label } = DEPLOY_TARGETS[deployment.target];
  const state = currentLogState(deployment, now);
  if (deployment.status !== "error" || state === "ready") return null;
  if (!deployment.providerDeployId) {
    return (
      <p className="text-faint-foreground text-xs">
        It failed before a build started, so {label} has no build log.
      </p>
    );
  }

  const load = async () => {
    setFetching(true);
    setError(null);
    try {
      await fetchDeployLog(deployment._id);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setFetching(false);
    }
  };

  if (state === "loading" || fetching) {
    return (
      <p
        role="status"
        className="text-muted-foreground flex min-h-7 items-center gap-1.5 text-xs pointer-coarse:min-h-10"
      >
        <Spinner className="size-3.5" /> Getting the build log…
      </p>
    );
  }
  let message = `The full build log is on ${label}.`;
  if (error) message = error;
  else if (state === "failed") {
    message = `Couldn't get the build log from ${label}.`;
  } else if (state === "empty") {
    message = `${label} has no build log for this deploy.`;
  }
  return (
    <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <p
        role={error ? "alert" : undefined}
        className="text-muted-foreground min-w-0 text-xs break-words"
      >
        {message}
      </p>
      <Button
        type="button"
        variant="outline"
        size="xs"
        onClick={() => void load()}
        className="pointer-coarse:h-10"
      >
        <RefreshCwIcon />
        {state ? "Try again" : "Get build log"}
      </Button>
    </div>
  );
};

/** A deploy's log: follows the end while it runs, starts at the error after. */
export const DeployLog = ({
  deployment,
}: {
  deployment: Doc<"deployments">;
}) => {
  const { log, status, logState } = deployment;
  const scroller = useRef<HTMLPreElement>(null);
  const [open, setOpen] = useState(true);
  const { copied, copy } = useCopy({ onError: copyFailed });
  const done = isFinished(status);
  const failed = status === "error";
  const lines = log?.split("\n") ?? [];
  const firstError = failed ? lines.findIndex(isErrorLine) : -1;

  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const line = box.querySelector<HTMLElement>("[data-first-error]");
    // One whole line (leading-5) of context stays above it.
    box.scrollTop = line ? line.offsetTop - 20 : box.scrollHeight;
  }, [log, open, firstError]);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {(log || !done) && (
        <Collapsible open={open} onOpenChange={setOpen}>
          <div className="flex min-h-7 items-center justify-between gap-2">
            <CollapsibleTrigger className="group text-muted-foreground hover:text-foreground focus-visible:outline-ring -ml-1 flex items-center gap-1 rounded-sm px-1 py-0.5 text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:py-2.5">
              <ChevronRightIcon
                aria-hidden
                className="size-3.5 transition-transform duration-(--duration-fast) group-data-[state=open]:rotate-90"
              />
              {logState === "ready" ? "Build log" : "Log"}
            </CollapsibleTrigger>
            {log && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => void copy(log)}
                className="text-muted-foreground hover:text-foreground pointer-coarse:h-10"
              >
                {copied ? <CheckIcon /> : <CopyIcon />}
                {copied ? "Copied" : "Copy log"}
              </Button>
            )}
          </div>
          <CollapsibleContent className="pt-1.5">
            <pre
              ref={scroller}
              role="region"
              aria-label="Deploy log"
              tabIndex={0}
              className={cn(
                "bg-background text-muted-foreground focus-visible:outline-ring relative overflow-auto overscroll-contain rounded-md border px-3 py-2 font-mono text-[11.5px] leading-5 break-words whitespace-pre-wrap focus-visible:outline-2",
                // The box keeps its size while lines come in.
                done ? "max-h-48" : "h-48",
              )}
            >
              {failed
                ? lines.map((line, index) => (
                    <span
                      // Lines have no identity of their own; the log is replaced whole.
                      key={index}
                      data-first-error={index === firstError ? "" : undefined}
                      className={cn(
                        "block min-h-5",
                        isErrorLine(line) && "text-foreground font-medium",
                      )}
                    >
                      {line}
                    </span>
                  ))
                : log || "Waiting for the first log lines…"}
            </pre>
          </CollapsibleContent>
        </Collapsible>
      )}
      <span aria-live="polite" className="sr-only">
        {copied ? "Log copied" : ""}
      </span>
      <LogStatus deployment={deployment} />
    </div>
  );
};
