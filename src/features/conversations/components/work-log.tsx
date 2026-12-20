"use client";

import { ChevronRightIcon, WrenchIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { splitSummary, summarizeWorkLog, WRITE_TOOLS } from "../lib/work-log";
import type { ToolActivityItem } from "../types";
import { FileChip } from "./changed-files";
import { CommandRow } from "./command-block";
import type { ChangedFile } from "./timeline-context";

/** Paths read as their file name; the full path stays in the tooltip. */
const shortenPaths = (text: string) =>
  text
    .split(" ")
    .map((word) =>
      word.includes("/") && !word.includes("://")
        ? word.replace(/,$/, "").slice(word.lastIndexOf("/") + 1) +
          (word.endsWith(",") ? "," : "")
        : word,
    )
    .join(" ");

const ActivityRow = ({
  item,
  live,
  files,
  onOpenFile,
}: {
  item: ToolActivityItem;
  live: boolean;
  files: ChangedFile[];
  onOpenFile?: (fileId: Id<"checkpoints">) => void;
}) => {
  if (item.commandId) {
    return (
      <CommandRow
        commandId={item.commandId}
        fallback={item.summary}
        live={live}
      />
    );
  }

  const failed = item.status === "error";
  const { verb, object } = splitSummary(item.summary);
  const chips =
    !failed && WRITE_TOOLS.has(item.tool)
      ? (item.paths ?? [])
          .map((path) => files.find((file) => file.path === path))
          .filter((file): file is ChangedFile => file !== undefined)
      : [];

  return (
    <div
      className={cn(
        "flex min-h-7 min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 py-0.5 text-[13px]",
        live && "live-tool-shine",
      )}
    >
      <span
        className={cn(
          "shrink-0",
          failed ? "text-destructive" : "text-foreground/90",
        )}
      >
        {verb}
      </span>
      {chips.length > 0 ? (
        chips.map((file) => (
          <FileChip
            key={file._id}
            file={file}
            onOpen={onOpenFile ? () => onOpenFile(file._id) : undefined}
          />
        ))
      ) : (
        <span
          className="text-muted-foreground min-w-0 flex-1 truncate"
          title={object}
        >
          {shortenPaths(object)}
        </span>
      )}
      {failed && <span className="text-faint-foreground shrink-0">failed</span>}
    </div>
  );
};

/**
 * What the agent did for one reply, as plain rows: a brighter verb and a
 * muted object ("Read App.tsx", "Ran npm test"), edits as file chips with
 * their line counts. The summary row above them ("Read 3 files · Edited 1
 * file") carries the only icon and folds the rows.
 */
export const WorkLog = ({
  activity,
  running,
  files = [],
  onOpenFile,
  defaultOpen = true,
}: {
  activity: ToolActivityItem[];
  running: boolean;
  files?: ChangedFile[];
  onOpenFile?: (fileId: Id<"checkpoints">) => void;
  defaultOpen?: boolean;
}) => {
  const [open, setOpen] = useState(defaultOpen);
  if (activity.length === 0) return null;

  return (
    <section aria-label="Work log" className="flex min-w-0 flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="group/sum text-muted-foreground hover:text-foreground focus-visible:outline-ring flex h-7 max-w-full min-w-0 items-center gap-1.5 self-start rounded-sm text-left text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10"
      >
        <WrenchIcon aria-hidden className="size-4 shrink-0 stroke-[1.5]" />
        <span className="truncate tabular-nums">
          {summarizeWorkLog(activity) || activity[0].summary}
        </span>
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "size-3.5 shrink-0 stroke-[1.5] opacity-0 transition-[opacity,transform] duration-(--duration-fast) group-hover/sum:opacity-100 group-focus-visible/sum:opacity-100",
            open && "rotate-90",
          )}
        />
      </button>
      {open && (
        <ol className="flex min-w-0 flex-col pl-[22px]">
          {activity.map((item, index) => (
            <li key={index} className="min-w-0">
              <ActivityRow
                item={item}
                live={running && index === activity.length - 1}
                files={files}
                onOpenFile={onOpenFile}
              />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};
