"use client";

import {
  BotIcon,
  CodeXmlIcon,
  CopyIcon,
  DownloadIcon,
  MoreHorizontalIcon,
  PencilIcon,
  Trash2Icon,
  UsersIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

interface ProjectRowActionsProps {
  projectName: string;
  onOpenEditor: () => void;
  /** Omitted while AI features are off (no Agent layout). */
  onOpenAgent?: () => void;
  /** Rename, People and Delete are the owner's; others can leave. */
  isOwner: boolean;
  onRename: () => void;
  onDuplicate: () => void;
  onPeople: () => void;
  onDownload: () => void;
  onDelete: () => void;
  className?: string;
}

export const ProjectRowActions = ({
  projectName,
  onOpenEditor,
  onOpenAgent,
  isOwner,
  onRename,
  onDuplicate,
  onPeople,
  onDownload,
  onDelete,
  className,
}: ProjectRowActionsProps) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Actions for ${projectName}`}
        title="More actions"
        className={cn("text-muted-foreground hover:text-foreground", className)}
      >
        <MoreHorizontalIcon />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-48">
      <DropdownMenuItem onSelect={onOpenEditor}>
        <CodeXmlIcon />
        Open in Editor
      </DropdownMenuItem>
      {onOpenAgent && (
        <DropdownMenuItem onSelect={onOpenAgent}>
          <BotIcon />
          Open in Agent
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      {isOwner && (
        <DropdownMenuItem onSelect={onRename}>
          <PencilIcon />
          Rename
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onSelect={onDuplicate}>
        <CopyIcon />
        Duplicate
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onPeople}>
        <UsersIcon />
        People…
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onDownload}>
        <DownloadIcon />
        Download as zip
      </DropdownMenuItem>
      {isOwner && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={onDelete}>
            <Trash2Icon />
            Delete
          </DropdownMenuItem>
        </>
      )}
    </DropdownMenuContent>
  </DropdownMenu>
);
