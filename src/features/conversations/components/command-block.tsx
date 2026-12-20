"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "convex/react";
import {
  CheckIcon,
  ChevronRightIcon,
  ClockIcon,
  TerminalIcon,
  XIcon,
} from "lucide-react";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";

type Command = Doc<"commands">;

const CommandStatus = ({ command }: { command: Command }) => {
  switch (command.status) {
    case "queued":
      return (
        <span className="text-muted-foreground flex items-center gap-1">
          <ClockIcon aria-hidden className="size-3 stroke-[1.5]" />
          Waiting for preview
        </span>
      );
    case "running":
      return (
        <span className="text-muted-foreground flex items-center gap-1">
          <Spinner className="size-3" />
          Running
        </span>
      );
    case "completed":
      return (
        <span className="text-success flex items-center gap-1 tabular-nums">
          <CheckIcon aria-hidden className="size-3 stroke-[1.5]" />
          Exit 0
        </span>
      );
    case "failed":
      return (
        <span className="text-destructive flex items-center gap-1 tabular-nums">
          <XIcon aria-hidden className="size-3 stroke-[1.5]" />
          {command.exitCode === undefined
            ? "Failed"
            : `Exit ${command.exitCode}`}
        </span>
      );
    case "timed_out":
      return (
        <span className="text-warning flex items-center gap-1">
          <ClockIcon aria-hidden className="size-3 stroke-[1.5]" />
          Timed out
        </span>
      );
  }
};

/**
 * Terminal-style card for a command the agent ran in the browser container:
 * the command, its live status and exit code, and its collapsible output
 * (open while running or after a failure unless the user toggles it).
 */
export const CommandBlock = ({
  commandId,
  fallback,
}: {
  commandId: Id<"commands">;
  /** Shown until the command loads, e.g. "Ran npm test". */
  fallback: string;
}) => {
  const command = useQuery(api.commands.get, { commandId });
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const outputRef = useRef<HTMLPreElement>(null);

  const output = command?.output?.trimEnd() ?? "";
  const running = command?.status === "running";

  useEffect(() => {
    const element = outputRef.current;
    if (element && running) element.scrollTop = element.scrollHeight;
  }, [output, running]);

  const open =
    userOpen ??
    (command?.status === "running" ||
      command?.status === "failed" ||
      command?.status === "timed_out");

  return (
    <Collapsible
      open={open && output.length > 0}
      onOpenChange={setUserOpen}
      className="border-border bg-background group/command my-1 w-full min-w-0 overflow-hidden rounded-sm border font-mono text-[11.5px]"
    >
      <CollapsibleTrigger
        disabled={!output}
        className="hover:bg-muted/50 focus-visible:outline-ring flex min-h-7 w-full items-center gap-2 px-2 text-left transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2 disabled:hover:bg-transparent pointer-coarse:min-h-10"
      >
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "text-muted-foreground size-3.5 shrink-0 stroke-[1.5] transition-transform duration-(--duration-fast) group-data-[state=open]/command:rotate-90",
            !output && "invisible",
          )}
        />
        <TerminalIcon
          aria-hidden
          className="text-muted-foreground size-3.5 shrink-0 stroke-[1.5]"
        />
        <code
          className="text-foreground min-w-0 flex-1 truncate"
          title={command?.command ?? fallback}
        >
          {command ? `$ ${command.command}` : fallback}
        </code>
        {command && (
          <span className="shrink-0 text-[11px]">
            <CommandStatus command={command} />
          </span>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <pre
          ref={outputRef}
          aria-label="Command output"
          className="text-muted-foreground max-h-60 overflow-auto border-t px-2.5 py-2 leading-relaxed break-words whitespace-pre-wrap"
        >
          {output}
        </pre>
      </CollapsibleContent>
    </Collapsible>
  );
};
