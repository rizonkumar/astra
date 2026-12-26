"use client";

import {
  CircleAlertIcon,
  FolderSyncIcon,
  KeyRoundIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
} from "lucide-react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useFolderSync } from "../hooks/use-folder-sync";
import type { FolderSyncStatus } from "../lib/engine";
import { UNSUPPORTED_REASON } from "../lib/support";
import { FolderSyncPanel, describeSyncStatus } from "./folder-sync-panel";

const ITEM =
  "hover:bg-muted/70 hover:text-foreground flex h-full shrink-0 items-center gap-1.5 px-2 whitespace-nowrap transition-colors duration-(--duration-fast) outline-none focus-visible:outline-2 focus-visible:-outline-offset-2";

const StatusIcon = ({ status }: { status: FolderSyncStatus }) => {
  switch (status) {
    case "syncing":
      return <RefreshCwIcon aria-hidden className="size-3.5 animate-spin" />;
    case "needs-permission":
      return <KeyRoundIcon aria-hidden className="text-warning size-3.5" />;
    case "conflict":
      return (
        <TriangleAlertIcon aria-hidden className="text-warning size-3.5" />
      );
    case "error":
      return (
        <CircleAlertIcon aria-hidden className="text-destructive size-3.5" />
      );
    default:
      return <FolderSyncIcon aria-hidden className="size-3.5" />;
  }
};

/** "Sync to folder" in the status bar: state at a glance, controls on click. */
export const FolderSyncStatusItem = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  const { view } = useFolderSync(projectId);
  const label = describeSyncStatus(view);

  if (view.status === "unsupported") {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-disabled
            aria-label={`Sync to folder unavailable. ${UNSUPPORTED_REASON}`}
            className={cn(
              ITEM,
              "text-faint-foreground hover:text-faint-foreground cursor-default hover:bg-transparent",
            )}
            onClick={(event) => event.preventDefault()}
          >
            <FolderSyncIcon aria-hidden className="size-3.5" />
            <span className="hidden lg:inline">Sync off</span>
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-64">
          {UNSUPPORTED_REASON}
        </TooltipContent>
      </Tooltip>
    );
  }

  const icon = <StatusIcon status={view.status} />;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={`Sync to folder: ${label}`}
          aria-label={`Sync to folder: ${label}`}
          className={cn(ITEM, "max-w-56 tabular-nums")}
        >
          {icon}
          <span
            className={cn("truncate", view.status === "off" && "max-lg:hidden")}
          >
            {view.status === "synced" && view.folderName
              ? view.folderName
              : label}
          </span>
          {view.status === "synced" && (
            <span
              aria-hidden
              className="bg-success size-1.5 shrink-0 rounded-full"
            />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Folder sync"
        side="top"
        align="start"
        className="w-80"
      >
        <FolderSyncPanel projectId={projectId} />
      </PopoverContent>
    </Popover>
  );
};
