"use client";

import { useQuery } from "convex/react";
import { ChevronRightIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";

type Command = Doc<"commands">;

/** Distance from the bottom that still counts as "following" the output. */
const PIN_SLACK = 24;

/** A type check's end: how many errors the run's changes brought in. */
const checkStatus = (errors: number | undefined) => {
  if (errors === undefined || errors < 0) return "couldn't check";
  return errors === 1 ? "1 new error" : `${errors} new errors`;
};

const CommandStatus = ({ command }: { command: Command }) => {
  if (command.kind === "check") {
    switch (command.status) {
      case "completed":
        return <span className="text-faint-foreground">no new errors</span>;
      case "failed":
        return (
          <span className="text-warning tabular-nums">
            {checkStatus(command.exitCode)}
          </span>
        );
      case "timed_out":
        return <span className="text-faint-foreground">skipped</span>;
      default:
        return <Spinner className="text-faint-foreground size-3" />;
    }
  }
  switch (command.status) {
    case "queued":
      return <span className="text-faint-foreground">waiting for preview</span>;
    case "running":
      return <Spinner className="text-faint-foreground size-3" />;
    case "completed":
      return <span className="text-faint-foreground tabular-nums">exit 0</span>;
    case "failed":
      return (
        <span className="text-destructive tabular-nums">
          {command.exitCode === undefined
            ? "failed"
            : `exit ${command.exitCode}`}
        </span>
      );
    case "timed_out":
      return <span className="text-warning">timed out</span>;
  }
};

/**
 * A command the agent ran, as a plain work-log row ("Ran npm run build"),
 * that expands to its output: capped, scrollable, and pinned to the bottom
 * while it streams unless the user scrolls up. Open by default while running
 * or after a failure.
 */
export const CommandRow = ({
  commandId,
  fallback,
  live,
}: {
  commandId: Id<"commands">;
  /** Shown until the command loads, e.g. "Ran npm test". */
  fallback: string;
  /** The run's newest row: gets the live shine while the command runs. */
  live?: boolean;
}) => {
  const command = useQuery(api.commands.get, { commandId });
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const outputRef = useRef<HTMLPreElement>(null);
  const pinned = useRef(true);

  const output = command?.output?.trimEnd() ?? "";
  const running = command?.status === "running";
  // New type errors are the agent's to fix next, not a failure to look into.
  const check = command?.kind === "check" || /^Checked /.test(fallback);
  const failed =
    !check && (command?.status === "failed" || command?.status === "timed_out");
  const open = (userOpen ?? (running || failed)) && output.length > 0;

  useEffect(() => {
    const element = outputRef.current;
    if (element && pinned.current) element.scrollTop = element.scrollHeight;
  }, [output, open]);

  const text = command?.command ?? fallback.replace(/^(?:Ran|Checked)\s+/, "");

  return (
    <div className="min-w-0">
      <button
        type="button"
        aria-expanded={output ? open : undefined}
        disabled={!output}
        onClick={() => setUserOpen(!open)}
        className="group/row focus-visible:outline-ring flex h-7 w-full min-w-0 items-center gap-1.5 rounded-sm text-left text-[13px] focus-visible:outline-2 disabled:cursor-default pointer-coarse:h-10"
      >
        <span
          className={cn(
            "flex min-w-0 items-center gap-1.5",
            live && running && "live-tool-shine",
          )}
        >
          <span
            className={cn(
              "shrink-0",
              failed ? "text-destructive" : "text-foreground/90",
            )}
          >
            {check ? "Checked" : "Ran"}
          </span>
          <code
            className={cn(
              "text-muted-foreground min-w-0 truncate",
              check ? "font-sans" : "font-mono text-[12px]",
            )}
            title={text}
          >
            {text}
          </code>
        </span>
        {command && (
          <span className="shrink-0 text-[11.5px]">
            <CommandStatus command={command} />
          </span>
        )}
        {output && (
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "text-faint-foreground size-3.5 shrink-0 stroke-[1.5] opacity-0 transition-[opacity,transform] duration-(--duration-fast) group-hover/row:opacity-100 group-focus-visible/row:opacity-100",
              open && "rotate-90 opacity-100",
            )}
          />
        )}
      </button>
      {open && (
        <pre
          ref={outputRef}
          aria-label="Command output"
          onScroll={(event) => {
            const element = event.currentTarget;
            pinned.current =
              element.scrollHeight - element.scrollTop - element.clientHeight <
              PIN_SLACK;
          }}
          className="bg-muted/40 text-muted-foreground mt-0.5 mb-1.5 max-h-48 overflow-auto rounded-md px-3 py-2 font-mono text-[11.5px] leading-relaxed break-words whitespace-pre-wrap"
        >
          {output}
        </pre>
      )}
    </div>
  );
};
