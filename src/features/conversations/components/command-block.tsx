"use client";

import { useQuery } from "convex/react";
import { ChevronRightIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { Screenshot } from "./screenshot";

type Command = Doc<"commands">;

/** Distance from the bottom that still counts as "following" the output. */
const PIN_SLACK = 24;

/** Rows that aren't shell commands: their verb and what they count. */
const KINDS = {
  check: { verb: "Checked", unit: "new error", failure: "couldn't check" },
  view: { verb: "Looked at", unit: "error", failure: "couldn't open" },
} as const;

/** The end of a check or a look: how many errors it found. */
const countErrors = (
  { unit, failure }: (typeof KINDS)[keyof typeof KINDS],
  errors: number | undefined,
) => {
  if (errors === undefined || errors < 0) return failure;
  return errors === 1 ? `1 ${unit}` : `${errors} ${unit}s`;
};

const CommandStatus = ({ command }: { command: Command }) => {
  if (command.kind) {
    const kind = KINDS[command.kind];
    switch (command.status) {
      case "completed":
        return <span className="text-faint-foreground">no {kind.unit}s</span>;
      case "failed":
        return (
          <span className="text-warning tabular-nums">
            {countErrors(kind, command.exitCode)}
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
  const kind =
    command?.kind ??
    (["check", "view"] as const).find((name) =>
      fallback.startsWith(`${KINDS[name].verb} `),
    ) ??
    (fallback.startsWith("Tried out ") ? "view" : undefined);
  /** It clicked or typed in the app before it looked. */
  const tried = command
    ? Boolean(command.view?.steps?.length)
    : fallback.startsWith("Tried out ");
  // Errors it found are the agent's to fix next, not a failure to look into.
  const failed =
    !kind && (command?.status === "failed" || command?.status === "timed_out");
  const open = (userOpen ?? (running || failed)) && output.length > 0;

  useEffect(() => {
    const element = outputRef.current;
    // A list of errors reads from the top.
    if (element && pinned.current && !kind)
      element.scrollTop = element.scrollHeight;
  }, [output, open, kind]);

  const text =
    command?.command ??
    fallback.replace(/^(?:Ran|Checked|Looked at|Tried out)\s+/, "");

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
            {tried ? "Tried out" : kind ? KINDS[kind].verb : "Ran"}
          </span>
          <code
            className={cn(
              "text-muted-foreground min-w-0 truncate",
              kind === "check" ? "font-sans" : "font-mono text-[12px]",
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
      {command?.imageId && command.view && (
        <Screenshot
          commandId={commandId}
          label={text}
          width={command.view.width}
          height={command.view.height}
        />
      )}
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
