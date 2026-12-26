"use client";

import {
  CalendarClockIcon,
  ChevronDownIcon,
  DownloadIcon,
  EllipsisIcon,
  FolderSyncIcon,
  DatabaseIcon,
  KeyRoundIcon,
  PackageIcon,
  RefreshCwIcon,
  RocketIcon,
  TriangleAlertIcon,
  UsersIcon,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useDownloadZip } from "@/features/folder-sync/components/folder-sync-panel";
import { useFolderSync } from "@/features/folder-sync/hooks/use-folder-sync";
import { useFolderSyncStore } from "@/features/folder-sync/lib/engine";
import { UNSUPPORTED_REASON } from "@/features/folder-sync/lib/support";
import { openDeployDialog } from "@/features/deploy/store/use-deploy-dialog";
import { openDatabaseDialog } from "@/features/database/store/use-database-dialog";
import { openEnvDialog } from "@/features/env/store/use-env-dialog";
import { openPackagesDialog } from "@/features/packages/store/use-packages-dialog";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import { openSchedulesDialog } from "@/features/schedules/store/use-schedules-dialog";
import { openPeopleDialog } from "@/features/members/store/use-people-dialog";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";

import type { Id } from "../../../../convex/_generated/dataModel";

const failed = () => toast.error("Couldn't open the folder. Try again.");

/** Folder sync items: what they offer depends on the sync state. */
const SyncItems = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { engine, view } = useFolderSync(projectId);
  const openConflicts = useFolderSyncStore((state) => state.setConflictsOpen);

  if (view.status === "unsupported") {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <div>
            <DropdownMenuItem disabled>
              <FolderSyncIcon />
              Sync to folder
            </DropdownMenuItem>
          </div>
        </TooltipTrigger>
        <TooltipContent side="left" className="max-w-64">
          {UNSUPPORTED_REASON}
        </TooltipContent>
      </Tooltip>
    );
  }
  if (view.status === "loading") {
    return (
      <DropdownMenuItem disabled>
        <FolderSyncIcon />
        Sync to folder
      </DropdownMenuItem>
    );
  }
  if (view.status === "off") {
    return (
      <DropdownMenuItem
        onSelect={() =>
          void (
            view.folderName ? engine.turnOn() : engine.chooseFolder()
          ).catch(failed)
        }
      >
        <FolderSyncIcon />
        <span className="min-w-0 truncate">
          {view.folderName ? `Sync to ${view.folderName}` : "Sync to folder…"}
        </span>
      </DropdownMenuItem>
    );
  }
  if (view.status === "needs-permission") {
    return (
      <DropdownMenuItem onSelect={() => void engine.reconnect().catch(failed)}>
        <KeyRoundIcon />
        Reconnect folder
      </DropdownMenuItem>
    );
  }
  return (
    <>
      {view.status === "conflict" && (
        <DropdownMenuItem onSelect={() => openConflicts(projectId)}>
          <TriangleAlertIcon />
          Resolve {view.conflicts.length} conflict
          {view.conflicts.length === 1 ? "" : "s"}
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        disabled={view.status === "syncing"}
        onSelect={() => void engine.pullNow().catch(failed)}
      >
        <RefreshCwIcon />
        Pull from disk
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => void engine.turnOff()}>
        <FolderSyncIcon />
        Stop syncing to folder
      </DropdownMenuItem>
    </>
  );
};

/**
 * ⌄ beside the project name: deploy, environment variables, folder sync and
 * download. `header` is the Agent layout's ⋯, without folder sync, which only
 * the Editor runs.
 */
export const ProjectMenu = ({
  projectId,
  header = false,
}: {
  projectId: Id<"projects">;
  header?: boolean;
}) => {
  const zip = useDownloadZip(projectId);
  const aiFeatures = useAiFeatures();
  const { isOwner, canEdit } = useProjectAccess(projectId);
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size={header ? "icon-sm" : "icon-xs"}
              aria-label="Project menu"
              className={cn(
                "text-muted-foreground hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground pointer-coarse:size-10",
                !header && "size-6",
              )}
            >
              {header ? <EllipsisIcon /> : <ChevronDownIcon />}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Project</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align={header ? "end" : "start"} className="w-56">
        <DropdownMenuItem onSelect={() => openPeopleDialog(projectId)}>
          <UsersIcon />
          People…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => openPackagesDialog(projectId)}>
          <PackageIcon />
          Packages…
        </DropdownMenuItem>
        {isOwner && (
          <>
            <DropdownMenuItem onSelect={() => openDeployDialog(projectId)}>
              <RocketIcon />
              Deploy…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openEnvDialog(projectId)}>
              <KeyRoundIcon />
              Environment variables…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openDatabaseDialog(projectId)}>
              <DatabaseIcon />
              Database…
            </DropdownMenuItem>
          </>
        )}
        {isOwner && aiFeatures && (
          <DropdownMenuItem onSelect={() => openSchedulesDialog(projectId)}>
            <CalendarClockIcon />
            Scheduled tasks…
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {!header && (
          <DropdownMenuLabel className="label-micro py-1">
            Local folder
          </DropdownMenuLabel>
        )}
        {!header && canEdit && <SyncItems projectId={projectId} />}
        <DropdownMenuItem
          disabled={zip.downloading}
          onSelect={() => void zip.download()}
        >
          <DownloadIcon />
          Download as zip
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
