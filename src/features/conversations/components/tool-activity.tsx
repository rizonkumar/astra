"use client";

import {
  ChevronRightIcon,
  FilePenIcon,
  FilePlusIcon,
  FileTextIcon,
  FolderPlusIcon,
  GlobeIcon,
  ListTreeIcon,
  PencilLineIcon,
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

import type { Doc } from "../../../../convex/_generated/dataModel";

type Activity = NonNullable<Doc<"messages">["toolActivity"]>[number];

const TOOL_ICONS: Record<string, LucideIcon> = {
  listFiles: ListTreeIcon,
  readFiles: FileTextIcon,
  createFiles: FilePlusIcon,
  updateFile: FilePenIcon,
  createFolder: FolderPlusIcon,
  renameFile: PencilLineIcon,
  deleteFiles: Trash2Icon,
  scrapeUrls: GlobeIcon,
};

const stepLabel = (count: number) =>
  `${count} ${count === 1 ? "step" : "steps"}`;

/**
 * Collapsible log of what the agent did for one reply ("Read 3 files",
 * "Edited src/app.tsx"). Opens by default while the reply is running.
 */
export const ToolActivity = ({
  activity,
  running,
}: {
  activity: Activity[];
  running: boolean;
}) => {
  if (activity.length === 0) return null;

  const failures = activity.filter((item) => item.status === "error").length;
  const latest = activity[activity.length - 1];

  return (
    <Collapsible defaultOpen={running} className="group/activity">
      <CollapsibleTrigger className="text-muted-foreground hover:text-foreground focus-visible:outline-ring flex h-6 max-w-full items-center gap-1.5 rounded-xs text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-offset-2">
        <ChevronRightIcon
          aria-hidden
          className="size-3.5 shrink-0 stroke-[1.5] transition-transform duration-(--duration-fast) group-data-[state=open]/activity:rotate-90"
        />
        <span className="font-mono tabular-nums">
          {stepLabel(activity.length)}
        </span>
        {failures > 0 && (
          <span className="text-destructive">· {failures} failed</span>
        )}
        <span className="truncate group-data-[state=open]/activity:hidden">
          · {latest.summary}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ol className="border-border mt-1 ml-1.5 flex flex-col border-l py-0.5 pl-2.5">
          {activity.map((item, index) => {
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
