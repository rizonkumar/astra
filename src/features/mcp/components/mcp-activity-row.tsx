"use client";

import { ChevronRightIcon } from "lucide-react";
import { useId, useState } from "react";

import { GutterRow } from "@/features/conversations/components/turn-rows";
import type { ToolActivityItem } from "@/features/conversations/types";
import { cn } from "@/lib/utils";

import { McpServerIcon } from "./mcp-server-icon";

/**
 * One MCP call in the work log: the server's mark, the tool name and a short
 * args summary on one line; the result opens below it, collapsed by default.
 */
export const McpActivityRow = ({
  item,
  live,
}: {
  item: ToolActivityItem & { mcp: NonNullable<ToolActivityItem["mcp"]> };
  live: boolean;
}) => {
  const [open, setOpen] = useState(false);
  const resultId = useId();
  const { mcp } = item;
  const skipped = item.summary.startsWith("Skipped");
  // A server the run skipped because it couldn't be reached: a quiet note,
  // not a failure (older runs logged it as an error).
  const unreachable = mcp.tool === "connect" && !mcp.args;
  const failed = item.status === "error" && !unreachable;

  return (
    <GutterRow
      icon={
        <McpServerIcon
          preset={mcp.preset}
          className={cn(
            failed && "text-destructive",
            unreachable && "text-faint-foreground",
          )}
        />
      }
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={resultId}
        onClick={() => setOpen(!open)}
        title={`${mcp.server} · ${mcp.tool}${mcp.args ? `(${mcp.args})` : ""}`}
        className={cn(
          "group/mcp focus-visible:outline-ring flex min-h-7 w-full min-w-0 items-center gap-1.5 rounded-sm py-0.5 text-left text-[13px] focus-visible:outline-2 pointer-coarse:min-h-10",
          live && "live-tool-shine",
        )}
      >
        <span
          className={cn(
            "shrink-0",
            !unreachable && "font-mono text-xs",
            failed
              ? "text-destructive"
              : unreachable
                ? "text-muted-foreground"
                : "text-foreground/90",
          )}
        >
          {unreachable ? item.summary : mcp.tool}
        </span>
        <span className="text-muted-foreground min-w-0 flex-1 truncate font-mono text-xs">
          {mcp.args}
        </span>
        {!unreachable && (
          <span className="text-faint-foreground hidden shrink-0 text-xs sm:inline">
            {mcp.server}
          </span>
        )}
        {(failed || (skipped && !unreachable)) && (
          <span className="text-faint-foreground shrink-0 text-xs">
            {failed ? "failed" : "skipped"}
          </span>
        )}
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "text-faint-foreground size-3.5 shrink-0 stroke-[1.5] opacity-0 transition-[opacity,transform] duration-(--duration-fast) group-hover/mcp:opacity-100 group-focus-visible/mcp:opacity-100",
            open && "rotate-90 opacity-100",
          )}
        />
      </button>
      {open && (
        <pre
          id={resultId}
          tabIndex={0}
          className="bg-background/60 text-muted-foreground focus-visible:outline-ring mb-1 max-h-48 overflow-auto rounded-sm px-2.5 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap focus-visible:outline-2"
        >
          {mcp.result || "(no output)"}
        </pre>
      )}
    </GutterRow>
  );
};
