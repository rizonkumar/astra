"use client";

import {
  ChevronRightIcon,
  FilePenIcon,
  FilePlusIcon,
  FileSearchIcon,
  FileTextIcon,
  FolderPlusIcon,
  GlobeIcon,
  ListTreeIcon,
  PencilLineIcon,
  TerminalIcon,
  Trash2Icon,
  TriangleAlertIcon,
  WrenchIcon,
  type LucideIcon,
} from "lucide-react";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

import { summarizeWorkLog } from "../lib/work-log";
import type { ToolActivityItem } from "../types";
import { CommandBlock } from "./command-block";

const TOOL_ICONS: Record<string, LucideIcon> = {
  listFiles: ListTreeIcon,
  readFiles: FileTextIcon,
  searchFiles: FileSearchIcon,
  createFiles: FilePlusIcon,
  updateFile: FilePenIcon,
  createFolder: FolderPlusIcon,
  renameFile: PencilLineIcon,
  deleteFiles: Trash2Icon,
  scrapeUrls: GlobeIcon,
  runCommand: TerminalIcon,
};

/**
 * Grouped, collapsible log of what the agent did for one reply: the trigger
 * reads "Read 4 files · Edited 2", the list shows each call. Opens by default
 * while the reply is running.
 */
export const WorkLog = ({
  activity,
  running,
}: {
  activity: ToolActivityItem[];
  running: boolean;
}) => {
  if (activity.length === 0) return null;

  const latest = activity[activity.length - 1];

  return (
    <Collapsible defaultOpen={running} className="group/activity">
      <CollapsibleTrigger className="text-muted-foreground hover:text-foreground focus-visible:outline-ring flex min-h-6 max-w-full items-center gap-1.5 rounded-xs text-left text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-offset-2 pointer-coarse:min-h-10">
        <ChevronRightIcon
          aria-hidden
          className="size-3.5 shrink-0 stroke-[1.5] transition-transform duration-(--duration-fast) group-data-[state=open]/activity:rotate-90"
        />
        <span className="truncate font-mono tabular-nums">
          {summarizeWorkLog(activity) || latest.summary}
        </span>
        {running && (
          <span className="text-shimmer hidden truncate group-data-[state=closed]/activity:inline">
            · {latest.summary}
          </span>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ol className="border-border mt-1 ml-1.5 flex flex-col border-l py-0.5 pl-2.5">
          {activity.map((item, index) => {
            if (item.commandId) {
              return (
                <li key={index}>
                  <CommandBlock
                    commandId={item.commandId}
                    fallback={item.summary}
                  />
                </li>
              );
            }
            const failed = item.status === "error";
            const Icon = failed
              ? TriangleAlertIcon
              : (TOOL_ICONS[item.tool] ?? WrenchIcon);
            return (
              <li
                key={index}
                className={cn(
                  "flex min-h-6 items-center gap-2 font-mono text-[11.5px]",
                  failed ? "text-destructive" : "text-muted-foreground",
                )}
              >
                <Icon aria-hidden className="size-3.5 shrink-0 stroke-[1.5]" />
                <span className="min-w-0 truncate" title={item.summary}>
                  {item.summary}
                </span>
                {failed && <span className="sr-only">(failed)</span>}
              </li>
            );
          })}
        </ol>
      </CollapsibleContent>
    </Collapsible>
  );
};
